package chat

// messages_rows.go owns message row scanning, proto hydration, reaction
// attachment, viewer-neutral copies, and batch loading for search and RPCs.

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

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
//
// WHY: search pages previously hydrated 25 hits with 25 message queries + 25
// reaction queries (50 sequential round-trips); two set queries keep p95 low
// and avoid saturating the DB pool. Callers still enforce room visibility for
// the selected IDs.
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
