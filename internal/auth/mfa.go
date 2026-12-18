package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	stepUpWindow       = 5 * time.Minute
	mfaChallengeTTL    = 5 * time.Minute
	totpEnrollTTL      = 10 * time.Minute
	mfaMaxAttempts     = 5
	ceremonyKindTOTP   = "totp_enroll"
	ceremonyKindMFA    = "mfa_challenge"
	ceremonyKindOIDC   = "oidc_state"
	ceremonyKindAuthCd = "oidc_authcode"
)

func withErrorInfo(code connect.Code, message string, info *chatv1.ErrorInfo) *connect.Error {
	err := connect.NewError(code, errors.New(message))
	if detail, derr := connect.NewErrorDetail(info); derr == nil {
		err.AddDetail(detail)
	}
	return err
}

func stepUpRequiredError() error {
	return withErrorInfo(connect.CodeFailedPrecondition, "step-up verification required", &chatv1.ErrorInfo{
		Reason:        "step_up_required",
		StepUpMaxAgeS: uint32(stepUpWindow / time.Second),
		Action:        "reauth",
		Retryable:     false,
	})
}

// authenticateHeader resolves a bearer token from an RPC request for public
// procedures that also serve authenticated variants (passkey assertion/step-up).
func (s *Service) authenticateHeader(ctx context.Context, header http.Header) (Principal, error) {
	token, ok := TokenFromHeader(header.Get("Authorization"))
	if !ok {
		return Principal{}, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "missing or malformed bearer token")
	}
	p, err := s.auth.Authenticate(ctx, token)
	if err != nil {
		return Principal{}, authError(err)
	}
	return p, nil
}

func (s *Service) requireStepUp(p Principal) error {
	if p.StepUpAt == nil || s.now().Sub(*p.StepUpAt) > stepUpWindow {
		return stepUpRequiredError()
	}
	return nil
}

func (s *Service) touchStepUp(ctx context.Context, sessionID string) (time.Time, error) {
	now := s.now()
	if _, err := s.st.DB().Exec(ctx, `UPDATE sessions SET step_up_at = $2 WHERE id = $1`, sessionID, now); err != nil {
		return time.Time{}, err
	}
	return now.Add(stepUpWindow), nil
}

func (s *Service) revokeOtherSessions(ctx context.Context, userID, keepSessionID string) error {
	_, err := s.st.DB().Exec(ctx, `
		UPDATE sessions SET revoked_at = now()
		WHERE user_id = $1 AND revoked_at IS NULL AND ($2 = '' OR id <> $2)`, userID, keepSessionID)
	return err
}

func (s *Service) totpEnabled(ctx context.Context, userID string) (bool, error) {
	var enabled bool
	err := s.st.DB().QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM totp_credentials WHERE user_id = $1)`, userID).Scan(&enabled)
	return enabled, err
}

func (s *Service) recordAudit(ctx context.Context, userID, sessionID, event string) {
	_, _ = s.st.DB().Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, NULLIF($3, ''), $4, $5)`,
		newUUIDv7(), userID, sessionID, event, s.now())
}

// createMfaChallenge issues a 5-minute login challenge for a user with TOTP enabled.
func (s *Service) createMfaChallenge(ctx context.Context, userID string, method chatv1.AuthMethod, deviceID, deviceName string) (*chatv1.MfaChallenge, error) {
	payload := map[string]any{
		"auth_method": int(method),
		"device_id":   deviceID,
		"device_name": deviceName,
	}
	token, expires, err := s.putCeremony(ctx, ceremonyKindMFA, userID, "", payload, mfaChallengeTTL)
	if err != nil {
		return nil, err
	}
	return &chatv1.MfaChallenge{
		ChallengeToken: token,
		ExpiresAt:      timestamppb.New(expires),
		Methods: []chatv1.MfaMethod{
			chatv1.MfaMethod_MFA_METHOD_TOTP,
			chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE,
		},
	}, nil
}

