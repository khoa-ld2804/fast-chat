package auth

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/encoding/protojson"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/config"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

// resetTokenPrefix distinguishes password-reset tokens from session and recovery tokens.
const resetTokenPrefix = "ctp1_"

var (
	handleRe    = regexp.MustCompile(`^[a-z0-9_]{3,32}$`)
	requestIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	deviceIDRe  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	// dummyPasswordHash has the same Argon2id parameters as real hashes and is
	// verified for unknown accounts to keep login timing uniform.
	dummyPasswordHash = "$argon2id$v=19$m=65536,t=3,p=2$MDEyMzQ1Njc4OWFiY2RlZg$MDEyMzQ1Njc4OWFiY2RlZmdoaWprbG1ub3BxcnN0dXY"
)

// EventPublisher is the realtime publish seam (implemented by internal/realtime).
type EventPublisher interface {
	PublishProto(ctx context.Context, channel string, data []byte) error
}

// Service implements AuthService and SessionService.
type Service struct {
	chatv1connect.UnimplementedAuthServiceHandler
	chatv1connect.UnimplementedSessionServiceHandler

	st     *store.Store
	auth   *Authenticator
	pub    EventPublisher
	now    func() time.Time
	cfg    *config.Config
	mailer *Mailer
	mfaKey []byte
	wa     *webauthn.WebAuthn
}

// NewService wires the auth/session Connect handlers with local dev defaults.
func NewService(st *store.Store, authenticator *Authenticator, pub EventPublisher) *Service {
	cfg := &config.Config{
		Env:               "development",
		PublicBaseURL:     config.DefaultPublicBaseURL,
		AppPublicURL:      config.DefaultAppPublicURL,
		SMTPHost:          config.DefaultSMTPHost,
		SMTPPort:          config.DefaultSMTPPort,
		MailFrom:          config.DefaultMailFrom,
		MFAEncKey:         config.DefaultMFAEncKey,
		WebAuthnRPID:      config.DefaultWebAuthnRPID,
		WebAuthnRPOrigins: []string{"http://localhost:5173", "http://127.0.0.1:5173"},
		WebAuthnRPName:    config.DefaultWebAuthnRPName,
	}
	svc, err := newServiceConfigured(st, authenticator, pub, cfg)
	if err != nil {
		// Defaults are valid; keep a usable service even if config was altered.
		return &Service{st: st, auth: authenticator, pub: pub, now: time.Now, cfg: cfg}
	}
	return svc
}

// NewServiceConfigured wires the auth/session handlers with runtime config.
func NewServiceConfigured(st *store.Store, authenticator *Authenticator, pub EventPublisher, cfg *config.Config) (*Service, error) {
	if cfg == nil {
		return NewService(st, authenticator, pub), nil
	}
	return newServiceConfigured(st, authenticator, pub, cfg)
}

func newServiceConfigured(st *store.Store, authenticator *Authenticator, pub EventPublisher, cfg *config.Config) (*Service, error) {
	mfaKey, err := decodeMFAKey(cfg.MFAEncKey)
	if err != nil {
		return nil, fmt.Errorf("decode MFA_ENC_KEY: %w", err)
	}
	wa, err := webauthn.New(&webauthn.Config{
		RPID:          cfg.WebAuthnRPID,
		RPDisplayName: cfg.WebAuthnRPName,
		RPOrigins:     cfg.WebAuthnRPOrigins,
	})
	if err != nil {
		return nil, fmt.Errorf("init webauthn: %w", err)
	}
	return &Service{
		st:   st,
		auth: authenticator,
		pub:  pub,
		now:  time.Now,
		cfg:  cfg,
		mailer: &Mailer{
			Host: cfg.SMTPHost,
			Port: cfg.SMTPPort,
			User: cfg.SMTPUser,
			Pass: cfg.SMTPPass,
			TLS:  cfg.SMTPTLS,
			From: cfg.MailFrom,
		},
		mfaKey: mfaKey,
		wa:     wa,
	}, nil
}

// ---------- helpers ----------

