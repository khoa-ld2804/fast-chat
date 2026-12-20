package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/rivo/uniseg"
	"google.golang.org/protobuf/encoding/protojson"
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
	maxMessageTextBytes = 16 * 1024
	maxAttachments      = 10
)

// MessageService implements MessageService.
type MessageService struct {
	chatv1connect.UnimplementedMessageServiceHandler
	st  *store.Store
	pub realtime.Publisher
}

// NewMessageService builds the MessageService handler.
func NewMessageService(st *store.Store, pub realtime.Publisher) *MessageService {
	if pub == nil {
		pub = realtime.NopPublisher{}
	}
	return &MessageService{st: st, pub: pub}
}

type messageRow struct {
	ID              string
	RoomID          string
	RoomSeq         int64
	SenderID        string
	ClientMessageID string
	Kind            int16
	Text            string
	Attachments     []byte
	ReplyTo         string
	CreatedAt       time.Time
	EditedAt        *time.Time
	DeletedAt       *time.Time
	Pinned          bool
	TaskRefIDs      []string
}

const messageColumns = `id, room_id, room_seq, sender_id, client_message_id, kind, text,
	attachments, COALESCE(reply_to_message_id, ''), created_at, edited_at, deleted_at, pinned,
	COALESCE((SELECT array_agg(task_id ORDER BY task_id) FROM message_task_refs WHERE message_id = messages.id), '{}')`

func scanMessageRow(row pgx.Row) (messageRow, error) {
	var m messageRow
	err := row.Scan(&m.ID, &m.RoomID, &m.RoomSeq, &m.SenderID, &m.ClientMessageID,
		&m.Kind, &m.Text, &m.Attachments, &m.ReplyTo, &m.CreatedAt, &m.EditedAt, &m.DeletedAt, &m.Pinned, &m.TaskRefIDs)
	return m, err
}

func (m messageRow) proto() (*chatv1.Message, error) {
	out := &chatv1.Message{
		Id:               m.ID,
		RoomId:           m.RoomID,
		RoomSeq:          m.RoomSeq,
		SenderId:         m.SenderID,
		ClientMessageId:  m.ClientMessageID,
		Kind:             chatv1.MessageKind(m.Kind),
		Text:             m.Text,
		ReplyToMessageId: m.ReplyTo,
		CreatedAt:        timestamppb.New(m.CreatedAt),
		Pinned:           m.Pinned,
		TaskRefIds:       m.TaskRefIDs,
	}
	if m.EditedAt != nil {
		out.EditedAt = timestamppb.New(*m.EditedAt)
	}
	if m.DeletedAt != nil {
		out.DeletedAt = timestamppb.New(*m.DeletedAt)
	}
	if len(m.Attachments) > 0 && string(m.Attachments) != "[]" {
		var items []json.RawMessage
		if err := json.Unmarshal(m.Attachments, &items); err != nil {
			return nil, fmt.Errorf("decode attachments: %w", err)
		}
		for _, item := range items {
			att := &chatv1.Attachment{}
			if err := protojson.Unmarshal(item, att); err != nil {
				return nil, fmt.Errorf("decode attachment: %w", err)
			}
			out.Attachments = append(out.Attachments, att)
		}
	}
	return out, nil
}

type pgQuerier interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