// verifyTOTPForUser validates code against the confirmed TOTP secret and advances
// last_used_step atomically (replay prevention).
func (s *Service) verifyTOTPForUser(ctx context.Context, userID, code string) error {
	var ciphertext []byte
	var lastUsed int64
	err := s.st.DB().QueryRow(ctx, `
		SELECT secret_ciphertext, last_used_step FROM totp_credentials WHERE user_id = $1`, userID).Scan(&ciphertext, &lastUsed)
	if store.IsNoRows(err) {
		return httpx.Error(connect.CodeFailedPrecondition, "mfa_not_enabled", "totp is not enabled")
	}
	if err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	secret, err := decryptSecret(s.mfaKey, ciphertext)
	if err != nil {
		return httpx.Error(connect.CodeInternal, "internal", "failed to decrypt totp secret")
	}
	step, ok := verifyTOTP(secret, code, s.now(), lastUsed)
	if !ok {
		return httpx.Error(connect.CodeInvalidArgument, "invalid_code", "invalid code")
	}
	tag, err := s.st.DB().Exec(ctx, `
		UPDATE totp_credentials SET last_used_step = $2
		WHERE user_id = $1 AND last_used_step < $2`, userID, step)
	if err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if tag.RowsAffected() != 1 {
		return httpx.Error(connect.CodeInvalidArgument, "invalid_code", "invalid code")
	}
	return nil
}

