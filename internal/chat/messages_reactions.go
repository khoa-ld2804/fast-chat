package chat

// messages_reactions.go owns the ToggleMessageReaction RPC flow and its
// per-message reaction counter update.

import (
	"context"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func (s *MessageService) ToggleMessageReaction(ctx context.Context, req *connect.Request[chatv1.ToggleMessageReactionRequest]) (*connect.Response[chatv1.Message], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !validReactionEmoji(req.Msg.Emoji) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_reaction_emoji", "invalid reaction emoji")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	row, err := scanMessageRow(tx.QueryRow(ctx, `SELECT `+messageColumns+` FROM messages WHERE id = $1 FOR UPDATE`, req.Msg.MessageId))
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "message_not_found", "message not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := requireMessageRoom(ctx, tx, row.RoomID, p.UserID, "message_not_found"); err != nil {
		return nil, err
	}
	if row.DeletedAt != nil {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "message_deleted", "message is deleted")
	}
	tag, err := tx.Exec(ctx, `DELETE FROM message_reactions WHERE message_id = $1 AND user_id = $2 AND emoji = $3`,
		row.ID, p.UserID, req.Msg.Emoji)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := time.Now().UTC()
	if tag.RowsAffected() == 0 {
		if _, err := tx.Exec(ctx, `
			INSERT INTO message_reactions (message_id, user_id, emoji, created_at)
			VALUES ($1, $2, $3, $4)`, row.ID, p.UserID, req.Msg.Emoji, now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, row.RoomID).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	newSeq := lastSeq + 1
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, row.RoomID, newSeq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	updated, err := s.loadMessage(ctx, row.ID, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.publishRoomEvent(ctx, row.RoomID, &chatv1.RoomEvent{
		Version:       1,
		RoomId:        row.RoomID,
		RoomSeq:       newSeq,
		Type:          chatv1.EventType_EVENT_TYPE_MESSAGE_UPDATED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_Message{Message: viewerNeutralMessage(updated)},
	})
	return connect.NewResponse(updated), nil
}