func attachReactions(ctx context.Context, q pgQuerier, msgs []*chatv1.Message, viewerID string) error {
	if len(msgs) == 0 {
		return nil
	}
	ids := make([]string, 0, len(msgs))
	byID := make(map[string]*chatv1.Message, len(msgs))
	for _, m := range msgs {
		if m == nil {
			continue
		}
		ids = append(ids, m.Id)
		byID[m.Id] = m
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := q.Query(ctx, `
		SELECT message_id, emoji, count(*)::int, bool_or(user_id = $2)
		FROM message_reactions
		WHERE message_id = ANY($1)
		GROUP BY message_id, emoji
		ORDER BY message_id, min(created_at), emoji`, ids, viewerID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var (
			messageID string
			emoji     string
			count     int32
			mine      bool
		)
		if err := rows.Scan(&messageID, &emoji, &count, &mine); err != nil {
			return err
		}
		if m := byID[messageID]; m != nil {
			m.Reactions = append(m.Reactions, &chatv1.MessageReaction{
				Emoji: emoji,
				Count: uint32(count),
				Mine:  mine,
			})
		}
	}
	return rows.Err()
}

func (s *MessageService) messageFromRow(ctx context.Context, q pgQuerier, row messageRow, viewerID string) (*chatv1.Message, error) {
	pm, err := row.proto()
	if err != nil {
		return nil, err
	}
	if err := attachReactions(ctx, q, []*chatv1.Message{pm}, viewerID); err != nil {
		return nil, err
	}
	return pm, nil
}

func (s *MessageService) loadMessage(ctx context.Context, id, viewerID string) (*chatv1.Message, error) {
	row, err := scanMessageRow(s.st.DB().QueryRow(ctx, `SELECT `+messageColumns+` FROM messages WHERE id = $1`, id))
	if err != nil {
		return nil, err
	}
	return s.messageFromRow(ctx, s.st.DB(), row, viewerID)
}

// LoadMessage returns a single message hydrated for viewerID (used by the
// search service to attach reactions/attachments to search hits).
func (s *MessageService) LoadMessage(ctx context.Context, id, viewerID string) (*chatv1.Message, error) {
	return s.loadMessage(ctx, id, viewerID)
}

// LoadMessages hydrates a batch of messages with one message query plus one
// reaction query (search result pages), keyed by message id. Missing rows are
// omitted.
func (s *MessageService) LoadMessages(ctx context.Context, ids []string, viewerID string) (map[string]*chatv1.Message, error) {
	out := make(map[string]*chatv1.Message, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.st.DB().Query(ctx, `SELECT `+messageColumns+` FROM messages WHERE id = ANY($1)`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	msgs := make([]*chatv1.Message, 0, len(ids))
	for rows.Next() {
		row, err := scanMessageRow(rows)
		if err != nil {
			return nil, err
		}
		pm, err := row.proto()
		if err != nil {
			return nil, err
		}
		msgs = append(msgs, pm)
		out[pm.Id] = pm
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := attachReactions(ctx, s.st.DB(), msgs, viewerID); err != nil {
		return nil, err
	}
	return out, nil
}

func viewerNeutralMessage(msg *chatv1.Message) *chatv1.Message {
	if msg == nil {
		return nil
	}
	neutral := proto.Clone(msg).(*chatv1.Message)
	for _, r := range neutral.Reactions {
		r.Mine = false
	}
	return neutral
}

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

func (s *MessageService) publishRoomEvent(ctx context.Context, roomID string, ev *chatv1.RoomEvent) {
	raw, err := proto.Marshal(ev)
	if err != nil {
		return
	}
	pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_ = s.pub.PublishProto(pctx, "room:"+roomID, raw)
}

func textEmpty(text string) bool { return strings.TrimSpace(text) == "" }

func (s *MessageService) validateAndLoadAttachments(ctx context.Context, q interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, userID, roomID string, ids []string) ([]*chatv1.Attachment, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if len(ids) > maxAttachments {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachments_invalid", "too many attachments")
	}
	seen := make(map[string]struct{}, len(ids))
	for _, id := range ids {
		if _, dup := seen[id]; dup {
			return nil, httpx.Error(connect.CodeInvalidArgument, "attachments_invalid", "duplicate attachment")
		}
		seen[id] = struct{}{}
	}
	rows, err := q.Query(ctx, `
		SELECT id, filename, content_type, size, status, room_id, created_at
		FROM attachments WHERE id = ANY($1) AND uploader_id = $2`, ids, userID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	found := make(map[string]*chatv1.Attachment, len(ids))
	for rows.Next() {
		var (
			att       chatv1.Attachment
			status    int16
			room      *string
			createdAt time.Time
		)
		if err := rows.Scan(&att.Id, &att.Filename, &att.ContentType, &att.Size, &status, &room, &createdAt); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		att.Status = chatv1.AttachmentStatus(status)
		att.CreatedAt = timestamppb.New(createdAt)
		found[att.Id] = &att
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	out := make([]*chatv1.Attachment, 0, len(ids))
	for _, id := range ids {
		att, ok := found[id]
		if !ok {
			return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_not_ready", "attachment is not owned or missing")
		}
		if att.Status != chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY {
			return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_not_ready", "attachment is not ready")
		}
		out = append(out, att)
	}
	return out, nil
}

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

func marshalAttachments(attachments []*chatv1.Attachment) ([]byte, error) {
	raws := make([]json.RawMessage, 0, len(attachments))
	for _, att := range attachments {
		raw, err := protojson.Marshal(att)
		if err != nil {
			return nil, err
		}
		raws = append(raws, raw)
	}
	return json.Marshal(raws)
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

func (s *MessageService) GetHistory(ctx context.Context, req *connect.Request[chatv1.GetHistoryRequest]) (*connect.Response[chatv1.GetHistoryResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	limit := int(req.Msg.Limit)
	if limit == 0 {
		limit = 50
	}
	if limit < 0 || limit > 200 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_limit", "limit must be 1..200")
	}
	if req.Msg.AfterSeq < 0 || req.Msg.BeforeSeq < 0 || (req.Msg.AfterSeq > 0 && req.Msg.BeforeSeq > 0 && req.Msg.AfterSeq >= req.Msg.BeforeSeq) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_range", "invalid history range")
	}
	if _, err := requireMessageRoom(ctx, s.st.DB(), req.Msg.RoomId, p.UserID, "room_not_found"); err != nil {
		return nil, err
	}

	var (
		rows pgx.Rows
		err  error
	)
	if req.Msg.BeforeSeq > 0 {
		rows, err = s.st.DB().Query(ctx, `SELECT `+messageColumns+` FROM messages
			WHERE room_id = $1 AND room_seq < $2 AND ($3 = 0 OR room_seq > $3)
			ORDER BY room_seq DESC LIMIT $4`, req.Msg.RoomId, req.Msg.BeforeSeq, req.Msg.AfterSeq, limit+1)
	} else {
		rows, err = s.st.DB().Query(ctx, `SELECT `+messageColumns+` FROM messages
			WHERE room_id = $1 AND room_seq > $2
			ORDER BY room_seq ASC LIMIT $3`, req.Msg.RoomId, req.Msg.AfterSeq, limit+1)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()

	var collected []messageRow
	for rows.Next() {
		row, err := scanMessageRow(rows)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		collected = append(collected, row)
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	hasMore := len(collected) > limit
	if hasMore {
		collected = collected[:limit]
	}
	if req.Msg.BeforeSeq > 0 {
		for i, j := 0, len(collected)-1; i < j; i, j = i+1, j-1 {
			collected[i], collected[j] = collected[j], collected[i]
		}
	}
	resp := &chatv1.GetHistoryResponse{HasMore: hasMore}
	for _, row := range collected {
		pm, err := row.proto()
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to decode stored message")
		}
		resp.Messages = append(resp.Messages, pm)
	}
	if err := attachReactions(ctx, s.st.DB(), resp.Messages, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if n := len(resp.Messages); n > 0 {
		resp.FirstSeq = resp.Messages[0].RoomSeq
		resp.LastSeq = resp.Messages[n-1].RoomSeq
	}
	return connect.NewResponse(resp), nil
}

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
