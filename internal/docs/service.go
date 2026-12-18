// Package docs implements DocumentService for DOCUMENT rooms.
package docs

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/realtime"
	"example.com/chat/internal/store"
)

const (
	maxTitleRunes = 160
	maxBodyBytes  = 100_000
)

// Service implements DocumentService.
type Service struct {
	chatv1connect.UnimplementedDocumentServiceHandler
	st  *store.Store
	pub realtime.Publisher
}

// NewService builds the DocumentService handler.
func NewService(st *store.Store, pub realtime.Publisher) *Service {
	if pub == nil {
		pub = realtime.NopPublisher{}
	}
	return &Service{st: st, pub: pub}
}

func (s *Service) document(ctx context.Context, q interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, roomID string) (*chatv1.Document, error) {
	var (
		d                    chatv1.Document
		updatedBy            *string
		updatedAt, createdAt time.Time
	)
	err := q.QueryRow(ctx, `
		SELECT room_id, title, body_markdown, revision, updated_by, updated_at, created_at
		FROM documents WHERE room_id = $1`, roomID).Scan(
		&d.RoomId, &d.Title, &d.BodyMarkdown, &d.Revision, &updatedBy, &updatedAt, &createdAt)
	if err != nil {
		return nil, err
	}
	if updatedBy != nil {
		d.UpdatedBy = *updatedBy
	}
	d.UpdatedAt = timestamppb.New(updatedAt)
	d.CreatedAt = timestamppb.New(createdAt)
	return &d, nil
}

func requireDocumentRoom(ctx context.Context, st *store.Store, roomID, userID string) error {
	access, err := chat.RequireRoomMember(ctx, st.DB(), roomID, userID)
	if errors.Is(err, chat.ErrRoomHidden) {
		return httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
	}
	if err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if access.Kind != chatv1.RoomKind_ROOM_KIND_DOCUMENT {
		return httpx.Error(connect.CodeFailedPrecondition, "room_kind_mismatch", "document RPCs require a DOCUMENT room")
	}
	return nil
}

func validDocumentTitle(raw string) (string, bool) {
	title := strings.TrimSpace(raw)
	if utf8.RuneCountInString(title) > maxTitleRunes {
		return "", false
	}
	for _, r := range title {
		if r < 0x20 || r == 0x7f {
			return "", false
		}
	}
	return title, true
}

func validDocumentBody(body string) bool {
	if len(body) > maxBodyBytes || !utf8.ValidString(body) {
		return false
	}
	for _, r := range body {
		if r == '\n' || r == '\t' {
			continue
		}
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
}

func versionConflict(revision int64) error {
	err := connect.NewError(connect.CodeFailedPrecondition, errors.New("document revision conflict"))
	if detail, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{
		Reason:          "conflict",
		CurrentRevision: revision,
	}); derr == nil {
		err.AddDetail(detail)
	}
	return err
}

func (s *Service) GetDocument(ctx context.Context, req *connect.Request[chatv1.GetDocumentRequest]) (*connect.Response[chatv1.GetDocumentResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.RoomId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "room_id is required")
	}
	if err := requireDocumentRoom(ctx, s.st, req.Msg.RoomId, p.UserID); err != nil {
		return nil, err
	}
	doc, err := s.document(ctx, s.st.DB(), req.Msg.RoomId)
	if store.IsNoRows(err) {
		now := time.Now().UTC()
		if _, ierr := s.st.DB().Exec(ctx, `
			INSERT INTO documents (room_id, title, body_markdown, revision, updated_by, updated_at, created_at)
			VALUES ($1, '', '', 1, $2, $3, $3)
			ON CONFLICT (room_id) DO NOTHING`, req.Msg.RoomId, p.UserID, now); ierr != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		doc, err = s.document(ctx, s.st.DB(), req.Msg.RoomId)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.GetDocumentResponse{Document: doc}), nil
}

func (s *Service) UpdateDocument(ctx context.Context, req *connect.Request[chatv1.UpdateDocumentRequest]) (*connect.Response[chatv1.UpdateDocumentResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.RoomId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "room_id is required")
	}
	if req.Msg.BaseRevision < 0 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_revision", "base_revision must be >= 0")
	}
	title, ok := validDocumentTitle(req.Msg.Title)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_document_title", "invalid document title")
	}
	if !validDocumentBody(req.Msg.BodyMarkdown) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "document_body_too_long", "invalid document body")
	}
	if err := requireDocumentRoom(ctx, s.st, req.Msg.RoomId, p.UserID); err != nil {
		return nil, err
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var (
		currentRev int64
		updatedBy  *string
		updatedAt  time.Time
		createdAt  time.Time
	)
	err = tx.QueryRow(ctx, `
		SELECT revision, updated_by, updated_at, created_at
		FROM documents WHERE room_id = $1 FOR UPDATE`, req.Msg.RoomId).Scan(
		&currentRev, &updatedBy, &updatedAt, &createdAt)
	if store.IsNoRows(err) {
		// No page yet: revision 1 is the implicit initial document.
		currentRev = 1
	} else if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if req.Msg.BaseRevision != currentRev {
		return nil, versionConflict(currentRev)
	}
	now := time.Now().UTC()
	newRev := currentRev + 1
	if _, err := tx.Exec(ctx, `
		INSERT INTO documents (room_id, title, body_markdown, revision, updated_by, updated_at, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $6)
		ON CONFLICT (room_id) DO UPDATE
		SET title = EXCLUDED.title, body_markdown = EXCLUDED.body_markdown,
		    revision = EXCLUDED.revision, updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at`,
		req.Msg.RoomId, title, req.Msg.BodyMarkdown, newRev, p.UserID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var lastSeq int64
	if err := tx.QueryRow(ctx, `SELECT last_seq FROM rooms WHERE id = $1 FOR UPDATE`, req.Msg.RoomId).Scan(&lastSeq); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	seq := lastSeq + 1
	if _, err := tx.Exec(ctx, `UPDATE rooms SET last_seq = $2, last_activity_at = $3 WHERE id = $1`, req.Msg.RoomId, seq, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}

	doc := &chatv1.Document{
		RoomId:       req.Msg.RoomId,
		Title:        title,
		BodyMarkdown: req.Msg.BodyMarkdown,
		Revision:     newRev,
		UpdatedBy:    p.UserID,
		UpdatedAt:    timestamppb.New(now),
		CreatedAt:    timestamppb.New(createdAt),
	}
	if createdAt.IsZero() {
		doc.CreatedAt = timestamppb.New(now)
	}
	if raw, err := proto.Marshal(&chatv1.RoomEvent{
		Version: 1, RoomId: req.Msg.RoomId, RoomSeq: seq,
		Type:          chatv1.EventType_EVENT_TYPE_DOCUMENT_UPDATED,
		CommittedAtMs: now.UnixMilli(),
		Payload:       &chatv1.RoomEvent_Document{Document: doc},
	}); err == nil {
		pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
		defer cancel()
		_ = s.pub.PublishProto(pctx, "room:"+req.Msg.RoomId, raw)
	}
	return connect.NewResponse(&chatv1.UpdateDocumentResponse{Document: doc}), nil
}
