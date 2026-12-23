// Package projects implements ProjectService (docs/13): workspace-scoped
// projects, sections, labels, tasks, checklist items, comments, attachments,
// links, notifications, activity/sync, and permission-filtered task search.
package projects

import (
	"context"
	"errors"
	"reflect"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/realtime"
	"example.com/chat/internal/store"
)

const (
	permView            uint32 = 1
	permEdit            uint32 = 2
	permManage          uint32 = 4
	permDelete          uint32 = 8
	permCommentModerate uint32 = 16
	permAudit           uint32 = 32
	permWatch           uint32 = 64
)

const (
	visibilityWorkspace int16 = 1
	visibilityPrivate   int16 = 2

	statusActive   int16 = 1
	statusArchived int16 = 2

	roleViewer int16 = 1
	roleEditor int16 = 2
	roleLead   int16 = 3

	sectionTodo       int16 = 1
	sectionInProgress int16 = 2
	sectionDone       int16 = 3
)

// Options configures the ProjectService.
type Options struct {
	Publisher       realtime.Publisher
	PresignDownload func(ctx context.Context, objectKey string) string
	Now             func() time.Time
	PMEnabled       bool
}

// Service implements ProjectService.
type Service struct {
	chatv1connect.UnimplementedProjectServiceHandler
	st        *store.Store
	pub       realtime.Publisher
	presign   func(ctx context.Context, objectKey string) string
	now       func() time.Time
	pmEnabled bool
	pubQueue  *orderedPublisher
}

// NewService builds the project management handler.
func NewService(st *store.Store, opts Options) *Service {
	pub := opts.Publisher
	if pub == nil {
		pub = realtime.NopPublisher{}
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	s := &Service{
		st:        st,
		pub:       pub,
		presign:   opts.PresignDownload,
		now:       now,
		pmEnabled: opts.PMEnabled,
	}
	s.pubQueue = newOrderedPublisher(pub)
	return s
}

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}

func (s *Service) requirePrincipal(ctx context.Context) (auth.Principal, *connect.Error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return auth.Principal{}, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !s.pmEnabled {
		return auth.Principal{}, httpx.Error(connect.CodeUnimplemented, "feature_disabled", "project management is disabled")
	}
	return p, nil
}

func storageErr(err error) *connect.Error {
	if err == nil {
		return nil
	}
	return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
}

func isUniqueViolation(err error) bool {
	var pgErr interface{ SQLState() string }
	if errors.As(err, &pgErr) {
		return pgErr.SQLState() == "23505"
	}
	return false
}

type projectRow struct {
	ID            string
	WorkspaceID   string
	Key           string
	Name          string
	Description   string
	Visibility    int16
	LeadID        string
	Status        int16
	ActivitySeq   int64
	Version       int64
	CreatedBy     string
	CreatedAt     time.Time
	UpdatedAt     time.Time
	ArchivedAt    *time.Time
	DeletedAt     *time.Time
	WorkspaceRole string
	ProjectRole   int16
	Perms         uint32
	OpenTaskCount int
	MemberCount   int
}

const projectSelectColumns = `p.id, p.workspace_id, p.key, p.name, p.description_markdown,
	p.visibility, p.lead_id, p.status, p.activity_seq, p.version, p.created_by,
	p.created_at, p.updated_at, p.archived_at, p.deleted_at,
	wm.role, COALESCE(pm.role, 0),
	(SELECT count(*) FROM project_tasks t WHERE t.project_id = p.id AND t.deleted_at IS NULL AND t.completed_at IS NULL)::int,
	(SELECT count(*) FROM project_members m WHERE m.project_id = p.id)::int`

func scanProjectRow(row pgx.Row) (projectRow, error) {
	var r projectRow
	err := row.Scan(&r.ID, &r.WorkspaceID, &r.Key, &r.Name, &r.Description,
		&r.Visibility, &r.LeadID, &r.Status, &r.ActivitySeq, &r.Version, &r.CreatedBy,
		&r.CreatedAt, &r.UpdatedAt, &r.ArchivedAt, &r.DeletedAt,
		&r.WorkspaceRole, &r.ProjectRole, &r.OpenTaskCount, &r.MemberCount)
	if err != nil {
		return projectRow{}, err
	}
	r.Perms = effectivePerms(r.WorkspaceRole, r.ProjectRole, r.Visibility)
	return r, nil
}

