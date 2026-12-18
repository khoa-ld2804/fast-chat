// Package workspace implements WorkspaceService: Postgres-backed workspaces,
// memberships, company settings, and workspace-scoped channel creation.
package workspace

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	roleOwner  = "owner"
	roleAdmin  = "admin"
	roleMember = "member"
)

const defaultGeneralTopic = "Company-wide updates and planning"

// Service implements WorkspaceService.
type Service struct {
	chatv1connect.UnimplementedWorkspaceServiceHandler
	st *store.Store
}

// NewService builds the workspace handler.
func NewService(st *store.Store) *Service { return &Service{st: st} }

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}

func uniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func canManageWorkspace(role string) bool {
	return role == roleOwner || role == roleAdmin
}

func loadWorkspaceProto(ctx context.Context, q queryRower, workspaceID, userID string) (*chatv1.Workspace, error) {
	var (
		w                    chatv1.Workspace
		memberCount          int
		createdAt, updatedAt time.Time
	)
	err := q.QueryRow(ctx, `
		SELECT w.id, w.name, w.initials, w.tone, w.domain, w.invite_code, w.owner_id,
		       w.created_at, w.updated_at, m.role,
		       (SELECT count(*) FROM workspace_members wm WHERE wm.workspace_id = w.id)
		FROM workspaces w
		JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $2
		WHERE w.id = $1`, workspaceID, userID).Scan(
		&w.Id, &w.Name, &w.Initials, &w.Tone, &w.Domain, &w.InviteCode, &w.OwnerId,
		&createdAt, &updatedAt, &w.Role, &memberCount)
	if err != nil {
		return nil, err
	}
	w.MemberCount = int32(memberCount)
	w.CreatedAt = timestamppb.New(createdAt)
	w.UpdatedAt = timestamppb.New(updatedAt)
	return &w, nil
}

