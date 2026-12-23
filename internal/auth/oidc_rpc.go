// oidc_rpc.go owns OIDC Connect RPC handlers: auth code exchange, link
// initiation, identity unlinking, and identity listing.
package auth

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

func (s *Service) ExchangeAuthCode(ctx context.Context, req *connect.Request[chatv1.ExchangeAuthCodeRequest]) (*connect.Response[chatv1.AuthResult], error) {
	if !strings.HasPrefix(req.Msg.Code, "cta_") || len(req.Msg.Code) > 256 {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "invalid or expired auth code")
	}
	deviceID := strings.TrimSpace(req.Msg.DeviceId)
	if deviceID == "" {
		deviceID = "web"
	}
	if !deviceIDRe.MatchString(deviceID) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_device_id", "invalid device_id")
	}
	deviceName := strings.TrimSpace(req.Msg.DeviceName)
	if len([]rune(deviceName)) > 64 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_device_name", "invalid device_name")
	}
	c, err := s.takeCeremony(ctx, ceremonyKindAuthCd, req.Msg.Code)
	if errors.Is(err, errCeremonyNotFound) || errors.Is(err, errCeremonyExpired) {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "invalid or expired auth code")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var payload oidcAuthCodePayload
	if err := decodeCeremonyPayload(c, &payload); err != nil || payload.UserID == "" {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "invalid or expired auth code")
	}
	if enabled, err := s.totpEnabled(ctx, payload.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	} else if enabled {
		challenge, err := s.createMfaChallenge(ctx, payload.UserID, chatv1.AuthMethod_AUTH_METHOD_OIDC, deviceID, deviceName)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		return connect.NewResponse(&chatv1.AuthResult{Outcome: &chatv1.AuthResult_Mfa{Mfa: challenge}}), nil
	}
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	token, sessionID, expiresAt, err := s.createSession(ctx, tx, payload.UserID, deviceID, deviceName, chatv1.AuthMethod_AUTH_METHOD_OIDC, false, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'login_oidc', $4)`,
		newUUIDv7(), payload.UserID, sessionID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	result, err := s.grant(ctx, payload.UserID, token, sessionID, expiresAt, chatv1.AuthMethod_AUTH_METHOD_OIDC, false)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(result), nil
}

func (s *Service) BeginOidcLink(ctx context.Context, req *connect.Request[chatv1.BeginOidcLinkRequest]) (*connect.Response[chatv1.BeginOidcLinkResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	provider, ok := s.findOIDCProvider(strings.TrimSpace(req.Msg.ProviderId))
	if !ok {
		return nil, httpx.Error(connect.CodeNotFound, "provider_not_found", "unknown oidc provider")
	}
	ticket, _, err := newRawToken("ctl_")
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to create link ticket")
	}
	redirect := strings.TrimRight(s.cfg.AppPublicURL, "/") + "/settings/security"
	if _, err := s.putCeremonyWithToken(ctx, ceremonyKindOIDCLink, ticket, p.UserID, p.SessionID, oidcLinkTicketPayload{
		UserID:      p.UserID,
		SessionID:   p.SessionID,
		Provider:    provider.ID,
		RedirectURI: redirect,
	}, oidcLinkTicketTTL); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	startURL := strings.TrimRight(s.cfg.PublicBaseURL, "/") + "/auth/oidc/" + provider.ID + "/start?" + url.Values{
		"intent":       []string{"link"},
		"link_ticket":  []string{ticket},
		"redirect_uri": []string{redirect},
	}.Encode()
	return connect.NewResponse(&chatv1.BeginOidcLinkResponse{StartUrl: startURL}), nil
}

func (s *Service) UnlinkOidcIdentity(ctx context.Context, req *connect.Request[chatv1.UnlinkOidcIdentityRequest]) (*connect.Response[chatv1.UnlinkOidcIdentityResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	provider := strings.TrimSpace(req.Msg.ProviderId)
	if provider == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_provider", "provider_id is required")
	}
	var factors int
	if err := s.st.DB().QueryRow(ctx, `
		SELECT (SELECT count(*) FROM password_credentials WHERE user_id = $1)
		     + (SELECT count(*) FROM passkeys WHERE user_id = $1)
		     + (SELECT count(*) FROM identities WHERE user_id = $1)`, p.UserID).Scan(&factors); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var exists bool
	if err := s.st.DB().QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM identities WHERE user_id = $1 AND provider = $2)`, p.UserID, provider).Scan(&exists); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !exists {
		return nil, httpx.Error(connect.CodeNotFound, "identity_not_found", "identity not found")
	}
	if factors <= 1 {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "last_auth_method", "cannot remove the last login method")
	}
	if _, err := s.st.DB().Exec(ctx, `DELETE FROM identities WHERE user_id = $1 AND provider = $2`, p.UserID, provider); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.recordAudit(ctx, p.UserID, p.SessionID, "oidc_unlinked")
	s.sendSecurityNotice(ctx, p.UserID, "single sign-on unlinked")
	return connect.NewResponse(&chatv1.UnlinkOidcIdentityResponse{}), nil
}

func (s *Service) ListIdentities(ctx context.Context, _ *connect.Request[chatv1.ListIdentitiesRequest]) (*connect.Response[chatv1.ListIdentitiesResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT provider, COALESCE(email, ''), email_verified, created_at
		FROM identities WHERE user_id = $1 ORDER BY created_at ASC`, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	resp := &chatv1.ListIdentitiesResponse{}
	for rows.Next() {
		var (
			info      chatv1.IdentityInfo
			createdAt time.Time
		)
		if err := rows.Scan(&info.Provider, &info.Email, &info.EmailVerified, &createdAt); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		info.CreatedAt = timestamppb.New(createdAt)
		resp.Identities = append(resp.Identities, &info)
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(resp), nil
}
