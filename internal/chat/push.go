package chat

import (
	"context"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/auth"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

// PushService stores device push tokens per authenticated user.
type PushService struct {
	chatv1connect.UnimplementedPushServiceHandler
	st *store.Store
}

// NewPushService builds the PushService handler.
func NewPushService(st *store.Store) *PushService { return &PushService{st: st} }

func (s *PushService) RegisterPushToken(ctx context.Context, req *connect.Request[chatv1.RegisterPushTokenRequest]) (*connect.Response[chatv1.RegisterPushTokenResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	switch req.Msg.Platform {
	case chatv1.PushPlatform_PUSH_PLATFORM_IOS, chatv1.PushPlatform_PUSH_PLATFORM_ANDROID, chatv1.PushPlatform_PUSH_PLATFORM_WEB:
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported push platform")
	}
	token := strings.TrimSpace(req.Msg.Token)
	if token == "" || len(token) > 4096 || !utf8.ValidString(token) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_push_token", "invalid push token")
	}
	deviceID := strings.TrimSpace(req.Msg.DeviceId)
	if utf8.RuneCountInString(deviceID) > 64 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_device_id", "invalid device_id")
	}
	now := time.Now().UTC()
	tag, err := s.st.DB().Exec(ctx, `
		INSERT INTO push_tokens (token, user_id, platform, device_id, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)
		ON CONFLICT (token) DO UPDATE
		SET platform = EXCLUDED.platform, device_id = EXCLUDED.device_id, updated_at = EXCLUDED.updated_at
		WHERE push_tokens.user_id = EXCLUDED.user_id`,
		token, p.UserID, int16(req.Msg.Platform), deviceID, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Error(connect.CodeAlreadyExists, "push_token_conflict", "push token belongs to another account")
	}
	return connect.NewResponse(&chatv1.RegisterPushTokenResponse{}), nil
}

func (s *PushService) UnregisterPushToken(ctx context.Context, req *connect.Request[chatv1.UnregisterPushTokenRequest]) (*connect.Response[chatv1.UnregisterPushTokenResponse], error) {
	p, ok := auth.PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	token := strings.TrimSpace(req.Msg.Token)
	if token == "" || len(token) > 4096 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_push_token", "invalid push token")
	}
	if _, err := s.st.DB().Exec(ctx, `DELETE FROM push_tokens WHERE token = $1 AND user_id = $2`, token, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.UnregisterPushTokenResponse{}), nil
}