func (s *Service) ListWorkspaces(ctx context.Context, req *connect.Request[chatv1.ListWorkspacesRequest]) (*connect.Response[chatv1.ListWorkspacesResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT w.id, w.name, w.initials, w.tone, w.domain, w.invite_code, w.owner_id,
		       w.created_at, w.updated_at, m.role,
		       (SELECT count(*) FROM workspace_members wm WHERE wm.workspace_id = w.id)
		FROM workspaces w
		JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $1
		ORDER BY w.created_at ASC, w.id ASC`, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	resp := &chatv1.ListWorkspacesResponse{}
	for rows.Next() {
		var (
			w                    chatv1.Workspace
			memberCount          int
			createdAt, updatedAt time.Time
		)
		if err := rows.Scan(&w.Id, &w.Name, &w.Initials, &w.Tone, &w.Domain, &w.InviteCode,
			&w.OwnerId, &createdAt, &updatedAt, &w.Role, &memberCount); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		w.MemberCount = int32(memberCount)
		w.CreatedAt = timestamppb.New(createdAt)
		w.UpdatedAt = timestamppb.New(updatedAt)
		resp.Workspaces = append(resp.Workspaces, &w)
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if len(resp.Workspaces) == 0 {
		return connect.NewResponse(resp), nil
	}

	var activeID string
	err = s.st.DB().QueryRow(ctx, `SELECT workspace_id FROM user_workspaces WHERE user_id = $1`, p.UserID).Scan(&activeID)
	if err != nil && !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	found := false
	for _, w := range resp.Workspaces {
		if w.Id == activeID {
			found = true
			break
		}
	}
	if !found {
		activeID = resp.Workspaces[0].Id
	}
	resp.ActiveWorkspaceId = activeID
	return connect.NewResponse(resp), nil
}

func (s *Service) GetWorkspace(ctx context.Context, req *connect.Request[chatv1.GetWorkspaceRequest]) (*connect.Response[chatv1.Workspace], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if strings.TrimSpace(req.Msg.WorkspaceId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "workspace_id is required")
	}
	w, err := loadWorkspaceProto(ctx, s.st.DB(), req.Msg.WorkspaceId, p.UserID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(w), nil
}

func (s *Service) CreateWorkspace(ctx context.Context, req *connect.Request[chatv1.CreateWorkspaceRequest]) (*connect.Response[chatv1.CreateWorkspaceResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	name, ok := normalizeWorkspaceName(req.Msg.Name)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_name", "name must be 2-40 characters")
	}
	initialsRaw := req.Msg.Initials
	if strings.TrimSpace(initialsRaw) == "" {
		initialsRaw = defaultInitials(name)
	}
	initials, ok := normalizeWorkspaceInitials(initialsRaw)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_initials", "initials must be 1-2 characters")
	}
	tone, ok := normalizeTone(req.Msg.Tone)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_tone", "unsupported tone")
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	domain, err := uniqueDomain(ctx, tx, slugifyDomain(name))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	workspaceID := newUUIDv7()
	inviteCode, err := uniqueInviteCode(ctx, tx, workspaceID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `
		INSERT INTO workspaces (id, name, initials, tone, domain, invite_code, owner_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
		workspaceID, name, initials, tone, domain, inviteCode, p.UserID, now); err != nil {
		if uniqueViolation(err) {
			return nil, httpx.Error(connect.CodeAlreadyExists, "workspace_conflict", "workspace already exists")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
		VALUES ($1, $2, $3, $4)`, workspaceID, p.UserID, roleOwner, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	// Every workspace starts with a general channel owned by the creator.
	roomID := newUUIDv7()
	if _, err := tx.Exec(ctx, `
		INSERT INTO rooms (id, kind, name, topic, owner_id, direct_key, last_seq, last_activity_at, created_at, workspace_id)
		VALUES ($1, $2, $3, $4, $5, NULL, 0, $6, $6, $7)`,
		roomID, int16(chatv1.RoomKind_ROOM_KIND_GROUP), "general", defaultGeneralTopic, p.UserID, now, workspaceID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO room_members (room_id, user_id, role, joined_at)
		VALUES ($1, $2, $3, $4)`, roomID, p.UserID, int16(chatv1.MemberRole_MEMBER_ROLE_OWNER), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO read_states (room_id, user_id, last_read_seq, updated_at)
		VALUES ($1, $2, 0, $3)`, roomID, p.UserID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO user_workspaces (user_id, workspace_id, updated_at)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id, updated_at = EXCLUDED.updated_at`,
		p.UserID, workspaceID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	w, err := loadWorkspaceProto(ctx, s.st.DB(), workspaceID, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	general := &chatv1.Room{
		Id:               roomID,
		Kind:             chatv1.RoomKind_ROOM_KIND_GROUP,
		Name:             "general",
		Topic:            defaultGeneralTopic,
		OwnerId:          p.UserID,
		LastSeq:          0,
		LastActivityAtMs: now.UnixMilli(),
		CreatedAt:        timestamppb.New(now),
		WorkspaceId:      workspaceID,
	}
	return connect.NewResponse(&chatv1.CreateWorkspaceResponse{Workspace: w, GeneralChannel: general}), nil
}

func (s *Service) UpdateWorkspaceGeneral(ctx context.Context, req *connect.Request[chatv1.UpdateWorkspaceGeneralRequest]) (*connect.Response[chatv1.UpdateWorkspaceGeneralResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if strings.TrimSpace(req.Msg.WorkspaceId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "workspace_id is required")
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	role, err := lockedWorkspaceRole(ctx, tx, req.Msg.WorkspaceId, p.UserID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !canManageWorkspace(role) {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "workspace admin role required")
	}

	var (
		name, initials, tone, domain, inviteCode string
	)
	if err := tx.QueryRow(ctx, `
		SELECT name, initials, tone, domain, invite_code FROM workspaces WHERE id = $1`,
		req.Msg.WorkspaceId).Scan(&name, &initials, &tone, &domain, &inviteCode); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if strings.TrimSpace(req.Msg.Name) != "" {
		v, ok := normalizeWorkspaceName(req.Msg.Name)
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_name", "name must be 2-40 characters")
		}
		name = v
	}
	if strings.TrimSpace(req.Msg.Initials) != "" {
		v, ok := normalizeWorkspaceInitials(req.Msg.Initials)
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_initials", "initials must be 1-2 characters")
		}
		initials = v
	}
	if strings.TrimSpace(req.Msg.Tone) != "" {
		v, ok := normalizeTone(req.Msg.Tone)
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_tone", "unsupported tone")
		}
		tone = v
	}
	if strings.TrimSpace(req.Msg.Domain) != "" {
		v, ok := normalizeDomain(req.Msg.Domain)
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_domain", "domain must be 3-24 lowercase letters, numbers or hyphens")
		}
		domain = v
	}
	if strings.TrimSpace(req.Msg.InviteCode) != "" {
		v, ok := normalizeInviteCode(req.Msg.InviteCode)
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_invite_code", "invite_code must be 6-24 uppercase letters, numbers or hyphens")
		}
		inviteCode = v
	}

	if err := ensureWorkspaceFieldsUnique(ctx, tx, req.Msg.WorkspaceId, domain, inviteCode); err != nil {
		if errors.Is(err, errDomainTaken) {
			return nil, httpx.Error(connect.CodeAlreadyExists, "domain_taken", "workspace domain already in use")
		}
		if errors.Is(err, errInviteCodeTaken) {
			return nil, httpx.Error(connect.CodeAlreadyExists, "invite_code_taken", "invite code already in use")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `
		UPDATE workspaces SET name = $2, initials = $3, tone = $4, domain = $5, invite_code = $6, updated_at = $7
		WHERE id = $1`, req.Msg.WorkspaceId, name, initials, tone, domain, inviteCode, now); err != nil {
		if uniqueViolation(err) {
			return nil, httpx.Error(connect.CodeAlreadyExists, "workspace_conflict", "workspace domain or invite code already in use")
		}
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	w, err := loadWorkspaceProto(ctx, s.st.DB(), req.Msg.WorkspaceId, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.UpdateWorkspaceGeneralResponse{Workspace: w}), nil
}

func (s *Service) RenameWorkspace(ctx context.Context, req *connect.Request[chatv1.RenameWorkspaceRequest]) (*connect.Response[chatv1.RenameWorkspaceResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if strings.TrimSpace(req.Msg.WorkspaceId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "workspace_id is required")
	}
	name, ok := normalizeWorkspaceName(req.Msg.Name)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_workspace_name", "name must be 2-40 characters")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	role, err := lockedWorkspaceRole(ctx, tx, req.Msg.WorkspaceId, p.UserID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !canManageWorkspace(role) {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "workspace admin role required")
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE workspaces SET name = $2, updated_at = $3 WHERE id = $1`,
		req.Msg.WorkspaceId, name, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	w, err := loadWorkspaceProto(ctx, s.st.DB(), req.Msg.WorkspaceId, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.RenameWorkspaceResponse{Workspace: w}), nil
}

func (s *Service) DeleteWorkspace(ctx context.Context, req *connect.Request[chatv1.DeleteWorkspaceRequest]) (*connect.Response[chatv1.DeleteWorkspaceResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if strings.TrimSpace(req.Msg.WorkspaceId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "workspace_id is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var ownerID string
	err = tx.QueryRow(ctx, `SELECT owner_id FROM workspaces WHERE id = $1 FOR UPDATE`, req.Msg.WorkspaceId).Scan(&ownerID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if ownerID != p.UserID {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "only the workspace owner can delete it")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM workspaces WHERE id = $1`, req.Msg.WorkspaceId); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	// Persist the caller's fallback active workspace (others cascade and fall back on read).
	var fallback string
	err = tx.QueryRow(ctx, `
		SELECT w.id FROM workspaces w
		JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $1
		ORDER BY w.created_at ASC, w.id ASC LIMIT 1`, p.UserID).Scan(&fallback)
	if err != nil && !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if fallback != "" {
		if _, err := tx.Exec(ctx, `
			INSERT INTO user_workspaces (user_id, workspace_id, updated_at)
			VALUES ($1, $2, $3)
			ON CONFLICT (user_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id, updated_at = EXCLUDED.updated_at`,
			p.UserID, fallback, time.Now().UTC()); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.DeleteWorkspaceResponse{ActiveWorkspaceId: fallback}), nil
}

func (s *Service) SelectWorkspace(ctx context.Context, req *connect.Request[chatv1.SelectWorkspaceRequest]) (*connect.Response[chatv1.SelectWorkspaceResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if strings.TrimSpace(req.Msg.WorkspaceId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "workspace_id is required")
	}
	w, err := loadWorkspaceProto(ctx, s.st.DB(), req.Msg.WorkspaceId, p.UserID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "workspace_not_found", "workspace not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := s.st.DB().Exec(ctx, `
		INSERT INTO user_workspaces (user_id, workspace_id, updated_at)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id, updated_at = EXCLUDED.updated_at`,
		p.UserID, req.Msg.WorkspaceId, time.Now().UTC()); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.SelectWorkspaceResponse{ActiveWorkspaceId: req.Msg.WorkspaceId, Workspace: w}), nil
}

var (
	errDomainTaken     = errors.New("domain taken")
	errInviteCodeTaken = errors.New("invite code taken")
)

func lockedWorkspaceRole(ctx context.Context, tx pgx.Tx, workspaceID, userID string) (string, error) {
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspaces WHERE id = $1)`, workspaceID).Scan(&exists); err != nil {
		return "", err
	}
	if !exists {
		return "", pgx.ErrNoRows
	}
	var role string
	err := tx.QueryRow(ctx, `
		SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2`,
		workspaceID, userID).Scan(&role)
	if err != nil {
		if store.IsNoRows(err) {
			return "", pgx.ErrNoRows
		}
		return "", err
	}
	return role, nil
}

func uniqueDomain(ctx context.Context, tx pgx.Tx, base string) (string, error) {
	for i := 1; i <= 50; i++ {
		candidate := base
		if i > 1 {
			suffix := fmt.Sprintf("-%d", i)
			trim := base
			if len(trim)+len(suffix) > 24 {
				trim = strings.TrimRight(trim[:24-len(suffix)], "-")
			}
			candidate = trim + suffix
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspaces WHERE domain = $1)`, candidate).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return candidate, nil
		}
	}
	return "", errors.New("no unique workspace domain available")
}

func uniqueInviteCode(ctx context.Context, tx pgx.Tx, workspaceID string) (string, error) {
	for i := 0; i < 20; i++ {
		code := defaultInviteCode(fmt.Sprintf("%s:%d", workspaceID, i))
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspaces WHERE invite_code = $1)`, code).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return code, nil
		}
	}
	return "", errors.New("no unique invite code available")
}

func ensureWorkspaceFieldsUnique(ctx context.Context, tx pgx.Tx, workspaceID, domain, inviteCode string) error {
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspaces WHERE domain = $1 AND id <> $2)`, domain, workspaceID).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return errDomainTaken
	}
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM workspaces WHERE invite_code = $1 AND id <> $2)`, inviteCode, workspaceID).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return errInviteCodeTaken
	}
	return nil
}
