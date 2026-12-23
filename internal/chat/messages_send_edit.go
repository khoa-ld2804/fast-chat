package chat

// messages_send_edit.go owns the SendMessage and EditMessage RPC flows,
// including idempotent replay, reply validation, and attachment persistence.

import (
	"context"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func (s *MessageService) SendMessage(ctx context.Context, req *connect.Request[chatv1.SendMessageRequest]) (*connect.Response[chatv1.Message], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	msg := req.Msg
	if msg.RoomId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "room_id is required")
	}
	clientID, valid := validClientID(msg.ClientMessageId)
	if !valid {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "client_message_id must be a UUIDv4/v7")
	}
	kind := msg.Kind
	if kind != chatv1.MessageKind_MESSAGE_KIND_TEXT &&
		kind != chatv1.MessageKind_MESSAGE_KIND_IMAGE &&
		kind != chatv1.MessageKind_MESSAGE_KIND_FILE &&
		kind != chatv1.MessageKind_MESSAGE_KIND_AUDIO {
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported message kind")
	}
	if reason := validMessageText(msg.Text); reason != "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, reason, "invalid message text")
	}
	switch kind {
	case chatv1.MessageKind_MESSAGE_KIND_TEXT:
		if textEmpty(msg.Text) {
			return nil, httpx.Error(connect.CodeInvalidArgument, "text_empty", "text message requires text")
		}
		if len(msg.AttachmentIds) > 0 {
			return nil, httpx.Error(connect.CodeInvalidArgument, "attachments_invalid", "text messages cannot have attachments")
		}
	default:
		if len(msg.AttachmentIds) < 1 || len(msg.AttachmentIds) > maxAttachments {
			return nil, httpx.Error(connect.CodeInvalidArgument, "attachments_invalid", "media messages require 1..10 attachments")
		}
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	if _, err := requireMessageRoom(ctx, tx, msg.RoomId, p.UserID, "room_not_found"); err != nil {
		return nil, err
	}

	// Serialize all writes in the room before the idempotency lookup so a
	// concurrent duplicate with the same client_message_id observes the first
	// insert instead of racing into the unique constraint.
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, msg.RoomId).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	taskRefs, terr := validateMessageTaskRefs(ctx, tx, p.UserID, msg.TaskRefs)
	if terr != nil {
		return nil, terr
	}

	// Idempotent replay: same sender+room+client_message_id returns the stored row.
	existing, err := scanMessageRow(tx.QueryRow(ctx, `
		SELECT `+messageColumns+` FROM messages
		WHERE room_id = $1 AND sender_id = $2 AND client_message_id = $3`, msg.RoomId, p.UserID, clientID))
	if err == nil {
		if existing.Kind != int16(kind) || existing.Text != msg.Text || existing.ReplyTo != msg.ReplyToMessageId || !sameStringSet(existing.TaskRefIDs, taskRefs) {
			return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reused", "client_message_id reused with a different payload")
		}
		pm, perr := s.messageFromRow(ctx, tx, existing, p.UserID)
		if perr != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to decode stored message")
		}
		return connect.NewResponse(pm), nil
	}
	if !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	if msg.ReplyToMessageId != "" {
		var deletedAt *time.Time
		var replyRoom string
		err := tx.QueryRow(ctx, `SELECT room_id, deleted_at FROM messages WHERE id = $1`, msg.ReplyToMessageId).Scan(&replyRoom, &deletedAt)
		if store.IsNoRows(err) || replyRoom != msg.RoomId {
			return nil, httpx.Error(connect.CodeNotFound, "message_not_found", "reply target not found")
		}
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if deletedAt != nil {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "message_deleted", "reply target is deleted")
		}
	}

	attachments, err := s.validateAndLoadAttachments(ctx, tx, p.UserID, msg.RoomId, msg.AttachmentIds)
	if err != nil {
		return nil, err
	}
	attachJSON := []byte("[]")
	if len(attachments) > 0 {
		var merr error
		if attachJSON, merr = marshalAttachments(attachments); merr != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode attachments")
		}
	}

	newSeq := lastSeq + 1
	now := time.Now().UTC()
	id := newUUIDv7()
	var replyParam *string
	if msg.ReplyToMessageId != "" {
		replyParam = &msg.ReplyToMessageId
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO messages (id, room_id, room_seq, sender_id, client_message_id, kind, text,
		                      attachments, reply_to_message_id, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		id, msg.RoomId, newSeq, p.UserID, clientID, int16(kind), msg.Text, attachJSON, replyParam, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	for _, tid := range taskRefs {
		if _, err := tx.Exec(ctx, `
			INSERT INTO message_task_refs (message_id, task_id) VALUES ($1, $2)`, id, tid); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, msg.RoomId, newSeq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	stored, err := s.loadMessage(ctx, id, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.publishRoomEvent(ctx, msg.RoomId, &chatv1.RoomEvent{
		Version:       1,
		RoomId:        msg.RoomId,
		RoomSeq:       newSeq,
		Type:          chatv1.EventType_EVENT_TYPE_MESSAGE_CREATED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_Message{Message: viewerNeutralMessage(stored)},
	})
	return connect.NewResponse(stored), nil
}

func (s *MessageService) EditMessage(ctx context.Context, req *connect.Request[chatv1.EditMessageRequest]) (*connect.Response[chatv1.Message], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if reason := validMessageText(req.Msg.Text); reason != "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, reason, "invalid message text")
	}
	if textEmpty(req.Msg.Text) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "text_empty", "edited message text cannot be empty")
	}
	if n := len(req.Msg.ClientRequestId); n > 64 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "client_request_id too long")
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
	if row.SenderID != p.UserID {
		return nil, httpx.Error(connect.CodePermissionDenied, "not_message_sender", "only the sender can edit")
	}
	if row.DeletedAt != nil {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "message_deleted", "message is deleted")
	}
	now := time.Now().UTC()
	if _, err := tx.Exec(ctx, `UPDATE messages SET text = $2, edited_at = $3 WHERE id = $1`, row.ID, req.Msg.Text, now); err != nil {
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