func (s *Service) currentUser(ctx context.Context, p Principal) (*chatv1.User, error) {
	var (
		u          chatv1.User
		verifiedAt *time.Time
		createdAt  time.Time
		mfaEnabled bool
	)
	err := s.st.DB().QueryRow(ctx, `
		SELECT u.id, u.handle, u.display_name, u.avatar_url, u.created_at, u.team,
		       u.email, u.email_verified_at,
		       EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = u.id)
		FROM users u WHERE u.id = $1`, p.UserID).Scan(
		&u.Id, &u.Handle, &u.DisplayName, &u.AvatarUrl, &createdAt, &u.Team,
		&u.Email, &verifiedAt, &mfaEnabled)
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnauthenticated, "session_revoked", "account not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	u.CreatedAt = timestamppb.New(createdAt)
	u.EmailVerified = verifiedAt != nil
	u.MfaEnabled = mfaEnabled
	return &u, nil
}

func (s *Service) publishSessionRevoked(ctx context.Context, userID, sessionID string) {
	if s.pub == nil {
		return
	}
	payload, err := proto.Marshal(&chatv1.UserEvent{
		Version:  1,
		Type:     chatv1.UserEventType_USER_EVENT_TYPE_SESSION_REVOKED,
		SentAtMs: s.now().UnixMilli(),
		Payload: &chatv1.UserEvent_SessionRevoked{
			SessionRevoked: &chatv1.SessionRevoked{SessionId: sessionID, Reason: "session_revoked"},
		},
	})
	if err != nil {
		return
	}
	pctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_ = s.pub.PublishProto(pctx, "user:"+userID, payload)
}

