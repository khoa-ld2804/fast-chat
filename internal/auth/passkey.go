package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/go-webauthn/webauthn/protocol"
	"github.com/go-webauthn/webauthn/webauthn"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	ceremonyKindPasskeyReg    = "passkey_reg"
	ceremonyKindPasskeyLogin  = "passkey_login"
	ceremonyKindPasskeyStepUp = "passkey_stepup"
	passkeyCeremonyTTL        = 5 * time.Minute
	maxPasskeysPerUser        = 10
)

type waUser struct {
	id          string
	handle      string
	displayName string
	creds       []webauthn.Credential
}

func (u *waUser) WebAuthnID() []byte                         { return []byte(u.id) }
func (u *waUser) WebAuthnName() string                       { return u.handle }
func (u *waUser) WebAuthnDisplayName() string                { return u.displayName }
func (u *waUser) WebAuthnCredentials() []webauthn.Credential { return u.creds }

type passkeyRow struct {
	ID              string
	UserID          string
	CredentialID    []byte
	PublicKey       []byte
	SignCount       int64
	Transports      []string
	AAGUID          []byte
	BackupEligible  bool
	BackupState     bool
	Name            string
	ClonedWarningAt *time.Time
	CreatedAt       time.Time
	LastUsedAt      *time.Time
}

const passkeyColumns = `id, user_id, credential_id, public_key, sign_count, transports, aaguid,
	backup_eligible, backup_state, name, cloned_warning_at, created_at, last_used_at`

func scanPasskey(row pgx.Row) (passkeyRow, error) {
	var p passkeyRow
	err := row.Scan(&p.ID, &p.UserID, &p.CredentialID, &p.PublicKey, &p.SignCount, &p.Transports,
		&p.AAGUID, &p.BackupEligible, &p.BackupState, &p.Name, &p.ClonedWarningAt, &p.CreatedAt, &p.LastUsedAt)
	return p, err
}

func (p passkeyRow) credential() webauthn.Credential {
	transports := make([]protocol.AuthenticatorTransport, 0, len(p.Transports))
	for _, t := range p.Transports {
		transports = append(transports, protocol.AuthenticatorTransport(t))
	}
	return webauthn.Credential{
		ID:        p.CredentialID,
		PublicKey: p.PublicKey,
		Transport: transports,
		Flags: webauthn.CredentialFlags{
			UserPresent:    true,
			UserVerified:   true,
			BackupEligible: p.BackupEligible,
			BackupState:    p.BackupState,
		},
		Authenticator: webauthn.Authenticator{
			AAGUID:    p.AAGUID,
			SignCount: uint32(p.SignCount),
		},
	}
}

func (p passkeyRow) proto() *chatv1.PasskeyInfo {
	info := &chatv1.PasskeyInfo{
		Id:             p.ID,
		Name:           p.Name,
		Transports:     p.Transports,
		BackupEligible: p.BackupEligible,
		BackupState:    p.BackupState,
		CreatedAt:      timestamppb.New(p.CreatedAt),
	}
	if p.LastUsedAt != nil {
		info.LastUsedAt = timestamppb.New(*p.LastUsedAt)
	}
	return info
}