func (s *Service) consumeRecoveryCode(ctx context.Context, userID, code string) (bool, error) {
	tag, err := s.st.DB().Exec(ctx, `
		UPDATE recovery_codes SET used_at = $3
		WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL`, userID, recoveryCodeHash(code), s.now())
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

func (s *Service) verifyMFACode(ctx context.Context, userID string, method chatv1.MfaMethod, code string) error {
	switch method {
	case chatv1.MfaMethod_MFA_METHOD_TOTP:
		return s.verifyTOTPForUser(ctx, userID, code)
	case chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE:
		ok, err := s.consumeRecoveryCode(ctx, userID, code)
		if err != nil {
			return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if !ok {
			return httpx.Error(connect.CodeInvalidArgument, "invalid_code", "invalid code")
		}
		return nil
	default:
		return httpx.Error(connect.CodeInvalidArgument, "invalid_method", "unsupported mfa method")
	}
}

// ---------- AuthService MFA RPCs ----------

func (s *Service) CompleteMfa(ctx context.Context, req *connect.Request[chatv1.CompleteMfaRequest]) (*connect.Response[chatv1.AuthResult], error) {
	if strings.TrimSpace(req.Msg.ChallengeToken) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_challenge", "challenge_token is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := s.peekCeremonyTx(ctx, tx, ceremonyKindMFA, req.Msg.ChallengeToken)
	if errors.Is(err, errCeremonyNotFound) || errors.Is(err, errCeremonyExpired) {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_challenge_expired", "mfa challenge expired")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var payload struct {
		AuthMethod int    `json:"auth_method"`
		DeviceID   string `json:"device_id"`
		DeviceName string `json:"device_name"`
	}
	if err := decodeCeremonyPayload(c, &payload); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt mfa challenge")
	}
	if c.Attempts >= mfaMaxAttempts {
		_, _ = tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash)
		_ = tx.Commit(ctx)
		return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_challenge_expired", "mfa challenge expired")
	}
	// Verify code inside this tx-aware path.
	if err := s.verifyMFACode(ctx, c.UserID, req.Msg.Method, req.Msg.Code); err != nil {
		c.Attempts++
		if c.Attempts >= mfaMaxAttempts {
			_, _ = tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash)
			_ = tx.Commit(ctx)
			return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_challenge_expired", "mfa challenge expired")
		}
		_, _ = tx.Exec(ctx, `UPDATE auth_ceremonies SET attempts = $2 WHERE id_hash = $1`, c.IDHash, c.Attempts)
		_ = tx.Commit(ctx)
		return nil, err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := s.now()
	method := chatv1.AuthMethod(payload.AuthMethod)
	if method == chatv1.AuthMethod_AUTH_METHOD_UNSPECIFIED {
		method = chatv1.AuthMethod_AUTH_METHOD_PASSWORD
	}
	token, sessionID, expiresAt, err := s.createSession(ctx, tx, c.UserID, payload.DeviceID, payload.DeviceName, method, true, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'login_mfa', $4)`,
		newUUIDv7(), c.UserID, sessionID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	result, err := s.grant(ctx, c.UserID, token, sessionID, expiresAt, method, true)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(result), nil
}

func (s *Service) GetMfaStatus(ctx context.Context, _ *connect.Request[chatv1.GetMfaStatusRequest]) (*connect.Response[chatv1.MfaStatus], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	enabled, err := s.totpEnabled(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var remaining int64
	if enabled {
		if err := s.st.DB().QueryRow(ctx, `
			SELECT count(*) FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL`, p.UserID).Scan(&remaining); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	status := &chatv1.MfaStatus{TotpEnabled: enabled, RecoveryCodesRemaining: uint32(remaining)}
	if p.StepUpAt != nil {
		status.StepUpExpiresAt = timestamppb.New(p.StepUpAt.Add(stepUpWindow))
	}
	return connect.NewResponse(status), nil
}

func (s *Service) BeginTotpEnrollment(ctx context.Context, _ *connect.Request[chatv1.BeginTotpEnrollmentRequest]) (*connect.Response[chatv1.BeginTotpEnrollmentResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	if enabled, err := s.totpEnabled(ctx, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	} else if enabled {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_already_enabled", "totp is already enabled")
	}
	secretB32, _, err := generateTOTPSecret()
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to generate totp secret")
	}
	var email string
	if err := s.st.DB().QueryRow(ctx, `SELECT email FROM users WHERE id = $1`, p.UserID).Scan(&email); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	token, expires, err := s.putCeremony(ctx, ceremonyKindTOTP, p.UserID, p.SessionID, map[string]string{
		"secret": secretB32,
		"email":  email,
	}, totpEnrollTTL)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.BeginTotpEnrollmentResponse{
		CeremonyId:   token,
		OtpauthUri:   otpauthURI("Chat", email, secretB32),
		SecretBase32: secretB32,
		ExpiresAt:    timestamppb.New(expires),
	}), nil
}

func (s *Service) ConfirmTotpEnrollment(ctx context.Context, req *connect.Request[chatv1.ConfirmTotpEnrollmentRequest]) (*connect.Response[chatv1.ConfirmTotpEnrollmentResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Msg.CeremonyId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_code", "ceremony_id is required")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	c, err := s.peekCeremonyTx(ctx, tx, ceremonyKindTOTP, req.Msg.CeremonyId)
	if errors.Is(err, errCeremonyNotFound) || errors.Is(err, errCeremonyExpired) {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "enrollment ceremony expired")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if c.UserID != p.UserID || c.SessionID != p.SessionID {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "enrollment ceremony expired")
	}
	var payload struct {
		Secret string `json:"secret"`
		Email  string `json:"email"`
	}
	if err := decodeCeremonyPayload(c, &payload); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt enrollment ceremony")
	}
	secret, err := decodeTOTPSecret(payload.Secret)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt enrollment secret")
	}
	step, valid := verifyTOTP(secret, req.Msg.Code, s.now(), 0)
	if !valid {
		c.Attempts++
		if c.Attempts >= 5 {
			_, _ = tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash)
		} else {
			_, _ = tx.Exec(ctx, `UPDATE auth_ceremonies SET attempts = $2 WHERE id_hash = $1`, c.IDHash, c.Attempts)
		}
		_ = tx.Commit(ctx)
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_code", "invalid code")
	}
	ciphertext, err := encryptSecret(s.mfaKey, secret)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encrypt totp secret")
	}
	now := s.now()
	if _, err := tx.Exec(ctx, `
		INSERT INTO totp_credentials (user_id, secret_ciphertext, key_version, confirmed_at, last_used_step)
		VALUES ($1, $2, 1, $3, $4)
		ON CONFLICT (user_id) DO UPDATE SET secret_ciphertext = EXCLUDED.secret_ciphertext,
		      key_version = EXCLUDED.key_version, confirmed_at = EXCLUDED.confirmed_at, last_used_step = EXCLUDED.last_used_step`,
		p.UserID, ciphertext, now, step); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM auth_ceremonies WHERE id_hash = $1`, c.IDHash); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	codes, hashes, err := generateRecoveryCodes()
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to generate recovery codes")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM recovery_codes WHERE user_id = $1`, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	for _, h := range hashes {
		if _, err := tx.Exec(ctx, `INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES ($1, $2, $3)`, p.UserID, h, now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if _, err := tx.Exec(ctx, `
		UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL AND id <> $3`,
		now, p.UserID, p.SessionID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'totp_enabled', $4)`,
		newUUIDv7(), p.UserID, p.SessionID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.sendSecurityNotice(ctx, p.UserID, "authenticator app enabled")
	return connect.NewResponse(&chatv1.ConfirmTotpEnrollmentResponse{RecoveryCodes: codes}), nil
}

func (s *Service) DisableTotp(ctx context.Context, req *connect.Request[chatv1.DisableTotpRequest]) (*connect.Response[chatv1.DisableTotpResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	enabled, err := s.totpEnabled(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !enabled {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_not_enabled", "totp is not enabled")
	}
	if req.Msg.Method != chatv1.MfaMethod_MFA_METHOD_TOTP && req.Msg.Method != chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_method", "unsupported mfa method")
	}
	if err := s.verifyMFACode(ctx, p.UserID, req.Msg.Method, req.Msg.Code); err != nil {
		return nil, err
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `DELETE FROM totp_credentials WHERE user_id = $1`, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `DELETE FROM recovery_codes WHERE user_id = $1`, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `UPDATE sessions SET revoked_at = $2 WHERE user_id = $1 AND revoked_at IS NULL AND id <> $3`, p.UserID, s.now(), p.SessionID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'totp_disabled', $4)`, newUUIDv7(), p.UserID, p.SessionID, s.now()); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.sendSecurityNotice(ctx, p.UserID, "authenticator app disabled")
	return connect.NewResponse(&chatv1.DisableTotpResponse{}), nil
}

