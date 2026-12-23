// service_sessions.go owns session lifecycle helpers (user loading, session
// creation, grants, revocation events) and the SessionService RPC handlers.
package auth

import (
	"context"
	"fmt"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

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
