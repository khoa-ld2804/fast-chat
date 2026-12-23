package chat

// messages_attachments.go owns attachment ownership/readiness validation and
// JSON encoding for message attachment payloads.

import (
	"context"
	"encoding/json"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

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
