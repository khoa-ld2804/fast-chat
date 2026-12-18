package seed

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/store"
)

type seedWorkspace struct {
	ID         string
	Name       string
	Initials   string
	Tone       string
	Domain     string
	InviteCode string
	OwnerID    string
	CreatedAt  string
}

var seedWorkspaces = []seedWorkspace{
	{ID: "chat", Name: "Chat", Initials: "C", Tone: "accent", Domain: "chat-studio", InviteCode: "7F3A-K9Q2", OwnerID: "alex", CreatedAt: "2026-11-20T09:00:00Z"},
	{ID: "studio", Name: "Studio", Initials: "S", Tone: "success", Domain: "studio", InviteCode: "STUDIO-7Q2M", OwnerID: "alex", CreatedAt: "2026-12-01T09:00:00Z"},
}

// insertSeedWorkspaces is called inside the fresh-database seed transaction.
func insertSeedWorkspaces(ctx context.Context, tx pgx.Tx) error {
	for _, w := range seedWorkspaces {
		ts := mustTS(w.CreatedAt)
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspaces (id, name, initials, tone, domain, invite_code, owner_id, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)`,
			w.ID, w.Name, w.Initials, w.Tone, w.Domain, w.InviteCode, w.OwnerID, ts); err != nil {
			return fmt.Errorf("seed workspace %s: %w", w.ID, err)
		}
		for _, u := range seedUsers {
			if u.ID == "deleted" {
				continue
			}
			role := "member"
			if u.ID == w.OwnerID {
				role = "owner"
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
				VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
				w.ID, u.ID, role, ts); err != nil {
				return fmt.Errorf("seed workspace member %s/%s: %w", w.ID, u.ID, err)
			}
		}
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO user_workspaces (user_id, workspace_id, updated_at)
		VALUES ('alex', 'chat', $1) ON CONFLICT DO NOTHING`, mustTS(roomCreated)); err != nil {
		return fmt.Errorf("seed active workspace: %w", err)
	}
	return nil
}

func workspaceOrDefault(id string) string {
	if id == "" {
		return "chat"
	}
	return id
}

// ensureLegacyWorkspaces backfills the two seeded workspaces for databases that
// were seeded before workspaces existed. Idempotent: no-op once any workspace exists.
func ensureLegacyWorkspaces(ctx context.Context, st *store.Store) error {
	tx, err := st.DB().Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin workspace backfill: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('chat_workspace_backfill'))`); err != nil {
		return fmt.Errorf("lock workspace backfill: %w", err)
	}
	var count int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM workspaces`).Scan(&count); err != nil {
		return fmt.Errorf("count workspaces: %w", err)
	}
	if count > 0 {
		return nil
	}
	var hasAlex bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE id = 'alex')`).Scan(&hasAlex); err != nil {
		return fmt.Errorf("check seed user: %w", err)
	}
	if !hasAlex {
		return nil
	}
	// Only populate members that exist in this database (seed users; deleted may be absent).
	for _, w := range seedWorkspaces {
		ts := mustTS(w.CreatedAt)
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspaces (id, name, initials, tone, domain, invite_code, owner_id, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8) ON CONFLICT DO NOTHING`,
			w.ID, w.Name, w.Initials, w.Tone, w.Domain, w.InviteCode, w.OwnerID, ts); err != nil {
			return fmt.Errorf("backfill workspace %s: %w", w.ID, err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO workspace_members (workspace_id, user_id, role, joined_at)
			SELECT $1, u.id, CASE WHEN u.id = $2 THEN 'owner' ELSE 'member' END, $3
			FROM users u WHERE u.id = ANY($4)
			ON CONFLICT DO NOTHING`,
			w.ID, w.OwnerID, ts, seedMemberIDs()); err != nil {
			return fmt.Errorf("backfill workspace members %s: %w", w.ID, err)
		}
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO user_workspaces (user_id, workspace_id, updated_at)
		SELECT 'alex', 'chat', $1 WHERE EXISTS (SELECT 1 FROM workspace_members WHERE workspace_id = 'chat' AND user_id = 'alex')
		ON CONFLICT DO NOTHING`, mustTS(roomCreated)); err != nil {
		return fmt.Errorf("backfill active workspace: %w", err)
	}
	// Existing rooms predate workspaces and belong to the default Chat workspace.
	if _, err := tx.Exec(ctx, `UPDATE rooms SET workspace_id = 'chat' WHERE workspace_id IS NULL`); err != nil {
		return fmt.Errorf("backfill room workspace: %w", err)
	}
	// Seed the Studio workspace's general channel if it is not present yet.
	var studioRoomExists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM rooms WHERE id = 'studio-general')`).Scan(&studioRoomExists); err != nil {
		return fmt.Errorf("check studio room: %w", err)
	}
	if !studioRoomExists {
		created := mustTS(roomCreated)
		ts := mustTS(seedDate + "T09:00:00Z")
		if _, err := tx.Exec(ctx, `
			INSERT INTO rooms (id, kind, name, topic, owner_id, direct_key, last_seq, last_activity_at, created_at, workspace_id)
			VALUES ('studio-general', $1, 'general', 'Studio-wide updates and planning', 'alex', NULL, 0, $2, $3, 'studio')`,
			int16(chatv1.RoomKind_ROOM_KIND_GROUP), ts, created); err != nil {
			return fmt.Errorf("backfill studio room: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO room_members (room_id, user_id, role, joined_at)
			SELECT 'studio-general', u.id, CASE WHEN u.id = 'alex' THEN $1::smallint ELSE $2::smallint END, $3
			FROM users u WHERE u.id = ANY($4)
			ON CONFLICT DO NOTHING`,
			int16(chatv1.MemberRole_MEMBER_ROLE_OWNER), int16(chatv1.MemberRole_MEMBER_ROLE_MEMBER),
			created, seedMemberIDs()); err != nil {
			return fmt.Errorf("backfill studio room members: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit workspace backfill: %w", err)
	}
	return nil
}

func seedMemberIDs() []string {
	ids := make([]string, 0, len(seedUsers))
	for _, u := range seedUsers {
		ids = append(ids, u.ID)
	}
	return ids
}
