package projects

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func (s *Service) SyncProject(ctx context.Context, req *connect.Request[chatv1.SyncProjectRequest]) (*connect.Response[chatv1.SyncProjectResponse], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	if m.ProjectId == "" {
		return nil, invalidArg("invalid_id", "project_id is required")
	}
	limit := int(m.Limit)
	if limit == 0 {
		limit = 100
	}
	if limit < 0 || limit > maxPageLimit {
		return nil, limitError(connect.CodeInvalidArgument, "invalid_limit", "invalid limit", maxPageLimit)
	}
	project, err := loadProjectAccessRead(ctx, s.st.DB(), p.UserID, m.ProjectId)
	if err != nil {
		return nil, err
	}
	if m.AfterSeq < 0 || m.AfterSeq > project.ActivitySeq {
		return nil, invalidArg("invalid_range", "after_seq out of range")
	}
	if m.AfterSeq == project.ActivitySeq {
		return connect.NewResponse(&chatv1.SyncProjectResponse{NextSeq: m.AfterSeq}), nil
	}
	var minSeq *int64
	if err := s.st.DB().QueryRow(ctx, `
		SELECT min(seq) FROM project_activity WHERE project_id = $1`, project.ID).Scan(&minSeq); err != nil {
		return nil, storageErr(err)
	}
	compacted := minSeq == nil || *minSeq > m.AfterSeq+1
	if compacted {
		sections, err := s.loadSections(ctx, s.st.DB(), project.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		labels, err := s.loadLabels(ctx, s.st.DB(), project.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		snap := &chatv1.ProjectSnapshot{Project: s.projectProto(project)}
		for _, sec := range sections {
			snap.Sections = append(snap.Sections, sec.proto())
		}
		for _, l := range labels {
			snap.Labels = append(snap.Labels, l.proto())
		}
		return connect.NewResponse(&chatv1.SyncProjectResponse{
			NextSeq:      project.ActivitySeq,
			FullSnapshot: true,
			Snapshot:     snap,
		}), nil
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT seq, payload FROM project_activity
		WHERE project_id = $1 AND seq > $2
		ORDER BY seq ASC LIMIT $3`, project.ID, m.AfterSeq, limit+1)
	if err != nil {
		return nil, storageErr(err)
	}
	defer rows.Close()
	type actRow struct {
		seq     int64
		payload []byte
	}
	raws := []actRow{}
	for rows.Next() {
		var a actRow
		if err := rows.Scan(&a.seq, &a.payload); err != nil {
			return nil, storageErr(err)
		}
		raws = append(raws, a)
	}
	if err := rows.Err(); err != nil {
		return nil, storageErr(err)
	}
	hasMore := false
	if len(raws) > limit {
		raws = raws[:limit]
		hasMore = true
	}
	out := &chatv1.SyncProjectResponse{HasMore: hasMore, NextSeq: m.AfterSeq}
	for _, a := range raws {
		var ev chatv1.ProjectEvent
		if err := protojson.Unmarshal(a.payload, &ev); err != nil {
			return nil, httpxErrorInternal()
		}
		out.Events = append(out.Events, &ev)
		out.NextSeq = ev.Seq
	}
	return connect.NewResponse(out), nil
}

func httpxErrorInternal() *connect.Error {
	return connect.NewError(connect.CodeInternal, errors.New("failed to decode activity event"))
}

func cleanMessageTitle(raw string, attachmentFilename string) string {
	r := []rune(raw)
	var b strings.Builder
	lastSpace := false
	for _, ch := range r {
		if ch == '\n' || ch == '\r' || ch == '\t' || ch < 0x20 || ch == 0x7f {
			if !lastSpace {
				b.WriteByte(' ')
				lastSpace = true
			}
			continue
		}
		lastSpace = false
		b.WriteRune(ch)
	}
	title := strings.TrimSpace(b.String())
	if title != "" {
		if utf8.RuneCountInString(title) > 120 {
			title = string([]rune(title)[:120])
		}
		if norm, ok := normalizeText(title, maxTaskTitleRunes); ok {
			return norm
		}
		title = strings.TrimSpace(string([]rune(title)[:min(len([]rune(title)), maxTaskTitleRunes)]))
		if norm, ok := normalizeText(title, maxTaskTitleRunes); ok {
			return norm
		}
	}
	if attachmentFilename != "" {
		if norm, ok := normalizeText(attachmentFilename, maxTaskTitleRunes); ok {
			return norm
		}
	}
	return "Task from message"
}

func messageTitleFromAttachments(raw []byte) string {
	if len(raw) == 0 {
		return ""
	}
	var items []struct {
		Filename string `json:"filename"`
	}
	if err := json.Unmarshal(raw, &items); err != nil {
		return ""
	}
	for _, it := range items {
		if strings.TrimSpace(it.Filename) != "" {
			return it.Filename
		}
	}
	return ""
}
func taskFromMessageHash(messageID, projectID, sectionID, title string) []byte {
	h := sha256.Sum256([]byte(messageID + "\x00" + projectID + "\x00" + sectionID + "\x00" + title))
	return h[:]
}

func (s *Service) CreateTaskFromMessage(ctx context.Context, req *connect.Request[chatv1.CreateTaskFromMessageRequest]) (*connect.Response[chatv1.Task], error) {
	p, aerr := s.requirePrincipal(ctx)
	if aerr != nil {
		return nil, aerr
	}
	m := req.Msg
	resp, eff, err := runIdempotent(ctx, s, p.UserID, "CreateTaskFromMessage", m.ClientRequestId, m, func(tx pgx.Tx, eff *effects) (*chatv1.Task, error) {
		if m.MessageId == "" {
			return nil, notFound("message_not_found")
		}
		if m.ClientTaskId != "" && !validRequestID(m.ClientTaskId) {
			return nil, invalidArg("invalid_client_task_id", "invalid client_task_id")
		}
		project, err := loadProjectAccess(ctx, tx, p.UserID, m.ProjectId, true)
		if err != nil {
			return nil, err
		}
		if err := requirePerm(project, permEdit); err != nil {
			return nil, err
		}
		if err := requireActive(project); err != nil {
			return nil, err
		}
		var text string
		var attachments []byte
		err = tx.QueryRow(ctx, `
			SELECT m.text, m.attachments FROM messages m
			JOIN room_members rm ON rm.room_id = m.room_id AND rm.user_id = $2
			WHERE m.id = $1 AND m.deleted_at IS NULL`, m.MessageId, p.UserID).Scan(&text, &attachments)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, notFound("message_not_found")
		}
		if err != nil {
			return nil, storageErr(err)
		}
		var sec sectionRow
		if m.SectionId == "" {
			sec, err = s.defaultTodoSection(ctx, tx, project.ID)
		} else {
			sec, err = s.loadSectionInProject(ctx, tx, project.ID, m.SectionId, false)
		}
		if err != nil {
			return nil, err
		}
		title := cleanMessageTitle(text, messageTitleFromAttachments(attachments))
		hash := taskFromMessageHash(m.MessageId, project.ID, sec.ID, title)
		if m.ClientTaskId != "" {
			var existingID string
			var existingHash []byte
			var existingDeleted *time.Time
			err := tx.QueryRow(ctx, `
				SELECT id, client_task_hash, deleted_at FROM project_tasks
				WHERE project_id = $1 AND client_task_id = $2`, project.ID, m.ClientTaskId).
				Scan(&existingID, &existingHash, &existingDeleted)
			if err == nil {
				if existingDeleted != nil {
					return nil, notFound("task_not_found")
				}
				if string(existingHash) != string(hash) {
					return nil, httpxError(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_task_id reused with a different payload")
				}
				existing, err := scanTask(tx.QueryRow(ctx, `
					SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, existingID))
				if err != nil {
					return nil, storageErr(err)
				}
				s.withWatch(ctx, tx, p.UserID, &existing)
				return existing.proto(), nil
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return nil, storageErr(err)
			}
		}
		var taskCount int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM project_tasks WHERE project_id = $1 AND deleted_at IS NULL`, project.ID).Scan(&taskCount); err != nil {
			return nil, storageErr(err)
		}
		if taskCount >= 5000 {
			return nil, httpxError(connect.CodeResourceExhausted, "task_limit_reached", "task limit reached")
		}
		number, err := s.nextTaskNumber(ctx, tx, project.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		rank, err := s.appendTaskRank(ctx, tx, sec.ID)
		if err != nil {
			return nil, storageErr(err)
		}
		now := s.now()
		taskID := "tsk_" + newUUIDv7()
		var completedAt *time.Time
		if sec.Kind == sectionDone {
			completedAt = &now
		}
		var clientTaskID *string
		var clientHash []byte
		if m.ClientTaskId != "" {
			clientTaskID = &m.ClientTaskId
			clientHash = hash
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_tasks (id, project_id, section_id, number, title, description_markdown,
			 priority, rank, completed_at, version, created_by, created_at, updated_at, client_task_id, client_task_hash)
			VALUES ($1, $2, $3, $4, $5, '', 0, $6, $7, 1, $8, $9, $9, $10, $11)`,
			taskID, project.ID, sec.ID, number, title, rank, completedAt, p.UserID, now, clientTaskID, clientHash); err != nil {
			if isUniqueViolation(err) {
				return nil, httpxError(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_task_id reused with a different payload")
			}
			return nil, storageErr(err)
		}
		linkID := "lnk_" + newUUIDv7()
		if _, err := tx.Exec(ctx, `
			INSERT INTO project_task_links (id, task_id, kind, ref_id, created_by, created_at)
			VALUES ($1, $2, 1, $3, $4, $5)`, linkID, taskID, m.MessageId, p.UserID, now); err != nil {
			return nil, storageErr(err)
		}
		_ = s.addWatcher(ctx, tx, taskID, p.UserID, now)
		task, err := scanTask(tx.QueryRow(ctx, `
			SELECT `+taskColumnsNoAlias+` FROM project_tasks t JOIN projects p ON p.id = t.project_id WHERE t.id = $1`, taskID))
		if err != nil {
			return nil, storageErr(err)
		}
		if _, err := s.emitActivity(ctx, tx, eff, activityInput{
			ProjectID: project.ID, ActorID: p.UserID, TaskID: taskID,
			EventType: chatv1.ProjectEventType_PROJECT_EVENT_TYPE_TASK_CREATED,
			Event:     taskEventPayload(task),
		}, now); err != nil {
			return nil, storageErr(err)
		}
		s.withWatch(ctx, tx, p.UserID, &task)
		return task.proto(), nil
	})
	if err != nil {
		return nil, err
	}
	s.dispatch(ctx, eff)
	return connect.NewResponse(resp), nil
}