func (s *Service) loadPasskeys(ctx context.Context, userID string) ([]passkeyRow, error) {
	rows, err := s.st.DB().Query(ctx, `SELECT `+passkeyColumns+` FROM passkeys WHERE user_id = $1 ORDER BY created_at ASC`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []passkeyRow
	for rows.Next() {
		p, err := scanPasskey(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Service) loadWAUser(ctx context.Context, userID string) (*waUser, []passkeyRow, error) {
	var u waUser
	err := s.st.DB().QueryRow(ctx, `SELECT id, handle, display_name FROM users WHERE id = $1`, userID).Scan(&u.id, &u.handle, &u.displayName)
	if store.IsNoRows(err) {
		return nil, nil, errCeremonyNotFound
	}
	if err != nil {
		return nil, nil, err
	}
	rows, err := s.loadPasskeys(ctx, userID)
	if err != nil {
		return nil, nil, err
	}
	for _, p := range rows {
		u.creds = append(u.creds, p.credential())
	}
	return &u, rows, nil
}

func jsonRequestBody(raw string) *http.Request {
	r, _ := http.NewRequest(http.MethodPost, "http://localhost/", strings.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	return r
}

func (s *Service) BeginPasskeyRegistration(ctx context.Context, req *connect.Request[chatv1.BeginPasskeyRegistrationRequest]) (*connect.Response[chatv1.BeginPasskeyRegistrationResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	name := strings.TrimSpace(req.Msg.Name)
	if name == "" {
		name = "Passkey"
	}
	if len([]rune(name)) > 64 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_name", "passkey name too long")
	}
	user, existing, err := s.loadWAUser(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if len(existing) >= maxPasskeysPerUser {
		return nil, httpx.Error(connect.CodeResourceExhausted, "passkey_limit_reached", "maximum passkeys reached")
	}
	exclude := make([]protocol.CredentialDescriptor, 0, len(existing))
	for _, pk := range existing {
		exclude = append(exclude, protocol.CredentialDescriptor{
			Type:         protocol.PublicKeyCredentialType,
			CredentialID: pk.CredentialID,
			Transport:    pk.credential().Transport,
		})
	}
	creation, session, err := s.wa.BeginRegistration(user,
		webauthn.WithAuthenticatorSelection(protocol.AuthenticatorSelection{
			ResidentKey:      protocol.ResidentKeyRequirementPreferred,
			UserVerification: protocol.VerificationRequired,
		}),
		webauthn.WithExclusions(exclude),
		webauthn.WithConveyancePreference(protocol.PreferNoAttestation),
	)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to begin passkey registration")
	}
	session.Expires = s.now().Add(passkeyCeremonyTTL)
	optionsJSON, err := json.Marshal(creation.Response)
	if err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode passkey options")
	}
	token, expires, err := s.putCeremony(ctx, ceremonyKindPasskeyReg, p.UserID, p.SessionID, map[string]any{
		"session": session,
		"name":    name,
	}, passkeyCeremonyTTL)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.BeginPasskeyRegistrationResponse{
		CeremonyId:           token,
		PublicKeyOptionsJson: string(optionsJSON),
		ExpiresAt:            timestamppb.New(expires),
	}), nil
}

func (s *Service) FinishPasskeyRegistration(ctx context.Context, req *connect.Request[chatv1.FinishPasskeyRegistrationRequest]) (*connect.Response[chatv1.PasskeyInfo], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Msg.CeremonyId) == "" || strings.TrimSpace(req.Msg.CredentialJson) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_credential", "ceremony_id and credential_json are required")
	}
	c, err := s.takeCeremony(ctx, ceremonyKindPasskeyReg, req.Msg.CeremonyId)
	if errors.Is(err, errCeremonyNotFound) || errors.Is(err, errCeremonyExpired) {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "passkey ceremony expired")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if c.UserID != p.UserID || c.SessionID != p.SessionID {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "passkey ceremony expired")
	}
	var payload struct {
		Session webauthn.SessionData `json:"session"`
		Name    string               `json:"name"`
	}
	if err := decodeCeremonyPayload(c, &payload); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt passkey ceremony")
	}
	user, existing, err := s.loadWAUser(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if len(existing) >= maxPasskeysPerUser {
		return nil, httpx.Error(connect.CodeResourceExhausted, "passkey_limit_reached", "maximum passkeys reached")
	}
	cred, err := s.wa.FinishRegistration(user, payload.Session, jsonRequestBody(req.Msg.CredentialJson))
	if err != nil {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_credential", "passkey verification failed")
	}
	if len(cred.ID) == 0 || len(cred.ID) > 1024 {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_credential", "invalid credential id")
	}
	name := strings.TrimSpace(req.Msg.Name)
	if name == "" {
		name = payload.Name
	}
	if name == "" {
		name = "Passkey"
	}
	if len([]rune(name)) > 64 {
		name = string([]rune(name)[:64])
	}
	transports := make([]string, 0, len(cred.Transport))
	for _, t := range cred.Transport {
		transports = append(transports, string(t))
	}
	now := s.now()
	id := newUUIDv7()
	var aaguid any
	if len(cred.Authenticator.AAGUID) > 0 {
		aaguid = cred.Authenticator.AAGUID
	}
	tag, err := s.st.DB().Exec(ctx, `
		INSERT INTO passkeys (id, user_id, credential_id, public_key, sign_count, transports, aaguid,
		                      backup_eligible, backup_state, name, created_at, last_used_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
		ON CONFLICT (credential_id) DO NOTHING`,
		id, p.UserID, cred.ID, cred.PublicKey, int64(cred.Authenticator.SignCount), transports, aaguid,
		cred.Flags.BackupEligible, cred.Flags.BackupState, name, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if tag.RowsAffected() == 0 {
		return nil, httpx.Error(connect.CodeAlreadyExists, "passkey_exists", "passkey already registered")
	}
	row, err := scanPasskey(s.st.DB().QueryRow(ctx, `SELECT `+passkeyColumns+` FROM passkeys WHERE id = $1`, id))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.recordAudit(ctx, p.UserID, p.SessionID, "passkey_registered")
	s.sendSecurityNotice(ctx, p.UserID, "passkey added")
	return connect.NewResponse(row.proto()), nil
}

func (s *Service) BeginPasskeyAssertion(ctx context.Context, req *connect.Request[chatv1.BeginPasskeyAssertionRequest]) (*connect.Response[chatv1.BeginPasskeyAssertionResponse], error) {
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
	switch req.Msg.Purpose {
	case chatv1.PasskeyPurpose_PASSKEY_PURPOSE_LOGIN:
		assertion, session, err := s.wa.BeginDiscoverableLogin(webauthn.WithUserVerification(protocol.VerificationRequired))
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to begin passkey login")
		}
		session.Expires = s.now().Add(passkeyCeremonyTTL)
		optionsJSON, err := json.Marshal(assertion.Response)
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode passkey options")
		}
		token, expires, err := s.putCeremony(ctx, ceremonyKindPasskeyLogin, "", "", map[string]any{
			"session":     session,
			"device_id":   deviceID,
			"device_name": deviceName,
		}, passkeyCeremonyTTL)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		return connect.NewResponse(&chatv1.BeginPasskeyAssertionResponse{
			CeremonyId:           token,
			PublicKeyOptionsJson: string(optionsJSON),
			ExpiresAt:            timestamppb.New(expires),
		}), nil
	case chatv1.PasskeyPurpose_PASSKEY_PURPOSE_STEP_UP:
		p, ok := PrincipalFromContext(ctx)
		if !ok {
			var authErr error
			p, authErr = s.authenticateHeader(ctx, req.Header())
			if authErr != nil {
				return nil, authErr
			}
		}
		user, existing, err := s.loadWAUser(ctx, p.UserID)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if len(existing) == 0 {
			return nil, httpx.Error(connect.CodeFailedPrecondition, "no_passkey", "no passkey registered")
		}
		assertion, session, err := s.wa.BeginLogin(user, webauthn.WithUserVerification(protocol.VerificationRequired))
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to begin passkey step-up")
		}
		session.Expires = s.now().Add(passkeyCeremonyTTL)
		optionsJSON, err := json.Marshal(assertion.Response)
		if err != nil {
			return nil, httpx.Error(connect.CodeInternal, "internal", "failed to encode passkey options")
		}
		token, expires, err := s.putCeremony(ctx, ceremonyKindPasskeyStepUp, p.UserID, p.SessionID, map[string]any{
			"session": session,
		}, passkeyCeremonyTTL)
		if err != nil {
			return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		return connect.NewResponse(&chatv1.BeginPasskeyAssertionResponse{
			CeremonyId:           token,
			PublicKeyOptionsJson: string(optionsJSON),
			ExpiresAt:            timestamppb.New(expires),
		}), nil
	default:
		return nil, httpx.Error(connect.CodeInvalidArgument, "unsupported_value", "unsupported passkey purpose")
	}
}

