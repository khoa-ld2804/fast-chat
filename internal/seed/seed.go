// Package seed inserts deterministic initial test data into an empty database.
package seed

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/store"
)

// DemoEmail / DemoPassword are the documented demo credentials (README).
const (
	DemoEmail    = "alex@example.com"
	DemoPassword = demoPassword
)

// Run seeds the database only when users is empty. Safe to call on every boot.
func Run(ctx context.Context, st *store.Store) error {
	var count int
	if err := st.DB().QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&count); err != nil {
		return fmt.Errorf("count users: %w", err)
	}
	if count > 0 {
		return ensureLegacyWorkspaces(ctx, st)
	}

	hash, err := auth.HashPassword(demoPassword)
	if err != nil {
		return fmt.Errorf("hash demo password: %w", err)
	}
	tx, err := st.DB().Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin seed: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('chat_seed'))`); err != nil {
		return fmt.Errorf("lock seed: %w", err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM users`).Scan(&count); err != nil {
		return fmt.Errorf("recheck users: %w", err)
	}
	if count > 0 {
		return tx.Commit(ctx)
	}
	if err := seedAll(ctx, tx, hash); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit seed: %w", err)
	}
	return nil
}

func seedAll(ctx context.Context, tx pgx.Tx, passwordHash string) error {
	const seedNow = seedDate + "T10:15:00Z"
	now := mustTS(seedNow)
	created := mustTS(roomCreated)

	// Users + password credentials.
	for _, u := range seedUsers {
		verifiedAt := any(nil)
		if u.Verified {
			verifiedAt = created
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO users (id, handle, display_name, email, email_verified_at, team, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
			u.ID, u.Handle, u.DisplayName, u.Email, verifiedAt, u.Team, created); err != nil {
			return fmt.Errorf("seed user %s: %w", u.ID, err)
		}
		if u.HasPassword {
			if _, err := tx.Exec(ctx, `
				INSERT INTO password_credentials (user_id, password_hash, updated_at)
				VALUES ($1, $2, $3)`, u.ID, passwordHash, created); err != nil {
				return fmt.Errorf("seed credential %s: %w", u.ID, err)
			}
		}
	}

	if err := insertSeedWorkspaces(ctx, tx); err != nil {
		return err
	}

	// Rooms, memberships, and seeded last_seq values.
	lastSeq := map[string]int64{}
	lastActivity := map[string]time.Time{}
	for _, r := range seedRooms {
		if _, err := tx.Exec(ctx, `
			INSERT INTO rooms (id, kind, name, topic, owner_id, direct_key, last_activity_at, created_at, workspace_id)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			r.ID, int16(r.Kind), r.Name, r.Topic, r.Owner, nullable(r.DirectKey), mustTS(r.LastActivity), created, workspaceOrDefault(r.WorkspaceID)); err != nil {
			return fmt.Errorf("seed room %s: %w", r.ID, err)
		}
		lastActivity[r.ID] = mustTS(r.LastActivity)
		for _, uid := range r.Members {
			role := int16(chatv1.MemberRole_MEMBER_ROLE_MEMBER)
			if uid == r.Owner {
				role = int16(chatv1.MemberRole_MEMBER_ROLE_OWNER)
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO room_members (room_id, user_id, role, joined_at) VALUES ($1, $2, $3, $4)`,
				r.ID, uid, role, created); err != nil {
				return fmt.Errorf("seed member %s/%s: %w", r.ID, uid, err)
			}
		}
	}
	// Room last_seq is computed after messages/forum/doc rows are inserted.

	// Attachments metadata.
	attByID := make(map[string]seedAttachment, len(seedAttachments))
	for _, a := range seedAttachments {
		attByID[a.ID] = a
		if _, err := tx.Exec(ctx, `
			INSERT INTO attachments (id, uploader_id, room_id, purpose, object_key, filename,
			                         content_type, size, status, created_at, completed_at)
			VALUES ($1, $2, $3, 1, $4, $5, $6, $7, 2, $8, $8)`,
			a.ID, a.Uploader, a.Room, a.ObjectKey, a.Filename, a.ContentType, a.Size, mustTS(a.At)); err != nil {
			return fmt.Errorf("seed attachment %s: %w", a.ID, err)
		}
	}

	// Messages: assign contiguous room_seq per room in slice order.
	for _, m := range seedMessages {
		lastSeq[m.Room]++
		seq := lastSeq[m.Room]
		kind := m.Kind
		if kind == chatv1.MessageKind_MESSAGE_KIND_UNSPECIFIED {
			kind = chatv1.MessageKind_MESSAGE_KIND_TEXT
		}
		attachmentsJSON, err := snapshotAttachments(m.Attachments, attByID)
		if err != nil {
			return fmt.Errorf("seed message %s attachments: %w", m.ID, err)
		}
		var replyTo *string
		if m.ReplyTo != "" {
			replyTo = &m.ReplyTo
		}
		createdAt := mustTS(m.At)
		if _, err := tx.Exec(ctx, `
			INSERT INTO messages (id, room_id, room_seq, sender_id, client_message_id, kind, text,
			                      attachments, reply_to_message_id, created_at, edited_at, deleted_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
			m.ID, m.Room, seq, m.Author, "seed-"+m.ID, int16(kind), m.Text,
			attachmentsJSON, replyTo, createdAt, optTime(m.EditedAt), optTime(m.DeletedAt)); err != nil {
			return fmt.Errorf("seed message %s: %w", m.ID, err)
		}
		if createdAt.After(lastActivity[m.Room]) {
			lastActivity[m.Room] = createdAt
		}
	}

	// Forum posts and comments (comments are ordered parent-before-child).
	for _, p := range seedForumPosts {
		if p.Seq > lastSeq[p.Room] {
			lastSeq[p.Room] = p.Seq
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO forum_posts (id, room_id, room_seq, author_id, client_post_id, title, body,
			                         tags, score, upvotes, downvotes, comment_count, pinned, created_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
			p.ID, p.Room, p.Seq, p.Author, p.ClientPostID, p.Title, p.Body, p.Tags,
			p.Score, p.Upvotes, p.Downvotes, p.CommentCount, p.Pinned, mustTS(p.At)); err != nil {
			return fmt.Errorf("seed forum post %s: %w", p.ID, err)
		}
	}
	for _, c := range seedForumComments {
		if c.Seq > lastSeq[c.Room] {
			lastSeq[c.Room] = c.Seq
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO forum_comments (id, room_id, post_id, room_seq, author_id, client_comment_id,
			                            parent_comment_id, depth, body, score, upvotes, downvotes,
			                            reply_count, created_at, deleted_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
			c.ID, c.Room, c.Post, c.Seq, c.Author, c.ClientCommentID, nullable(c.Parent), c.Depth,
			c.Body, c.Score, c.Upvotes, c.Downvotes, c.ReplyCount, mustTS(c.At), optTime(c.DeletedAt)); err != nil {
			return fmt.Errorf("seed forum comment %s: %w", c.ID, err)
		}
	}

	// A few representative seed votes by alex (denormalized counters already include all voters).
	for _, v := range []struct {
		targetType int16
		targetID   string
		value      int16
	}{
		{1, "post-responsive-replies", 1},
		{1, "post-composer-details", 1},
		{2, "comment-jonas-root", 1},
	} {
		if _, err := tx.Exec(ctx, `
			INSERT INTO forum_votes (target_type, target_id, user_id, value, updated_at)
			VALUES ($1, $2, 'alex', $3, $4)`, v.targetType, v.targetID, v.value, now); err != nil {
			return fmt.Errorf("seed vote %s: %w", v.targetID, err)
		}
	}

	// Document room page (revision 3 matches the fixture).
	lastSeq["design-notes"] = 1
	docAt := mustTS(seedDate + "T09:18:00Z")
	if _, err := tx.Exec(ctx, `
		INSERT INTO documents (room_id, title, body_markdown, revision, updated_by, updated_at, created_at)
		VALUES ('design-notes', $1, $2, 3, 'maya', $3, $4)`,
		seedDocumentTitle, seedDocumentBody, docAt, mustTS(seedDate+"T09:00:00Z")); err != nil {
		return fmt.Errorf("seed document: %w", err)
	}
	lastActivity["design-notes"] = docAt
	lastActivity["design-review"] = mustTS(seedDate + "T09:30:00Z")

	// Write computed last_seq and activity.
	for _, r := range seedRooms {
		if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`,
			r.ID, lastSeq[r.ID], lastActivity[r.ID]); err != nil {
			return fmt.Errorf("update room %s counters: %w", r.ID, err)
		}
	}

	// Read states for alex mirror the unread counts in the frontend fixtures.
	readAt := now
	readStates := map[string]int64{
		"announcements": 0,
		"design":        15,
		"general":       2,
		"engineering":   2,
		"dm-maya":       1,
		"design-review": 10,
		"design-notes":  1,
	}
	for roomID, seq := range readStates {
		if seq > lastSeq[roomID] {
			seq = lastSeq[roomID]
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO read_states (room_id, user_id, last_read_seq, updated_at)
			VALUES ($1, 'alex', $2, $3)`, roomID, seq, readAt); err != nil {
			return fmt.Errorf("seed read state %s: %w", roomID, err)
		}
	}

	// Default appearance preferences for alex (version 1).
	appearance := defaultAppearance()
	appearanceJSON, err := protojson.Marshal(appearance)
	if err != nil {
		return fmt.Errorf("encode appearance: %w", err)
	}
	reqHash, err := appearanceRequestHash(appearance)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO user_preferences (user_id, schema_version, appearance, version, last_request_id, last_request_hash, updated_at)
		VALUES ('alex', 1, $1, 1, 'seed-prefs', $2, $3)`, appearanceJSON, reqHash, now); err != nil {
		return fmt.Errorf("seed user preferences: %w", err)
	}
	return nil
}

func defaultAppearance() *chatv1.AppearancePreferences {
	return &chatv1.AppearancePreferences{
		Palette:          "discord",
		ThemeMode:        "dark",
		Radius:           "soft",
		TextDensity:      100,
		MessageLayout:    "bubbles",
		BubbleStyleMine:  "solid",
		BubbleStyleOther: "solid",
		FontSizeMessage:  13.5,
		FontSizeUi:       13.5,
		Language:         "en",
		SendMode:         "enter",
		ShowTimestamps:   true,
	}
}

func appearanceRequestHash(a *chatv1.AppearancePreferences) ([]byte, error) {
	raw, err := protojson.MarshalOptions{}.Marshal(a)
	if err != nil {
		return nil, err
	}
	h := sha256.New()
	h.Write([]byte("seed:"))
	h.Write(raw)
	return h.Sum(nil), nil
}

func snapshotAttachments(ids []string, attByID map[string]seedAttachment) ([]byte, error) {
	if len(ids) == 0 {
		return []byte("[]"), nil
	}
	raws := make([]json.RawMessage, 0, len(ids))
	for _, id := range ids {
		a, ok := attByID[id]
		if !ok {
			return nil, fmt.Errorf("unknown attachment id %q", id)
		}
		raw, err := protojson.Marshal(&chatv1.Attachment{
			Id:          a.ID,
			Filename:    a.Filename,
			ContentType: a.ContentType,
			Size:        uint64(a.Size),
			Status:      chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY,
			CreatedAt:   timestamppb.New(mustTS(a.At)),
		})
		if err != nil {
			return nil, err
		}
		raws = append(raws, raw)
	}
	return json.Marshal(raws)
}

func mustTS(raw string) time.Time {
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		panic(fmt.Sprintf("seed: bad timestamp %q: %v", raw, err))
	}
	return t
}

func optTime(raw string) *time.Time {
	if raw == "" {
		return nil
	}
	t := mustTS(raw)
	return &t
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