func (s *Service) RegenerateRecoveryCodes(ctx context.Context, req *connect.Request[chatv1.RegenerateRecoveryCodesRequest]) (*connect.Response[chatv1.RegenerateRecoveryCodesResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	enabled, err := s.totpEnabled(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if !enabled {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "mfa_not_enabled", "totp is not enabled")
	}
	if req.Msg.Method != chatv1.MfaMethod_MFA_METHOD_TOTP && req.Msg.Method != chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_method", "unsupported mfa method")
	}
	if err := s.verifyMFACode(ctx, p.UserID, req.Msg.Method, req.Msg.Code); err != nil {
		return nil, err
	}
	codes, hashes, err := generateRecoveryCodes()
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to generate recovery codes")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `DELETE FROM recovery_codes WHERE user_id = $1`, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	now := s.now()
	for _, h := range hashes {
		if _, err := tx.Exec(ctx, `INSERT INTO recovery_codes (user_id, code_hash, created_at) VALUES ($1, $2, $3)`, p.UserID, h, now); err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.RegenerateRecoveryCodesResponse{RecoveryCodes: codes}), nil
}

func (s *Service) StepUp(ctx context.Context, req *connect.Request[chatv1.StepUpRequest]) (*connect.Response[chatv1.StepUpResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	switch proof := req.Msg.Proof.(type) {
	case *chatv1.StepUpRequest_Password:
		enabled, err := s.totpEnabled(ctx, p.UserID)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if enabled {
			return nil, stepUpRequiredError()
		}
		var hash string
		err = s.st.DB().QueryRow(ctx, `SELECT password_hash FROM password_credentials WHERE user_id = $1`, p.UserID).Scan(&hash)
		if store.IsNoRows(err) {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "no_password_credential", "account has no password")
		}
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		ok, verr := VerifyPassword(proof.Password.GetPassword(), hash)
		if verr != nil || !ok {
			return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_credentials", "invalid credentials")
		}
	case *chatv1.StepUpRequest_Totp:
		if err := s.verifyTOTPForUser(ctx, p.UserID, proof.Totp.GetCode()); err != nil {
			return nil, err
		}
	case *chatv1.StepUpRequest_RecoveryCode:
		consumed, err := s.consumeRecoveryCode(ctx, p.UserID, proof.RecoveryCode.GetCode())
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if !consumed {
			return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_code", "invalid code")
		}
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_proof", "proof is required")
	}
	expires, err := s.touchStepUp(ctx, p.SessionID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.StepUpResponse{StepUpExpiresAt: timestamppb.New(expires)}), nil
}