func (s *Service) FinishPasskeyAssertion(ctx context.Context, req *connect.Request[chatv1.FinishPasskeyAssertionRequest]) (*connect.Response[chatv1.PasskeyAssertionResult], error) {
	if strings.TrimSpace(req.Msg.CeremonyId) == "" || strings.TrimSpace(req.Msg.CredentialJson) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_credential", "ceremony_id and credential_json are required")
	}
	// Step-up ceremonies require an authenticated caller bound to the ceremony.
	if req.Header().Get("Authorization") != "" {
		p, aerr := s.authenticateHeader(ctx, req.Header())
		if aerr != nil {
			return nil, aerr
		}
		if c, err := s.takeCeremony(ctx, ceremonyKindPasskeyStepUp, req.Msg.CeremonyId); err == nil {
			return s.finishPasskeyStepUp(ctx, p, c, req.Msg.CredentialJson)
		}
	}
	c, err := s.takeCeremony(ctx, ceremonyKindPasskeyLogin, req.Msg.CeremonyId)
	if errors.Is(err, errCeremonyNotFound) || errors.Is(err, errCeremonyExpired) {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "passkey ceremony expired")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return s.finishPasskeyLogin(ctx, c, req.Msg.CredentialJson)
}

func (s *Service) finishPasskeyLogin(ctx context.Context, c ceremony, credentialJSON string) (*connect.Response[chatv1.PasskeyAssertionResult], error) {
	var payload struct {
		Session    webauthn.SessionData `json:"session"`
		DeviceID   string               `json:"device_id"`
		DeviceName string               `json:"device_name"`
	}
	if err := decodeCeremonyPayload(c, &payload); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt passkey ceremony")
	}
	var ownerID string
	handler := func(rawID, userHandle []byte) (webauthn.User, error) {
		var uid string
		if err := s.st.DB().QueryRow(ctx, `SELECT user_id FROM passkeys WHERE credential_id = $1`, rawID).Scan(&uid); err != nil {
			return nil, err
		}
		u, _, err := s.loadWAUser(ctx, uid)
		if err != nil {
			return nil, err
		}
		ownerID = uid
		return u, nil
	}
	_, cred, err := s.wa.FinishPasskeyLogin(handler, payload.Session, jsonRequestBody(credentialJSON))
	if err != nil || ownerID == "" {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "passkey verification failed")
	}
	if !cred.Flags.UserVerified {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "user verification required")
	}
	pk, err := scanPasskey(s.st.DB().QueryRow(ctx, `SELECT `+passkeyColumns+` FROM passkeys WHERE credential_id = $1`, cred.ID))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "passkey verification failed")
	}
	now := s.now()
	newCount := int64(cred.Authenticator.SignCount)
	if cred.Authenticator.CloneWarning || (pk.SignCount > 0 && newCount > 0 && newCount <= pk.SignCount) {
		_, _ = s.st.DB().Exec(ctx, `UPDATE passkeys SET cloned_warning_at = $2 WHERE id = $1`, pk.ID, now)
		s.recordAudit(ctx, pk.UserID, "", "passkey_counter_invalid")
		return nil, httpx.Error(connect.CodeUnauthenticated, "passkey_counter_invalid", "passkey counter rejected")
	}
	if _, err := s.st.DB().Exec(ctx, `
		UPDATE passkeys SET sign_count = $2, last_used_at = $3, backup_eligible = $4, backup_state = $5
		WHERE id = $1`, pk.ID, maxInt64(newCount, pk.SignCount), now, cred.Flags.BackupEligible, cred.Flags.BackupState); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	deviceID := payload.DeviceID
	if deviceID == "" {
		deviceID = "web"
	}
	token, sessionID, expiresAt, err := s.createSession(ctx, tx, pk.UserID, deviceID, payload.DeviceName, chatv1.AuthMethod_AUTH_METHOD_PASSKEY, true, now)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, session_id, event, created_at) VALUES ($1, $2, $3, 'login_passkey', $4)`,
		newUUIDv7(), pk.UserID, sessionID, now); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	result, err := s.grant(ctx, pk.UserID, token, sessionID, expiresAt, chatv1.AuthMethod_AUTH_METHOD_PASSKEY, true)
	if err != nil {
		return nil, err
	}
	return connect.NewResponse(&chatv1.PasskeyAssertionResult{Outcome: &chatv1.PasskeyAssertionResult_Auth{Auth: result}}), nil
}

func (s *Service) finishPasskeyStepUp(ctx context.Context, p Principal, c ceremony, credentialJSON string) (*connect.Response[chatv1.PasskeyAssertionResult], error) {
	if c.UserID != p.UserID || c.SessionID != p.SessionID {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "ceremony_expired", "passkey ceremony expired")
	}
	var payload struct {
		Session webauthn.SessionData `json:"session"`
	}
	if err := decodeCeremonyPayload(c, &payload); err != nil {
		return nil, httpx.Error(connect.CodeInternal, "internal", "corrupt passkey ceremony")
	}
	user, _, err := s.loadWAUser(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	cred, err := s.wa.FinishLogin(user, payload.Session, jsonRequestBody(credentialJSON))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "passkey verification failed")
	}
	if !cred.Flags.UserVerified {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "user verification required")
	}
	pk, err := scanPasskey(s.st.DB().QueryRow(ctx, `SELECT `+passkeyColumns+` FROM passkeys WHERE credential_id = $1 AND user_id = $2`, cred.ID, p.UserID))
	if err != nil {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "passkey verification failed")
	}
	now := s.now()
	newCount := int64(cred.Authenticator.SignCount)
	if cred.Authenticator.CloneWarning || (pk.SignCount > 0 && newCount > 0 && newCount <= pk.SignCount) {
		_, _ = s.st.DB().Exec(ctx, `UPDATE passkeys SET cloned_warning_at = $2 WHERE id = $1`, pk.ID, now)
		return nil, httpx.Error(connect.CodeUnauthenticated, "passkey_counter_invalid", "passkey counter rejected")
	}
	if _, err := s.st.DB().Exec(ctx, `
		UPDATE passkeys SET sign_count = $2, last_used_at = $3, backup_eligible = $4, backup_state = $5
		WHERE id = $1`, pk.ID, maxInt64(newCount, pk.SignCount), now, cred.Flags.BackupEligible, cred.Flags.BackupState); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	expires, err := s.touchStepUp(ctx, p.SessionID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return connect.NewResponse(&chatv1.PasskeyAssertionResult{Outcome: &chatv1.PasskeyAssertionResult_StepUp{
		StepUp: &chatv1.StepUpGrant{StepUpExpiresAt: timestamppb.New(expires)},
	}}), nil
}

func (s *Service) ListPasskeys(ctx context.Context, _ *connect.Request[chatv1.ListPasskeysRequest]) (*connect.Response[chatv1.ListPasskeysResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	rows, err := s.loadPasskeys(ctx, p.UserID)
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	resp := &chatv1.ListPasskeysResponse{}
	for _, r := range rows {
		resp.Passkeys = append(resp.Passkeys, r.proto())
	}
	return connect.NewResponse(resp), nil
}

func (s *Service) DeletePasskey(ctx context.Context, req *connect.Request[chatv1.DeletePasskeyRequest]) (*connect.Response[chatv1.DeletePasskeyResponse], error) {
	p, ok := PrincipalFromContext(ctx)
	if !ok {
		return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "unauthenticated")
	}
	if err := s.requireStepUp(p); err != nil {
		return nil, err
	}
	if strings.TrimSpace(req.Msg.PasskeyId) == "" {
		return nil, httpx.Error(connect.CodeInvalidArgument, "invalid_id", "passkey_id is required")
	}
	pk, err := scanPasskey(s.st.DB().QueryRow(ctx, `SELECT `+passkeyColumns+` FROM passkeys WHERE id = $1 AND user_id = $2`, req.Msg.PasskeyId, p.UserID))
	if store.IsNoRows(err) {
		return nil, httpx.Error(connect.CodeNotFound, "passkey_not_found", "passkey not found")
	}
	if err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	var factors int
	if err := s.st.DB().QueryRow(ctx, `
		SELECT (SELECT count(*) FROM password_credentials WHERE user_id = $1)
		     + (SELECT count(*) FROM passkeys WHERE user_id = $1)
		     + (SELECT count(*) FROM identities WHERE user_id = $1)`, p.UserID).Scan(&factors); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if factors <= 1 {
		return nil, httpx.Error(connect.CodeFailedPrecondition, "last_auth_method", "cannot remove the last login method")
	}
	if _, err := s.st.DB().Exec(ctx, `DELETE FROM passkeys WHERE id = $1 AND user_id = $2`, pk.ID, p.UserID); err != nil {
		return nil, httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	s.recordAudit(ctx, p.UserID, p.SessionID, "passkey_deleted")
	s.sendSecurityNotice(ctx, p.UserID, "passkey removed")
	return connect.NewResponse(&chatv1.DeletePasskeyResponse{}), nil
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
