// Package attachments implements AttachmentService with RustFS/S3-compatible
// presigned uploads (15 min) and downloads.
package attachments

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/cors"
	"github.com/minio/minio-go/v7/pkg/credentials"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/chat"
	"example.com/chat/internal/config"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	maxUploadBytes = 25 * 1024 * 1024
	downloadTTL    = 15 * time.Minute
	pendingTTL     = 24 * time.Hour
)

var allowedContentTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/gif": true, "image/webp": true, "image/avif": true,
	"audio/ogg": true, "audio/mpeg": true, "audio/mp4": true, "audio/webm": true,
	"application/pdf": true, "text/plain": true, "application/octet-stream": true,
}

// Service implements AttachmentService.
type Service struct {
	chatv1connect.UnimplementedAttachmentServiceHandler
	st          *store.Store
	client      *minio.Client // internal endpoint: bucket/stat operations
	public      *minio.Client // browser-reachable endpoint: presigned URLs
	bucket      string
	ttl         time.Duration
	corsOrigins []string
}

// NewService builds the AttachmentService handler for the configured S3 store.
func NewService(cfg config.Config, st *store.Store) (*Service, error) {
	newClient := func(endpoint string) (*minio.Client, error) {
		return minio.New(endpoint, &minio.Options{
			Creds:  credentials.NewStaticV4(cfg.S3AccessKey, cfg.S3SecretKey, ""),
			Secure: strings.HasPrefix(endpoint, "https://"),
			Region: cfg.S3Region,
		})
	}
	client, err := newClient(cfg.S3Endpoint)
	if err != nil {
		return nil, err
	}
	public, err := newClient(cfg.S3PublicEndpoint)
	if err != nil {
		return nil, err
	}
	return &Service{
		st:          st,
		client:      client,
		public:      public,
		bucket:      cfg.S3Bucket,
		ttl:         cfg.S3PresignTTL,
		corsOrigins: append([]string(nil), cfg.CORSOrigins...),
	}, nil
}

// EnsureBucket creates the attachments bucket if missing and applies the
// browser-origin CORS policy for presigned uploads/downloads (idempotent).
func (s *Service) EnsureBucket(ctx context.Context) error {
	exists, err := s.client.BucketExists(ctx, s.bucket)
	if err != nil {
		return err
	}
	if !exists {
		if err := s.client.MakeBucket(ctx, s.bucket, minio.MakeBucketOptions{}); err != nil {
			return err
		}
	}
	if len(s.corsOrigins) == 0 {
		return nil
	}
	return s.client.SetBucketCors(ctx, s.bucket, bucketCORSConfig(s.corsOrigins))
}

func bucketCORSConfig(origins []string) *cors.Config {
	return cors.NewConfig([]cors.Rule{{
		AllowedOrigin: append([]string(nil), origins...),
		AllowedMethod: []string{"PUT", "GET", "HEAD"},
		AllowedHeader: []string{"*"},
		ExposeHeader:  []string{"ETag"},
		MaxAgeSeconds: 600,
	}})
}