// createSession inserts a session, keeping at most maxActiveSess active ones.
// The caller owns tx and commits it.
func (s *Service) createSession(ctx context.Context, tx pgx.Tx, userID, deviceID, deviceName string, method chatv1.AuthMethod, mfa bool, now time.Time) (token string, sessionID string, expiresAt time.Time, err error) {
	token, hash, err := NewToken()
	if err != nil {
		return "", "", time.Time{}, err
	}
	sessionID = newUUIDv7()
	expiresAt = now.Add(sessionTTL)

	if _, err := tx.Exec(ctx, `
		UPDATE sessions SET revoked_at = $1
		WHERE id IN (
			SELECT id FROM sessions
			WHERE user_id = $2 AND revoked_at IS NULL AND expires_at > $1
			ORDER BY last_used_at ASC
			LIMIT GREATEST((SELECT count(*) FROM sessions
			                WHERE user_id = $2 AND revoked_at IS NULL AND expires_at > $1) - $3, 0)
		)`, now, userID, maxActiveSess-1); err != nil {
		return "", "", time.Time{}, fmt.Errorf("prune sessions: %w", err)
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO sessions (id, user_id, token_hash, device_id, device_name, auth_method,
		                      mfa_verified, step_up_at, created_at, expires_at, last_used_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $8)`,
		sessionID, userID, hash, deviceID, deviceName, int16(method), mfa, now, expiresAt)
	if err != nil {
		return "", "", time.Time{}, fmt.Errorf("insert session: %w", err)
	}
	return token, sessionID, expiresAt, nil
}

func (s *Service) grant(ctx context.Context, userID, token, sessionID string, expiresAt time.Time, method chatv1.AuthMethod, mfa bool) (*chatv1.AuthResult, error) {
	p := Principal{UserID: userID, SessionID: sessionID}
	u, err := s.currentUser(ctx, p)
	if err != nil {
		return nil, err
	}
	grant := &chatv1.SessionGrant{
		Token:         token,
		SessionId:     sessionID,
		ExpiresAt:     timestamppb.New(expiresAt),
		User:          u,
		AuthMethod:    method,
		MfaVerified:   mfa,
		EmailVerified: u.EmailVerified,
	}
	var stepUpAt *time.Time
	if err := s.st.DB().QueryRow(ctx, `SELECT step_up_at FROM sessions WHERE id = $1`, sessionID).Scan(&stepUpAt); err == nil && stepUpAt != nil {
		grant.StepUpExpiresAt = timestamppb.New(stepUpAt.Add(stepUpWindow))
	}
	return &chatv1.AuthResult{Outcome: &chatv1.AuthResult_Session{Session: grant}}, nil
}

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

// ---------- SessionService ----------

func (s *Service) GetMe(ctx context.Context, _ *connect.Request[chatv1.GetMeRequest]) (*connect.Response[chatv1.User], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	u, err := s.currentUser(ctx, p)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(u), nil
}

func (s *Service) RefreshSession(ctx context.Context, _ *connect.Request[chatv1.RefreshSessionRequest]) (*connect.Response[chatv1.RefreshSessionResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	newToken, newHash, err := NewToken()
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "token generation failed")
	}
	now := s.now()
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var createdAt time.Time
	if err := tx.QueryRow(ctx, `SELECT created_at FROM sessions WHERE id = $1 FOR UPDATE`, p.SessionID).Scan(&createdAt); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	absCap := createdAt.Add(sessionAbsCap)
	if !now.Before(absCap) {
		return nil, httpx.Error(connect.CodeUnauthenticated, "session_expired", "session reached absolute lifetime")
	}
	expiresAt := now.Add(sessionTTL)
	if expiresAt.After(absCap) {
		expiresAt = absCap
	}
	_, err = tx.Exec(ctx, `
		UPDATE sessions
		SET previous_token_hash = token_hash,
		    previous_token_valid_until = $1,
		    token_hash = $2,
		    expires_at = $3,
		    last_used_at = $4,
		    superseded_at = $4
		WHERE id = $5`, now.Add(refreshGrace), newHash, expiresAt, now, p.SessionID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.RefreshSessionResponse{Token: newToken, ExpiresAt: timestamppb.New(expiresAt)}), nil
}

func (s *Service) Logout(ctx context.Context, _ *connect.Request[chatv1.LogoutRequest]) (*connect.Response[chatv1.LogoutResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if _, err := s.st.DB().Exec(ctx, `UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, p.SessionID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.publishSessionRevoked(ctx, p.UserID, p.SessionID)
	return connect.NewResponse(&chatv1.LogoutResponse{}), nil
}

func (s *Service) LogoutAll(ctx context.Context, _ *connect.Request[chatv1.LogoutAllRequest]) (*connect.Response[chatv1.LogoutAllResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if _, err := s.st.DB().Exec(ctx, `UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.publishSessionRevoked(ctx, p.UserID, p.SessionID)
	return connect.NewResponse(&chatv1.LogoutAllResponse{}), nil
}

func (s *Service) ListSessions(ctx context.Context, _ *connect.Request[chatv1.ListSessionsRequest]) (*connect.Response[chatv1.ListSessionsResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	rows, err := s.st.DB().Query(ctx, `
		SELECT id, device_id, device_name, user_agent, auth_method, mfa_verified,
		       created_at, last_used_at, expires_at
		FROM sessions
		WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
		ORDER BY last_used_at DESC`, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer rows.Close()
	var sessions []*chatv1.SessionInfo
	for rows.Next() {
		var (
			si                               chatv1.SessionInfo
			method                           int16
			createdAt, lastUsedAt, expiresAt time.Time
		)
		if err := rows.Scan(&si.Id, &si.DeviceId, &si.DeviceName, &si.UserAgent, &method,
			&si.MfaVerified, &createdAt, &lastUsedAt, &expiresAt); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		si.AuthMethod = chatv1.AuthMethod(method)
		si.CreatedAt = timestamppb.New(createdAt)
		si.LastUsedAt = timestamppb.New(lastUsedAt)
		si.ExpiresAt = timestamppb.New(expiresAt)
		si.Current = si.Id == p.SessionID
		sessions = append(sessions, &si)
	}
	if err := rows.Err(); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.ListSessionsResponse{Sessions: sessions}), nil
}

func (s *Service) RevokeSession(ctx context.Context, req *connect.Request[chatv1.RevokeSessionRequest]) (*connect.Response[chatv1.RevokeSessionResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if req.Msg.SessionId == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_session_id", "session_id is required")
	}
	var revokedID string
	err := s.st.DB().QueryRow(ctx, `
		UPDATE sessions SET revoked_at = now()
		WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
		RETURNING id`, req.Msg.SessionId, p.UserID).Scan(&revokedID)
	if err != nil && !store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if revokedID != "" {
		s.publishSessionRevoked(ctx, p.UserID, revokedID)
	}
	return connect.NewResponse(&chatv1.RevokeSessionResponse{}), nil
}

// defaultAppearance returns the documented defaults (proto defaults in chat.proto).
func defaultAppearance() *chatv1.AppearancePreferences {
	return &chatv1.AppearancePreferences{
		Palette:          "discord",
		ThemeMode:        "dark",
		Radius:           "soft",
		TextDensity:      100,
		MessageLayout:    "bubbles",
		BubbleStyleMine:  "solid",
		BubbleStyleOther: "solid",
		FontSizeMessage:  13.5,
		FontSizeUi:       13.5,
		Language:         "en",
		SendMode:         "enter",
		ShowTimestamps:   true,
	}
}

func invalidPreferences(field string, limit uint64) error {
	return withErrorInfo(connect.CodeInvalidArgument, "invalid preferences", &chatv1.ErrorInfo{
		Reason:    "invalid_preferences",
		Field:     field,
		Limit:     limit,
		Retryable: false,
	})
}

func validateAppearance(a *chatv1.AppearancePreferences) error {
	if a == nil {
		return invalidPreferences("appearance", 0)
	}
	oneOf := func(field, v string, allowed ...string) error {
		for _, x := range allowed {
			if v == x {
				return nil
			}
		}
		return invalidPreferences(field, 0)
	}
	if err := oneOf("palette", a.Palette, "discord", "slack", "linear", "mono", "notebook"); err != nil {
		return err
	}
	if err := oneOf("theme_mode", a.ThemeMode, "light", "dark", "system"); err != nil {
		return err
	}
	if err := oneOf("radius", a.Radius, "sharp", "soft", "round"); err != nil {
		return err
	}
	if a.TextDensity < 50 {
		return invalidPreferences("text_density", 50)
	}
	if a.TextDensity > 200 {
		return invalidPreferences("text_density", 200)
	}
	if err := oneOf("message_layout", a.MessageLayout, "bubbles", "stream"); err != nil {
		return err
	}
	if err := oneOf("bubble_style_mine", a.BubbleStyleMine, "solid", "outline", "transparent", "none"); err != nil {
		return err
	}
	if err := oneOf("bubble_style_other", a.BubbleStyleOther, "solid", "outline", "transparent", "none"); err != nil {
		return err
	}
	onGrid := func(v float64) bool {
		return !math.IsNaN(v) && !math.IsInf(v, 0) && math.Abs(v*10-math.Round(v*10)) <= 1e-6
	}
	if math.IsNaN(a.FontSizeMessage) || a.FontSizeMessage < 10 {
		return invalidPreferences("font_size_message", 10)
	}
	if a.FontSizeMessage > 36 {
		return invalidPreferences("font_size_message", 36)
	}
	if !onGrid(a.FontSizeMessage) {
		return invalidPreferences("font_size_message", 0)
	}
	if math.IsNaN(a.FontSizeUi) || a.FontSizeUi < 9 {
		return invalidPreferences("font_size_ui", 9)
	}
	if a.FontSizeUi > 24 {
		return invalidPreferences("font_size_ui", 24)
	}
	if !onGrid(a.FontSizeUi) {
		return invalidPreferences("font_size_ui", 0)
	}
	if err := oneOf("language", a.Language, "en", "vi", "ja", "es", "fr", "zh"); err != nil {
		return err
	}
	if err := oneOf("send_mode", a.SendMode, "enter", "editor"); err != nil {
		return err
	}
	return nil
}

func (s *Service) GetPreferences(ctx context.Context, _ *connect.Request[chatv1.GetPreferencesRequest]) (*connect.Response[chatv1.UserPreferences], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	var (
		raw       []byte
		version   int64
		updatedAt time.Time
	)
	err := s.st.DB().QueryRow(ctx, `SELECT appearance, version, updated_at FROM user_preferences WHERE user_id = $1`, p.UserID).Scan(&raw, &version, &updatedAt)
	if store.IsNoRows(err) {
		return connect.NewResponse(&chatv1.UserPreferences{Appearance: defaultAppearance(), Version: 0}), nil
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	prefs := &chatv1.UserPreferences{Version: uint64(version), UpdatedAt: timestamppb.New(updatedAt)}
	prefs.Appearance = &chatv1.AppearancePreferences{}
	if err := protojson.Unmarshal(raw, prefs.Appearance); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "stored preferences are corrupt")
	}
	return connect.NewResponse(prefs), nil
}

func preferencesConflictError(currentVersion uint64) error {
	return withErrorInfo(connect.CodeFailedPrecondition, "preferences version conflict", &chatv1.ErrorInfo{
		Reason:          "preference_version_conflict",
		Field:           "expected_version",
		CurrentRevision: int64(currentVersion),
		Retryable:       false,
	})
}

func preferencesRequestHash(expectedVersion uint64, appearance *chatv1.AppearancePreferences) ([]byte, error) {
	body, err := (proto.MarshalOptions{Deterministic: true}).Marshal(appearance)
	if err != nil {
		return nil, err
	}
	h := sha256.New()
	h.Write([]byte(fmt.Sprintf("%d:", expectedVersion)))
	h.Write(body)
	return h.Sum(nil), nil
}

func (s *Service) UpdatePreferences(ctx context.Context, req *connect.Request[chatv1.UpdatePreferencesRequest]) (*connect.Response[chatv1.UserPreferences], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := validateAppearance(req.Msg.Appearance); err != nil {
		return nil, err
	}
	if !requestIDRe.MatchString(req.Msg.ClientRequestId) {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_idempotency_key", "invalid client_request_id")
	}
	reqHash, err := preferencesRequestHash(req.Msg.ExpectedVersion, req.Msg.Appearance)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to hash preferences")
	}
	appearanceJSON, err := protojson.Marshal(req.Msg.Appearance)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode preferences")
	}
	if len(appearanceJSON) > 4096 {
		return nil, invalidPreferences("appearance", 4096)
	}

	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	var (
		storedJSON      []byte
		version         int64
		lastRequestID   string
		lastRequestHash []byte
		updatedAt       time.Time
	)
	rowErr := tx.QueryRow(ctx, `
		SELECT appearance, version, last_request_id, last_request_hash, updated_at
		FROM user_preferences WHERE user_id = $1 FOR UPDATE`, p.UserID).Scan(
		&storedJSON, &version, &lastRequestID, &lastRequestHash, &updatedAt)
	exists := rowErr == nil
	if rowErr != nil && !store.IsNoRows(rowErr) {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var stagedVersion int64
	if !exists {
		if req.Msg.ExpectedVersion != 0 {
			return nil, preferencesConflictError(0)
		}
		stagedVersion = 1
	} else {
		if lastRequestID == req.Msg.ClientRequestId && string(lastRequestHash) == string(reqHash) {
			prefs := &chatv1.UserPreferences{Appearance: &chatv1.AppearancePreferences{}, Version: uint64(version), UpdatedAt: timestamppb.New(updatedAt)}
			if err := protojson.Unmarshal(storedJSON, prefs.Appearance); err != nil {
				return nil, httpx.Error(connect.CodeInternal, "internal", "stored preferences are corrupt")
			}
			return connect.NewResponse(prefs), nil
		}
		if lastRequestID == req.Msg.ClientRequestId {
			return nil, httpx.Error(connect.CodeAlreadyExists, "idempotency_key_reuse", "client_request_id reused with different payload")
		}
		if req.Msg.ExpectedVersion != uint64(version) {
			return nil, preferencesConflictError(uint64(version))
		}
		stagedVersion = version + 1
	}

	now := s.now()
	var newUpdatedAt time.Time
	if !exists {
		err = tx.QueryRow(ctx, `
			INSERT INTO user_preferences (user_id, schema_version, appearance, version, last_request_id, last_request_hash, updated_at)
			VALUES ($1, 1, $2, $3, $4, $5, $6) RETURNING updated_at`,
			p.UserID, appearanceJSON, stagedVersion, req.Msg.ClientRequestId, reqHash, now).Scan(&newUpdatedAt)
	} else {
		err = tx.QueryRow(ctx, `
			UPDATE user_preferences
			SET appearance = $2, version = $3, last_request_id = $4, last_request_hash = $5, updated_at = $6
			WHERE user_id = $1 RETURNING updated_at`,
			p.UserID, appearanceJSON, stagedVersion, req.Msg.ClientRequestId, reqHash, now).Scan(&newUpdatedAt)
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.UserPreferences{
		Appearance: req.Msg.Appearance,
		Version:    uint64(stagedVersion),
		UpdatedAt:  timestamppb.New(newUpdatedAt),
	}), nil
}

// Compile-time assertions.
var (
	_ chatv1connect.AuthServiceHandler    = (*Service)(nil)
	_ chatv1connect.SessionServiceHandler = (*Service)(nil)
)

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}
