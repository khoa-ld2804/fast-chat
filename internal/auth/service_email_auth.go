// service_email_auth.go owns email registration, password login, email
// verification, and verification-email resend RPC handlers.
package auth

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

// ---------- AuthService ----------

func (s *Service) RegisterEmail(ctx context.Context, req *connect.Request[chatv1.RegisterEmailRequest]) (*connect.Response[chatv1.RegisterEmailResponse], error) {
	email, ok := validEmail(req.Msg.Email)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_email", "invalid email")
	}
	if !validPassword(req.Msg.Password) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_password", "password must be 12..128 UTF-8 bytes")
	}
	handle := strings.ToLower(strings.TrimSpace(req.Msg.Handle))
	if !handleRe.MatchString(handle) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_handle", "handle must be 3..32 chars [a-z0-9_]")
	}
	displayName := strings.TrimSpace(req.Msg.DisplayName)
	if displayName == "" {
		displayName = handle
	}
	if n := utf8.RuneCountInString(displayName); n < 1 || n > 64 || strings.ContainsAny(displayName, "\x00\n\r\t") {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_display_name", "invalid display name")
	}
	hash, err := HashPassword(req.Msg.Password)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "password hashing failed")
	}
	now := s.now()
	verifyToken, tokenHash, err := newRawToken("ctv1_")
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "token generation failed")
	}
	// Verification links are delivered over SMTP; never log raw tokens.

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var userID string
	err = tx.QueryRow(ctx, `
		INSERT INTO users (id, handle, display_name, email, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $5)
		ON CONFLICT DO NOTHING
		RETURNING id`, newUUIDv7(), handle, displayName, email, now).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		// Duplicate email or handle: always succeed to avoid account enumeration.
		// If the email already belongs to an account, send a generic sign-in notice.
		var existingID string
		if qerr := s.st.DB().QueryRow(ctx, `SELECT id FROM users WHERE lower(email) = $1`, email).Scan(&existingID); qerr == nil {
			s.sendMailBestEffort(ctx, email, "Chat account sign-in notice",
				"Someone tried to create a Chat account with this email address.\n\n"+
					"If this was you, sign in instead or reset your password:\n"+
					strings.TrimRight(s.cfg.AppPublicURL, "/")+"/login\n\n"+
					"If not, you can ignore this message.\n")
		}
		return connect.NewResponse(&chatv1.RegisterEmailResponse{}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO password_credentials (user_id, password_hash, updated_at) VALUES ($1, $2, $3)`,
		userID, hash, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, created_at)
		VALUES ($1, $2, 1, $3, $4)`, tokenHash, userID, now.Add(24*time.Hour), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, event, created_at) VALUES ($1, $2, 'register_email', $3)`,
		newUUIDv7(), userID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	verifyLink := strings.TrimRight(s.cfg.AppPublicURL, "/") + "/verify-email#token=" + verifyToken
	s.sendMailBestEffort(ctx, email, "Verify your Chat email",
		"Welcome to Chat!\n\nConfirm your email address by opening this link:\n"+verifyLink+"\n\n"+
			"This link expires in 24 hours and can be used once.\n")
	return connect.NewResponse(&chatv1.RegisterEmailResponse{}), nil
}

func (s *Service) LoginEmail(ctx context.Context, req *connect.Request[chatv1.LoginEmailRequest]) (*connect.Response[chatv1.AuthResult], error) {
	email, ok := validEmail(req.Msg.Email)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_email", "invalid email")
	}
	if !validPassword(req.Msg.Password) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_password", "invalid password")
	}
	deviceID := strings.TrimSpace(req.Msg.DeviceId)
	if deviceID == "" {
		deviceID = "web"
	}
	if !deviceIDRe.MatchString(deviceID) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_device_id", "invalid device_id")
	}
	deviceName := strings.TrimSpace(req.Msg.DeviceName)
	if utf8.RuneCountInString(deviceName) > 64 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_device_name", "invalid device_name")
	}

	var (
		userID, hash string
		verifiedAt   *time.Time
	)
	err := s.st.DB().QueryRow(ctx, `
		SELECT u.id, pc.password_hash, u.email_verified_at
		FROM users u JOIN password_credentials pc ON pc.user_id = u.id
		WHERE lower(u.email) = $1`, email).Scan(&userID, &hash, &verifiedAt)
	if store.IsNoRows(err) {
		// Always run one Argon2id verify to equalize timing for unknown accounts.
		_, _ = VerifyPassword(req.Msg.Password, dummyPasswordHash)
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_credentials", "invalid email or password")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	matches, verr := VerifyPassword(req.Msg.Password, hash)
	if verr != nil || !matches {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_credentials", "invalid email or password")
	}
	if verifiedAt == nil {
		e := connect.NewError(connect.CodeFailedPrecondition, errors.New("email not verified"))
		if d, derr := connect.NewErrorDetail(&chatv1.ErrorInfo{Reason: "email_not_verified", Action: "verify_email"}); derr == nil {
			e.AddDetail(d)
		}
		return nil, e
	}
	if enabled, terr := s.totpEnabled(ctx, userID); terr != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	} else if enabled {
		challenge, cerr := s.createMfaChallenge(ctx, userID, chatv1.AuthMethod_AUTH_METHOD_PASSWORD, deviceID, deviceName)
		if cerr != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		s.recordAudit(ctx, userID, "", "login_password_mfa_pending")
		return connect.NewResponse(&chatv1.AuthResult{Outcome: &chatv1.AuthResult_Mfa{Mfa: challenge}}), nil
	}

	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	token, sessionID, expiresAt, err := s.createSession(ctx, tx, userID, deviceID, deviceName, chatv1.AuthMethod_AUTH_METHOD_PASSWORD, false, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'login_password', $4)`,
		newUUIDv7(), userID, sessionID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	result, err := s.grant(ctx, userID, token, sessionID, expiresAt, chatv1.AuthMethod_AUTH_METHOD_PASSWORD, false)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(result), nil
}

