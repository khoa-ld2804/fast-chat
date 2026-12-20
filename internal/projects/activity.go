package projects

import (
	"context"
	"crypto/sha256"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func sha256Hash(rpc string, body []byte) []byte {
	h := sha256.New()
	h.Write([]byte(rpc))
	h.Write([]byte{0})
	h.Write(body)
	return h.Sum(nil)
}

// orderedPublisher delivers events per channel in enqueue order, asynchronously
// and best-effort (at-most-once).
type orderedPublisher struct {
	pub interface {
		PublishProto(ctx context.Context, channel string, data []byte) error
	}
	mu     sync.Mutex
	queues map[string]chan []byte
}

func newOrderedPublisher(pub interface {
	PublishProto(ctx context.Context, channel string, data []byte) error
}) *orderedPublisher {
	return &orderedPublisher{pub: pub, queues: map[string]chan []byte{}}
}

func (p *orderedPublisher) enqueue(channel string, raw []byte) {
	if p == nil || p.pub == nil {
		return
	}
	p.mu.Lock()
	q, ok := p.queues[channel]
	if !ok {
		q = make(chan []byte, 256)
		p.queues[channel] = q
		go p.worker(channel, q)
	}
	p.mu.Unlock()
	select {
	case q <- raw:
	default:
		// Slow consumer / backlog: drop (best effort, clients resync via SyncProject).
	}
}

func (p *orderedPublisher) worker(channel string, q chan []byte) {
	for raw := range q {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		_ = p.pub.PublishProto(ctx, channel, raw)
		cancel()
	}
}

func allocateSeq(ctx context.Context, tx pgx.Tx, projectID string, now time.Time) (int64, error) {
	var seq int64
	err := tx.QueryRow(ctx, `
		UPDATE projects SET activity_seq = activity_seq + 1, updated_at = GREATEST(updated_at, $2)
		WHERE id = $1 RETURNING activity_seq`, projectID, now).Scan(&seq)
	return seq, err
}

type activityInput struct {
	ProjectID string
	ActorID   string
	EventType chatv1.ProjectEventType
	TaskID    string
	CommentID string
	Event     *chatv1.ProjectEvent
}

func (s *Service) emitActivity(ctx context.Context, tx pgx.Tx, eff *effects, in activityInput, now time.Time) (int64, error) {
	seq, err := allocateSeq(ctx, tx, in.ProjectID, now)
	if err != nil {
		return 0, err
	}
	ev := in.Event
	if ev == nil {
		ev = &chatv1.ProjectEvent{}
	}
	ev.Version = 1
	ev.ProjectId = in.ProjectID
	ev.Seq = seq
	ev.Type = in.EventType
	ev.SentAtMs = now.UnixMilli()
	payload, err := protojson.MarshalOptions{UseProtoNames: true}.Marshal(ev)
	if err != nil {
		return 0, err
	}
	var taskID, commentID *string
	if in.TaskID != "" {
		taskID = &in.TaskID
	}
	if in.CommentID != "" {
		commentID = &in.CommentID
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO project_activity (project_id, seq, actor_id, event_type, task_id, comment_id, payload, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)`,
		in.ProjectID, seq, nullable(in.ActorID), int16(in.EventType), taskID, commentID, string(payload), now); err != nil {
		return 0, err
	}
	eff.projectID = in.ProjectID
	eff.events = append(eff.events, ev)
	return seq, nil
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

func (s *Service) notify(ctx context.Context, tx pgx.Tx, eff *effects, project projectRow, actorID string, kind chatv1.NotificationKind, recipientID, taskID, commentID string, now time.Time) error {
	if recipientID == "" || recipientID == actorID {
		return nil
	}
	if eff.notified == nil {
		eff.notified = map[string]struct{}{}
	}
	if _, dup := eff.notified[recipientID]; dup {
		return nil
	}
	eff.notified[recipientID] = struct{}{}
	id := "ntf_" + newUUIDv7()
	var task, comment, actor *string
	if taskID != "" {
		task = &taskID
	}
	if commentID != "" {
		comment = &commentID
	}
	if actorID != "" {
		actor = &actorID
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO notifications (id, user_id, workspace_id, kind, project_id, task_id, comment_id, actor_id, created_at, version)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1)`,
		id, recipientID, project.WorkspaceID, int16(kind), project.ID, task, comment, actor, now); err != nil {
		return err
	}
	eff.notifyUsers[recipientID] = struct{}{}
	return nil
}

func (s *Service) audit(ctx context.Context, tx pgx.Tx, project projectRow, actorID, event, targetType, targetID string, now time.Time) error {
	var targetTypePtr, targetIDPtr *string
	if targetType != "" {
		targetTypePtr = &targetType
	}
	if targetID != "" {
		targetIDPtr = &targetID
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO pm_audit (workspace_id, project_id, actor_id, event, target_type, target_id, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)`,
		project.WorkspaceID, project.ID, nullable(actorID), event, targetTypePtr, targetIDPtr, now)
	return err
}

func (s *Service) publishNotificationSummaries(ctx context.Context, users map[string]struct{}) {
	for uid := range users {
		var count int
		if err := s.st.DB().QueryRow(ctx, `
			SELECT count(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL`, uid).Scan(&count); err != nil {
			continue
		}
		var latest *chatv1.Notification
		var n notificationRow
		err := s.st.DB().QueryRow(ctx, notificationColumns+`
			FROM notifications WHERE user_id = $1 AND read_at IS NULL
			ORDER BY created_at DESC, id DESC LIMIT 1`, uid).Scan(n.scanDest()...)
		if err == nil {
			latest = n.proto()
		}
		ev := &chatv1.UserEvent{
			Version:  1,
			Type:     chatv1.UserEventType_USER_EVENT_TYPE_NOTIFICATION_SUMMARY,
			SentAtMs: s.now().UnixMilli(),
			Payload:  &chatv1.UserEvent_NotificationSummary{NotificationSummary: &chatv1.NotificationSummary{UnreadCount: uint32(count), LatestNotification: latest}},
		}
		raw, err := proto.Marshal(ev)
		if err != nil {
			continue
		}
		s.pubQueue.enqueue("user:"+uid, raw)
	}
}

var mentionRe = regexp.MustCompile(`(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{1,32})`)

func extractMentionHandles(text string) []string {
	matches := mentionRe.FindAllStringSubmatch(text, -1)
	seen := map[string]struct{}{}
	out := make([]string, 0, len(matches))
	for _, m := range matches {
		h := strings.ToLower(m[1])
		if _, ok := seen[h]; ok {
			continue
		}
		seen[h] = struct{}{}
		out = append(out, h)
	}
	return out
}

// resolveMentionedUsers returns workspace users with read access to project
// whose handle is mentioned in text.
func (s *Service) resolveMentionedUsers(ctx context.Context, tx pgx.Tx, project projectRow, text string) ([]string, error) {
	handles := extractMentionHandles(text)
	if len(handles) == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `
		SELECT u.id
		FROM users u
		JOIN workspace_members wm ON wm.user_id = u.id AND wm.workspace_id = $1
		LEFT JOIN project_members pm ON pm.project_id = $2 AND pm.user_id = u.id
		WHERE lower(u.handle) = ANY($3)
		  AND ($4 = 1 OR pm.user_id IS NOT NULL OR wm.role IN ('owner', 'admin'))
		ORDER BY u.id`,
		project.WorkspaceID, project.ID, handles, project.Visibility)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// notifyMentions creates MENTIONED notifications for mentioned users.
func (s *Service) notifyMentions(ctx context.Context, tx pgx.Tx, eff *effects, project projectRow, actorID, text, taskID, commentID string, now time.Time) error {
	ids, err := s.resolveMentionedUsers(ctx, tx, project, text)
	if err != nil {
		return err
	}
	for _, uid := range ids {
		if err := s.notify(ctx, tx, eff, project, actorID, chatv1.NotificationKind_NOTIFICATION_KIND_MENTIONED, uid, taskID, commentID, now); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) addWatcher(ctx context.Context, tx pgx.Tx, taskID, userID string, now time.Time) error {
	if userID == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO project_task_watchers (task_id, user_id, created_at) VALUES ($1, $2, $3)
		ON CONFLICT DO NOTHING`, taskID, userID, now)
	return err
}

func (s *Service) watcherIDs(ctx context.Context, tx pgx.Tx, taskID string) ([]string, error) {
	rows, err := tx.Query(ctx, `SELECT user_id FROM project_task_watchers WHERE task_id = $1 ORDER BY user_id`, taskID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func (s *Service) isWatching(ctx context.Context, q queryRower, taskID, userID string) bool {
	var one int
	err := q.QueryRow(ctx, `SELECT 1 FROM project_task_watchers WHERE task_id = $1 AND user_id = $2`, taskID, userID).Scan(&one)
	return err == nil
}
