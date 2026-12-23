package chat

// messages_pin_delete.go owns the PinMessage and DeleteMessage RPC flows,
// including room-role permissions, soft-delete idempotency, and room event
// publication.

import (
	"context"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func (s *MessageService) PinMessage(ctx context.Context, req *connect.Request[chatv1.PinMessageRequest]) (*connect.Response[chatv1.Message], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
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
	access, err := requireMessageRoom(ctx, tx, row.RoomID, p.UserID, "message_not_found")
	if err != nil {
		return nil, err
	}
	if row.SenderID != p.UserID && access.Role != chatv1.MemberRole_MEMBER_ROLE_ADMIN && access.Role != chatv1.MemberRole_MEMBER_ROLE_OWNER {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "not allowed to pin message")
	}
	if row.DeletedAt != nil {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "message_deleted", "message is deleted")
	}
	if row.Pinned == req.Msg.Pinned {
		pm, perr := s.messageFromRow(ctx, tx, row, p.UserID)
		if perr != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to decode stored message")
		}
		return connect.NewResponse(pm), nil
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE messages SET pinned = $2 WHERE id = $1`, row.ID, req.Msg.Pinned); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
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

func (s *MessageService) DeleteMessage(ctx context.Context, req *connect.Request[chatv1.DeleteMessageRequest]) (*connect.Response[chatv1.DeleteMessageResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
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
	access, err := requireMessageRoom(ctx, tx, row.RoomID, p.UserID, "message_not_found")
	if err != nil {
		return nil, err
	}
	if row.SenderID != p.UserID && access.Role != chatv1.MemberRole_MEMBER_ROLE_ADMIN && access.Role != chatv1.MemberRole_MEMBER_ROLE_OWNER {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_allowed", "not allowed to delete message")
	}
	if row.DeletedAt != nil {
		return connect.NewResponse(&chatv1.DeleteMessageResponse{}), nil
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE messages SET deleted_at = $2 WHERE id = $1`, row.ID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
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
	s.publishRoomEvent(ctx, row.RoomID, &chatv1.RoomEvent{
		Version:       1,
		RoomId:        row.RoomID,
		RoomSeq:       newSeq,
		Type:          chatv1.EventType_EVENT_TYPE_MESSAGE_DELETED,
		CommittedAtMs: now.UnixMilli(),
		Payload: &chatv1.RoomEvent_Deleted{Deleted: &chatv1.DeletedMessage{
			MessageId:   row.ID,
			DeletedBy:   p.UserID,
			DeletedAtMs: now.UnixMilli(),
		}},
	})
	return connect.NewResponse(&chatv1.DeleteMessageResponse{}), nil
}
