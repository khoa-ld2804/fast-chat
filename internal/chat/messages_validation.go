package chat

// messages_validation.go owns pure validation and ID helpers for message
// RPC payloads plus task-reference authorization checks against the store.

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/rivo/uniseg"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func validReactionEmoji(emoji string) bool {
	if emoji == "" || len(emoji) > 64 || !utf8.ValidString(emoji) {
		return false
	}
	for _, r := range emoji {
		if r < 0x20 || r == 0x7f || unicode.IsSpace(r) {
			return false
		}
	}
	g := uniseg.NewGraphemes(emoji)
	if !g.Next() {
		return false
	}
	if g.Next() {
		return false
	}
	return true
}

func validMessageText(text string) (reason string) {
	if len(text) > maxMessageTextBytes {
		return "text_too_long"
	}
	if !utf8.ValidString(text) {
		return "text_invalid"
	}
	for _, r := range text {
		if r == '\n' || r == '\t' {
			continue
		}
		if r < 0x20 || r == 0x7f {
			return "text_invalid"
		}
	}
	return ""
}

func validClientID(id string) (string, bool) {
	id = strings.ToLower(strings.TrimSpace(id))
	if len(id) != 36 {
		return "", false
	}
	u, err := uuid.Parse(id)
	if err != nil || (u.Version() != 4 && u.Version() != 7) {
		return "", false
	}
	return u.String(), true
}

func textEmpty(text string) bool { return strings.TrimSpace(text) == "" }

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}

func validateMessageTaskRefs(ctx context.Context, tx pgx.Tx, userID string, raw []string) ([]string, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	if len(raw) > 5 {
		err := connect.NewError(connect.CodeInvalidArgument, errors.New("at most 5 task refs are allowed"))
		if d, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{Reason: "invalid_task_refs", Limit: 5}); derr == nil {
			err.AddDetail(d)
		}
		return nil, err
	}
	seen := map[string]struct{}{}
	out := make([]string, 0, len(raw))
	for _, id := range raw {
		if id == "" {
			err := connect.NewError(connect.CodeInvalidArgument, errors.New("task_refs contains an empty id"))
			if d, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{Reason: "invalid_task_refs", Limit: 5}); derr == nil {
				err.AddDetail(d)
			}
			return nil, err
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	for _, id := range out {
		var (
			taskDeleted *time.Time
			projDeleted *time.Time
			visibility  int16
			wsRole      *string
			pmRole      *int16
		)
		err := tx.QueryRow(ctx, `
			SELECT t.deleted_at, p.deleted_at, p.visibility, wm.role, pm.role
			FROM project_tasks t
			JOIN projects p ON p.id = t.project_id
			LEFT JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2
			LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
			WHERE t.id = $1`, id, userID).Scan(&taskDeleted, &projDeleted, &visibility, &wsRole, &pmRole)
		if store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeNotFound, "task_not_found", "task not found")
		}
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if taskDeleted != nil {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "task_deleted", "task is deleted")
		}
		if projDeleted != nil || wsRole == nil {
			return nil, httpx.Error(connect.CodeNotFound, "task_not_found", "task not found")
		}
		admin := *wsRole == "owner" || *wsRole == "admin"
		if visibility == 2 && pmRole == nil && !admin {
			return nil, httpx.Error(connect.CodeNotFound, "task_not_found", "task not found")
		}
	}
	return out, nil
}

func sameStringSet(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	m := make(map[string]int, len(a))
	for _, s := range a {
		m[s]++
	}
	for _, s := range b {
		if m[s] == 0 {
			return false
		}
		m[s]--
	}
	return true
}