func (s *Service) VerifyEmail(ctx context.Context, req *connect.Request[chatv1.VerifyEmailRequest]) (*connect.Response[chatv1.VerifyEmailResponse], error) {
	token := strings.TrimSpace(req.Msg.Token)
	if token == "" || len(token) > 256 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_token", "invalid verification token")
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
		WHERE token_hash = $2 AND purpose = 1 AND used_at IS NULL AND expires_at > $1
		RETURNING user_id`, now, HashToken(token)).Scan(&userID)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_token", "invalid or expired verification token")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET email_verified_at = COALESCE(email_verified_at, $1), updated_at = $1 WHERE id = $2`, now, userID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.VerifyEmailResponse{}), nil
}

func (s *Service) ResendVerificationEmail(ctx context.Context, req *connect.Request[chatv1.ResendVerificationEmailRequest]) (*connect.Response[chatv1.ResendVerificationEmailResponse], error) {
	email, ok := validEmail(req.Msg.Email)
	if !ok {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_email", "invalid email")
	}
	var userID string
	var verifiedAt *time.Time
	err := s.st.DB().QueryRow(ctx, `SELECT id, email_verified_at FROM users WHERE lower(email) = $1`, email).Scan(&userID, &verifiedAt)
	if store.IsNoRows(err) {
		return connect.NewResponse(&chatv1.ResendVerificationEmailResponse{}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if verifiedAt != nil {
		return connect.NewResponse(&chatv1.ResendVerificationEmailResponse{}), nil
	}
	token, hash, err := newRawToken("ctv1_")
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "token generation failed")
	}
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `UPDATE email_tokens SET used_at = $1 WHERE user_id = $2 AND purpose = 1 AND used_at IS NULL`, now, userID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at, created_at)
		VALUES ($1, $2, 1, $3, $4)`, hash, userID, now.Add(24*time.Hour), now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	link := strings.TrimRight(s.cfg.AppPublicURL, "/") + "/verify-email#token=" + token
	s.sendMailBestEffort(ctx, email, "Verify your Chat email",
		"Confirm your email address by opening this link:\n"+link+"\n\nThis link expires in 24 hours and can be used once.\n")
	return connect.NewResponse(&chatv1.ResendVerificationEmailResponse{}), nil
}
