package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"time"

	"connectrpc.com/connect"
	"github.com/jackc/pgx/v5"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	TokenPrefix   = "ct1_"
	sessionTTL    = 30 * 24 * time.Hour
	sessionAbsCap = 90 * 24 * time.Hour
	refreshGrace  = 60 * time.Second
	maxActiveSess = 10
)

var (
	ErrInvalidToken   = errors.New("invalid token")
	ErrSessionExpired = errors.New("session expired")
	ErrSessionRevoked = errors.New("session revoked")
)

type principalKey struct{}

// Principal is the authenticated caller derived from an opaque bearer token.
type Principal struct {
	SessionID   string
	UserID      string
	TokenHash   []byte
	CreatedAt   time.Time
	StepUpAt    *time.Time
	AuthMethod  chatv1.AuthMethod
	MFAVerified bool
}

// WithPrincipal attaches p to ctx for handlers and in-process tests.
func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, principalKey{}, p)
}

// PrincipalFromContext returns the authenticated caller.
func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(principalKey{}).(Principal)
	return p, ok
}

// Authenticator validates opaque session tokens against Postgres truth.
type Authenticator struct {
	st       *store.Store
	now      func() time.Time
	updateMu chan struct{}
}

// NewAuthenticator creates an Authenticator backed by st.
func NewAuthenticator(st *store.Store) *Authenticator {
	return &Authenticator{st: st, now: time.Now, updateMu: make(chan struct{}, 1)}
}

// NewToken returns a fresh opaque session token (ct1_ + 43 base64url chars) and
// its SHA-256 token hash.
func NewToken() (token string, hash []byte, err error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", nil, fmt.Errorf("generate token: %w", err)
	}
	token = TokenPrefix + base64.RawURLEncoding.EncodeToString(raw)
	return token, HashToken(token), nil
}

// HashToken returns the SHA-256 digest of a raw token (what Postgres stores).
func HashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// TokenFromHeader extracts the token from "Authorization: Bearer ct1_...".
func TokenFromHeader(header string) (string, bool) {
	const prefix = "Bearer "
	if len(header) <= len(prefix) || !strings.EqualFold(header[:len(prefix)], prefix) {
		return "", false
	}
	token := strings.TrimSpace(header[len(prefix):])
	if !strings.HasPrefix(token, TokenPrefix) {
		return "", false
	}
	return token, true
}

// Authenticate resolves a raw token to its session. Tokens rotated within the
// 60s refresh grace still resolve via previous_token_hash.
func (a *Authenticator) Authenticate(ctx context.Context, token string) (Principal, error) {
	if !strings.HasPrefix(token, TokenPrefix) {
		return Principal{}, ErrInvalidToken
	}
	hash := HashToken(token)
	now := a.now()

	var (
		p                                Principal
		emailMethod                      int16
		stepUpAt                         *time.Time
		createdAt, expiresAt, lastUsedAt time.Time
		revokedAt                        *time.Time
		prevHash                         []byte
		prevValidUntil                   *time.Time
	)
	err := a.st.DB().QueryRow(ctx, `
		SELECT id, user_id, auth_method, mfa_verified, step_up_at, created_at, expires_at,
		       last_used_at, revoked_at, previous_token_hash, previous_token_valid_until
		FROM sessions
		WHERE token_hash = $1 OR previous_token_hash = $1
		LIMIT 1`, hash).Scan(
		&p.SessionID, &p.UserID, &emailMethod, &p.MFAVerified, &stepUpAt,
		&createdAt, &expiresAt, &lastUsedAt, &revokedAt, &prevHash, &prevValidUntil,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Principal{}, ErrInvalidToken
	}
	if err != nil {
		return Principal{}, fmt.Errorf("lookup session: %w", err)
	}
	if revokedAt != nil {
		return Principal{}, ErrSessionRevoked
	}
	if now.After(expiresAt) || !now.Before(createdAt.Add(sessionAbsCap)) {
		return Principal{}, ErrSessionExpired
	}
	// A match on the previous hash is only valid during the grace window.
	if string(prevHash) == string(hash) && (prevValidUntil == nil || now.After(*prevValidUntil)) {
		return Principal{}, ErrInvalidToken
	}

	p.TokenHash = hash
	p.CreatedAt = createdAt
	p.StepUpAt = stepUpAt
	p.AuthMethod = chatv1.AuthMethod(emailMethod)

	// Best-effort last_used_at refresh; skip if another verification is updating.
	select {
	case a.updateMu <- struct{}{}:
		go func() {
			defer func() { <-a.updateMu }()
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_, _ = a.st.DB().Exec(ctx, `UPDATE sessions SET last_used_at = now() WHERE id = $1 AND revoked_at IS NULL`, p.SessionID)
		}()
	default:
	}
	return p, nil
}

func authError(err error) error {
	switch {
	case errors.Is(err, ErrInvalidToken):
		return httpx.Error(connect.CodeUnauthenticated, "invalid_token", "invalid or missing session token")
	case errors.Is(err, ErrSessionExpired):
		return httpx.Error(connect.CodeUnauthenticated, "session_expired", "session expired")
	case errors.Is(err, ErrSessionRevoked):
		return httpx.Error(connect.CodeUnauthenticated, "session_revoked", "session revoked")
	default:
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
}

// publicProcedures are the only RPCs callable without a session token.
var publicProcedures = map[string]struct{}{
	chatv1connect.AuthServiceRegisterEmailProcedure:           {},
	chatv1connect.AuthServiceLoginEmailProcedure:              {},
	chatv1connect.AuthServiceVerifyEmailProcedure:             {},
	chatv1connect.AuthServiceResendVerificationEmailProcedure: {},
	chatv1connect.AuthServiceRequestPasswordResetProcedure:    {},
	chatv1connect.AuthServiceResetPasswordProcedure:           {},
	chatv1connect.AuthServiceBeginPasskeyAssertionProcedure:   {},
	chatv1connect.AuthServiceFinishPasskeyAssertionProcedure:  {},
	chatv1connect.AuthServiceListOidcProvidersProcedure:       {},
	chatv1connect.AuthServiceExchangeAuthCodeProcedure:        {},
	chatv1connect.AuthServiceCompleteMfaProcedure:             {},
}

// Interceptor enforces bearer session auth and injects Principal into context.
func (a *Authenticator) Interceptor() connect.UnaryInterceptorFunc {
	return func(next connect.UnaryFunc) connect.UnaryFunc {
		return func(ctx context.Context, req connect.AnyRequest) (connect.AnyResponse, error) {
			if _, public := publicProcedures[req.Spec().Procedure]; public {
				return next(ctx, req)
			}
			token, ok := TokenFromHeader(req.Header().Get("Authorization"))
			if !ok {
				return nil, httpx.Error(connect.CodeUnauthenticated, "invalid_token", "missing or malformed bearer token")
			}
			p, err := a.Authenticate(ctx, token)
			if err != nil {
				return nil, authError(err)
			}
			return next(WithPrincipal(ctx, p), req)
		}
	}
}