func effectivePerms(wsRole string, projectRole int16, visibility int16) uint32 {
	workspaceAdmin := wsRole == "owner" || wsRole == "admin"
	if workspaceAdmin {
		return permView | permEdit | permManage | permDelete | permCommentModerate | permAudit | permWatch
	}
	if visibility == visibilityPrivate && projectRole == 0 {
		return 0
	}
	switch projectRole {
	case roleLead:
		return permView | permEdit | permManage | permDelete | permCommentModerate | permWatch
	case roleEditor:
		return permView | permEdit | permWatch
	case roleViewer:
		return permView | permWatch
	default:
		// Implicit viewer on a WORKSPACE project.
		if visibility == visibilityWorkspace {
			return permView | permWatch
		}
		return 0
	}
}

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func loadProjectAccess(ctx context.Context, q pgx.Tx, userID, projectID string, forUpdate bool) (projectRow, error) {
	lock := ""
	if forUpdate {
		lock = " FOR UPDATE OF p"
	}
	row := q.QueryRow(ctx, `
		SELECT `+projectSelectColumns+`
		FROM projects p
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
		WHERE p.id = $1 AND p.deleted_at IS NULL`+lock, projectID, userID)
	r, err := scanProjectRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return projectRow{}, notFound("project_not_found")
		}
		return projectRow{}, storageErr(err)
	}
	if r.Perms == 0 {
		return projectRow{}, notFound("project_not_found")
	}
	return r, nil
}

func loadProjectAccessRead(ctx context.Context, q queryRower, userID, projectID string) (projectRow, error) {
	row := q.QueryRow(ctx, `
		SELECT `+projectSelectColumns+`
		FROM projects p
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
		WHERE p.id = $1 AND p.deleted_at IS NULL`, projectID, userID)
	r, err := scanProjectRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return projectRow{}, notFound("project_not_found")
		}
		return projectRow{}, storageErr(err)
	}
	if r.Perms == 0 {
		return projectRow{}, notFound("project_not_found")
	}
	return r, nil
}

func requirePerm(r projectRow, perm uint32) error {
	if r.Perms&perm == 0 {
		return permissionDenied()
	}
	return nil
}

func requireActive(r projectRow) error {
	if r.Status == statusArchived {
		return httpx.Error(connect.CodeFailedPrecondition, "project_archived", "project is archived")
	}
	return nil
}