func validFilename(raw string) bool {
	if raw == "" || len(raw) > 255 || raw == "." || raw == ".." || !utf8.ValidString(raw) {
		return false
	}
	if strings.ContainsAny(raw, "/\\") {
		return false
	}
	for _, r := range raw {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	return true
}

func (s *Service) downloadURL(ctx context.Context, key string) string {
	u, err := s.public.PresignedGetObject(ctx, s.bucket, key, downloadTTL, nil)
	if err != nil {
		return ""
	}
	return u.String()
}

// PresignGet returns a short-lived presigned download URL for objectKey. It is
// used by ProjectService to surface task attachment metadata with URLs.
func (s *Service) PresignGet(ctx context.Context, objectKey string) string {
	return s.downloadURL(ctx, objectKey)
}

func (s *Service) attachmentProto(ctx context.Context, id, filename, contentType string, size uint64, status chatv1.AttachmentStatus, key string, createdAt time.Time) *chatv1.Attachment {
	out := &chatv1.Attachment{
		Id:          id,
		Filename:    filename,
		ContentType: contentType,
		Size:        size,
		Status:      status,
		CreatedAt:   timestamppb.New(createdAt),
	}
	if status == chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY {
		out.DownloadUrl = s.downloadURL(ctx, key)
	}
	return out
}

func (s *Service) CreateUpload(ctx context.Context, req *connect.Request[chatv1.CreateUploadRequest]) (*connect.Response[chatv1.CreateUploadResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if !validFilename(req.Msg.Filename) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_filename", "invalid filename")
	}
	if !allowedContentTypes[req.Msg.ContentType] {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_content_type", "unsupported content type")
	}
	if req.Msg.Size == 0 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_empty", "attachment is empty")
	}
	if req.Msg.Size > maxUploadBytes {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_too_large", "attachment exceeds 25 MiB")
	}
	purpose := int16(chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_MESSAGE)
	switch req.Msg.Purpose {
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_UNSPECIFIED:
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_MESSAGE:
		purpose = 1
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_EMOJI:
		purpose = 2
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_STICKER:
		purpose = 3
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_PACK_ICON:
		purpose = 4
	case chatv1.AttachmentPurpose_ATTACHMENT_PURPOSE_TASK_ATTACHMENT:
		purpose = 5
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_attachment_purpose", "invalid attachment purpose")
	}
	var roomParam *string
	if purpose == 5 {
		if req.Msg.RoomId != "" {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_attachment_binding", "task attachments must not set room_id")
		}
	} else if req.Msg.RoomId != "" {
		if _, err := chat.RequireRoomMember(ctx, s.st.DB(), req.Msg.RoomId, p.UserID); errors.Is(err, chat.ErrRoomHidden) {
			return nil, httpx.Error(connect.CodeNotFound, "room_not_found", "room not found")
		} else if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		roomParam = &req.Msg.RoomId
	}

	now := time.Now().UTC()
	id := newUUIDv7()
	key := "attachments/" + id
	expiresAt := now.Add(s.ttl)
	if _, err := s.st.DB().Exec(ctx, `
		INSERT INTO attachments (id, uploader_id, room_id, purpose, object_key, filename,
		                         content_type, size, status, created_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9)`,
		id, p.UserID, roomParam, purpose, key, req.Msg.Filename, req.Msg.ContentType, req.Msg.Size, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	uploadURL, err := s.public.PresignedPutObject(ctx, s.bucket, key, s.ttl)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "failed to sign upload URL")
	}
	return connect.NewResponse(&chatv1.CreateUploadResponse{
		AttachmentId: id,
		UploadUrl:    uploadURL.String(),
		Method:       "PUT",
		Headers:      map[string]string{"Content-Type": req.Msg.ContentType},
		ExpiresAt:    timestamppb.New(expiresAt),
	}), nil
}

func (s *Service) CompleteUpload(ctx context.Context, req *connect.Request[chatv1.CompleteUploadRequest]) (*connect.Response[chatv1.Attachment], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.AttachmentId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "attachment_id is required")
	}
	var (
		uploaderID, key, filename, contentType string
		size                                   int64
		status                                 int16
		createdAt                              time.Time
	)
	err := s.st.DB().QueryRow(ctx, `
		SELECT uploader_id, object_key, filename, content_type, size, status, created_at
		FROM attachments WHERE id = $1`, req.Msg.AttachmentId).Scan(
		&uploaderID, &key, &filename, &contentType, &size, &status, &createdAt)
	if store.IsNoRows(err) || (err == nil && (uploaderID != p.UserID || status == 3)) {
		return nil, httpx.Error(connect.CodeNotFound, "attachment_not_found", "attachment not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if status == 2 {
		return connect.NewResponse(s.attachmentProto(ctx, req.Msg.AttachmentId, filename, contentType, uint64(size),
			chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY, key, createdAt)), nil
	}
	now := time.Now().UTC()
	if now.Sub(createdAt) > pendingTTL {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "attachment_expired", "upload expired")
	}
	info, err := s.client.StatObject(ctx, s.bucket, key, minio.StatObjectOptions{})
	if err != nil {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_mismatch", "uploaded object not found")
	}
	if info.Size != size {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_mismatch", "uploaded size mismatch")
	}
	if info.ContentType != "" && info.ContentType != contentType {
		return nil, httpx.Error(connect.CodeInvalidArgument, "attachment_mismatch", "uploaded content type mismatch")
	}
	if _, err := s.st.DB().Exec(ctx, `
		UPDATE attachments SET status = 2, completed_at = $2
		WHERE id = $1 AND status = 1`, req.Msg.AttachmentId, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(s.attachmentProto(ctx, req.Msg.AttachmentId, filename, contentType, uint64(size),
		chatv1.AttachmentStatus_ATTACHMENT_STATUS_READY, key, createdAt)), nil
}

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}
