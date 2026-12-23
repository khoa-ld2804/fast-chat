// service_password.go owns password reset and password change RPC handlers.
package auth

import (
	"context"
	"net/url"
	"strings"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func (s *Service) RequestPasswordReset(ctx context.Context, req *connect.Request[chatv1.RequestPasswordResetRequest]) (*connect.Response[chatv1.RequestPasswordResetResponse], error) {
	email, ok := validEmail(req.Msg.Email)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_email", "invalid email")
	}
	var userID string
	err := s.st.DB().QueryRow(ctx, `SELECT id FROM users WHERE lower(email) = $1`, email).Scan(&userID)
	if store.IsNoRows(err) {
		return connect.NewResponse(&chatv1.RequestPasswordResetResponse{}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	token, hash, err := newRawToken(resetTokenPrefix)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "token generation failed")
	}
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `UPDATE email_tokens SET used_at = $1 WHERE user_id = $2 AND purpose = 2 AND used_at IS NULL`, now, userID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, created_at)
		VALUES ($1, $2, 2, $3, $4)`, hash, userID, now.Add(30*time.Minute), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	link := strings.TrimRight(s.cfg.AppPublicURL, "/") + "/reset-password#token=" + token + "&email=" + url.QueryEscape(email)
	s.sendMailBestEffort(ctx, email, "Reset your Chat password",
		"We received a request to reset your Chat password.\n\nOpen this link to choose a new password:\n"+link+"\n\n"+
			"This link expires in 30 minutes and can be used once. If you did not request it, ignore this email.\n")
	return connect.NewResponse(&chatv1.RequestPasswordResetResponse{}), nil
}

func (s *Service) ResetPassword(ctx context.Context, req *connect.Request[chatv1.ResetPasswordRequest]) (*connect.Response[chatv1.ResetPasswordResponse], error) {
	if strings.TrimSpace(req.Msg.Token) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_token", "invalid reset token")
	}
	if !validPassword(req.Msg.NewPassword) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_password", "password must be 12..128 UTF-8 bytes")
	}
	hash, err := HashPassword(req.Msg.NewPassword)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "password hashing failed")
	}
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var userID string
	err = tx.QueryRow(ctx, `
		UPDATE email_tokens SET used_at = $1
		WHERE token_hash = $2 AND purpose = 2 AND used_at IS NULL AND expires_at > $1
		RETURNING user_id`, now, HashToken(req.Msg.Token)).Scan(&userID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_token", "invalid or expired reset token")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO password_credentials (user_id, password_hash, updated_at) VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = EXCLUDED.updated_at`,
		userID, hash, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`, now, userID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, event, created_at) VALUES ($1, $2, 'password_reset', $3)`,
		newUUIDv7(), userID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.sendSecurityNotice(ctx, userID, "password reset")
	return connect.NewResponse(&chatv1.ResetPasswordResponse{}), nil
}

func (s *Service) ChangePassword(ctx context.Context, req *connect.Request[chatv1.ChangePasswordRequest]) (*connect.Response[chatv1.ChangePasswordResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	if !validPassword(req.Msg.NewPassword) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_password", "password must be 12..128 UTF-8 bytes")
	}
	var currentHash string
	err := s.st.DB().QueryRow(ctx, `SELECT password_hash FROM password_credentials WHERE user_id = $1`, p.UserID).Scan(&currentHash)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "no_password_credential", "account has no password")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	matches, verr := VerifyPassword(req.Msg.CurrentPassword, currentHash)
	if verr != nil || !matches {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_credentials", "current password incorrect")
	}
	newHash, err := HashPassword(req.Msg.NewPassword)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "password hashing failed")
	}
	if _, err := s.st.DB().Exec(ctx, `UPDATE password_credentials SET password_hash = $1, updated_at = now() WHERE user_id = $2`, newHash, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.recordAudit(ctx, p.UserID, p.SessionID, "password_changed")
	s.sendSecurityNotice(ctx, p.UserID, "password changed")
	return connect.NewResponse(&chatv1.ChangePasswordResponse{}), nil
}