// FilterViewable returns the subset of projectIDs the user can view. Used by
// realtime project channel authorization.
func (s *Service) FilterViewable(ctx context.Context, userID string, projectIDs []string) (map[string]struct{}, error) {
	out := make(map[string]struct{}, len(projectIDs))
	if len(projectIDs) == 0 || !s.pmEnabled {
		return out, nil
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT p.id
		FROM projects p
		JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
		LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
		WHERE p.id = ANY($1) AND p.deleted_at IS NULL
		  AND (p.visibility = 1 OR pm.user_id IS NOT NULL OR wm.role IN ('owner', 'admin'))`,
		projectIDs, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = struct{}{}
	}
	return out, rows.Err()
}

func (s *Service) projectProto(r projectRow) *chatv1.Project {
	out := &chatv1.Project{
		Id:                  r.ID,
		WorkspaceId:         r.WorkspaceID,
		Key:                 r.Key,
		Name:                r.Name,
		DescriptionMarkdown: r.Description,
		Visibility:          chatv1.ProjectVisibility(r.Visibility),
		LeadId:              r.LeadID,
		Status:              chatv1.ProjectStatus(r.Status),
		ActivitySeq:         r.ActivitySeq,
		Version:             r.Version,
		CreatedBy:           r.CreatedBy,
		CreatedAt:           timestamppb.New(r.CreatedAt),
		UpdatedAt:           timestamppb.New(r.UpdatedAt),
		CallerPermissions:   r.Perms,
		OpenTaskCount:       uint32(r.OpenTaskCount),
		MemberCount:         uint32(r.MemberCount),
	}
	if r.ArchivedAt != nil {
		out.ArchivedAt = timestamppb.New(*r.ArchivedAt)
	}
	if r.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*r.DeletedAt)
	}
	return out
}

// ---- Idempotency + post-commit effects ----

type effects struct {
	projectID   string
	events      []*chatv1.ProjectEvent
	userEvents  map[string]*chatv1.UserEvent
	notifyUsers map[string]struct{}
	notified    map[string]struct{}
}

func newEffects() *effects {
	return &effects{userEvents: map[string]*chatv1.UserEvent{}, notifyUsers: map[string]struct{}{}}
}

func (s *Service) dispatch(ctx context.Context, eff *effects) {
	if eff == nil {
		return
	}
	for _, ev := range eff.events {
		raw, err := proto.Marshal(ev)
		if err != nil {
			continue
		}
		s.pubQueue.enqueue("project:"+ev.ProjectId, raw)
	}
	for uid, ev := range eff.userEvents {
		raw, err := proto.Marshal(ev)
		if err != nil {
			continue
		}
		s.pubQueue.enqueue("user:"+uid, raw)
	}
	// Notification summary is best-effort; ListNotifications is truth.
	if len(eff.notifyUsers) > 0 {
		go s.publishNotificationSummaries(context.WithoutCancel(ctx), eff.notifyUsers)
	}
}

type writeOutcome[T proto.Message] struct {
	resp T
	eff  *effects
}

// runIdempotent executes fn in a transaction serialized by (user, idempotency
// key), persisting the response for 24h. Replays return the stored response
// without re-running side effects.
//
// WHY an advisory xact lock + request hash:
//   - The lock serializes concurrent retries of the same key so two clients
//     cannot both execute the write before the first response is stored.
//   - Same key + same payload returns the stored response (safe network retry);
//     same key + different payload is a client bug and is rejected.
//   - The stored response is written in the same transaction as the mutation, so
//     a crash can never leave a committed write without its replay record.
//   - The transaction lock is released automatically at commit/rollback.
func runIdempotent[T proto.Message](
	ctx context.Context,
	s *Service,
	userID, rpc, key string,
	req proto.Message,
	fn func(tx pgx.Tx, eff *effects) (T, error),
) (T, *effects, error) {
	var zero T
	if !validRequestID(key) {
		return zero, nil, httpx.Error(connect.CodeInvalidArgument, "invalid_request_id", "client_request_id is required")
	}
	if len(key) > 64 {
		return zero, nil, httpx.Error(connect.CodeInvalidArgument, "invalid_request_id", "client_request_id is too long")
	}
	hash, err := requestHash(rpc, req)
	if err != nil {
		return zero, nil, httpx.Error(connect.CodeInternal, "internal", "failed to hash request")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return zero, nil, storageErr(err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1))`, "pm_idem:"+userID+":"+key); err != nil {
		return zero, nil, storageErr(err)
	}
	var (
		storedRPC  string
		storedHash []byte
		storedResp []byte
		expiresAt  time.Time
	)
	err = tx.QueryRow(ctx, `
		SELECT rpc, request_hash, response, expires_at FROM pm_idempotency
		WHERE user_id = $1 AND key = $2 FOR UPDATE`, userID, key).
		Scan(&storedRPC, &storedHash, &storedResp, &expiresAt)
	if err == nil {
		now := s.now()
		if expiresAt.After(now) {
			if storedRPC != rpc || string(storedHash) != string(hash) {
				return zero, nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "idempotency key reused with a different request")
			}
			rt := reflect.TypeOf(zero)
			if rt == nil || rt.Kind() != reflect.Ptr {
				return zero, nil, httpx.Error(connect.CodeInternal, "internal", "invalid response type")
			}
			replay := reflect.New(rt.Elem()).Interface().(T)
			if err := proto.Unmarshal(storedResp, replay); err != nil {
				return zero, nil, httpx.Error(connect.CodeInternal, "internal", "failed to decode stored response")
			}
			return replay, nil, nil
		}
		if _, err := tx.Exec(ctx, `DELETE FROM pm_idempotency WHERE user_id = $1 AND key = $2`, userID, key); err != nil {
			return zero, nil, storageErr(err)
		}
	} else if !errors.Is(err, pgx.ErrNoRows) {
		return zero, nil, storageErr(err)
	}

	eff := newEffects()
	resp, err := fn(tx, eff)
	if err != nil {
		return zero, nil, err
	}
	rawResp, err := proto.Marshal(resp)
	if err != nil {
		return zero, nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode response")
	}
	now := s.now()
	if _, err := tx.Exec(ctx, `
		INSERT INTO pm_idempotency (user_id, key, rpc, request_hash, response, created_at, expires_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT (user_id, key) DO UPDATE SET
		 rpc = EXCLUDED.rpc, request_hash = EXCLUDED.request_hash, response = EXCLUDED.response,
		 created_at = EXCLUDED.created_at, expires_at = EXCLUDED.expires_at`,
		userID, key, rpc, hash, rawResp, now, now.Add(24*time.Hour)); err != nil {
		return zero, nil, storageErr(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return zero, nil, storageErr(err)
	}
	return resp, eff, nil
}

func requestHash(rpc string, req proto.Message) ([]byte, error) {
	clone := proto.Clone(req)
	// Canonical deterministic bytes of the request as sent (includes fields).
	b, err := proto.MarshalOptions{Deterministic: true}.Marshal(clone)
	if err != nil {
		return nil, err
	}
	h := sha256Hash(rpc, b)
	return h, nil
}

func httpxError(code connect.Code, reason, msg string) *connect.Error {
	return httpx.Error(code, reason, msg)
}
