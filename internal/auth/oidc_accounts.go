// oidc_accounts.go owns OIDC identity provisioning and account linking:
// deriving handles, resolving or creating users from claims, and linking
// provider identities to existing accounts.
package auth

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

func apiErrorInfo(err error) (*chatv1.ErrorInfo, bool) {
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		return nil, false
	}
	for _, d := range cerr.Details() {
		msg, verr := d.Value()
		if verr != nil {
			continue
		}
		if info, ok := msg.(*chatv1.ErrorInfo); ok {
			return info, true
		}
	}
	return nil, false
}

var oidcHandleRe = regexp.MustCompile(`[^a-z0-9_]`)

func deriveOIDCHandle(email string) string {
	local := email
	if at := strings.IndexByte(email, '@'); at > 0 {
		local = email[:at]
	}
	local = oidcHandleRe.ReplaceAllString(strings.ToLower(local), "_")
	local = strings.Trim(local, "_")
	if len(local) > 28 {
		local = local[:28]
	}
	if len(local) < 3 {
		local = "user_" + strings.TrimLeft(local, "_")
	}
	if len(local) < 3 {
		local = "user"
	}
	return local
}

func (s *Service) linkOIDCIdentity(ctx context.Context, userID, provider string, claims oidcClaims) error {
	if userID == "" {
		return httpx.Error(connect.CodeUnauthenticated, "invalid_grant", "missing link user")
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var existingUser string
	err = tx.QueryRow(ctx, `SELECT user_id FROM identities WHERE provider = $1 AND subject = $2`, provider, claims.Subject).Scan(&existingUser)
	if err == nil {
		if existingUser != userID {
			return httpx.Error(connect.CodeAlreadyExists, "identity_linked_elsewhere", "identity is linked to another account")
		}
	} else if !store.IsNoRows(err) {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	} else {
		now := s.now()
		if _, err := tx.Exec(ctx, `
			INSERT INTO identities (provider, subject, user_id, email, email_verified, display_name, created_at, updated_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $7)`,
			provider, claims.Subject, userID, claims.Email, claims.EmailVerified, claims.Name, now); err != nil {
			return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO auth_audit (id, user_id, event, created_at) VALUES ($1, $2, 'oidc_linked', $3)`,
			newUUIDv7(), userID, now); err != nil {
			return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return nil
}

func (s *Service) resolveOIDCUser(ctx context.Context, provider string, claims oidcClaims) (string, error) {
	email := strings.ToLower(strings.TrimSpace(claims.Email))
	if email != "" {
		if norm, ok := validEmail(email); ok {
			email = norm
		} else {
			email = ""
		}
	}
	tx, err := s.st.DB().Begin(ctx)
	if err != nil {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	now := s.now()
	var userID string
	err = tx.QueryRow(ctx, `SELECT user_id FROM identities WHERE provider = $1 AND subject = $2`, provider, claims.Subject).Scan(&userID)
	if err == nil {
		// Refresh email/name snapshot when verified.
		if claims.EmailVerified {
			if _, err := tx.Exec(ctx, `
				UPDATE identities SET email = $3, email_verified = true, display_name = $4, updated_at = $5
				WHERE provider = $1 AND subject = $2`, provider, claims.Subject, email, claims.Name, now); err != nil {
				return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
		}
		return userID, nil
	}
	if !store.IsNoRows(err) {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if email == "" {
		return "", httpx.Error(connect.CodeInvalidArgument, "oidc_email_missing", "provider did not supply a valid email")
	}
	var existingID string
	var verifiedAt *time.Time
	err = tx.QueryRow(ctx, `SELECT id, email_verified_at FROM users WHERE lower(email) = $1`, email).Scan(&existingID, &verifiedAt)
	if err == nil {
		if !claims.EmailVerified || verifiedAt == nil {
			return "", httpx.Error(connect.CodeFailedPrecondition, "oidc_link_required", "sign in and link this provider from settings")
		}
		userID = existingID
	} else if store.IsNoRows(err) {
		displayName := strings.TrimSpace(claims.Name)
		if displayName == "" {
			displayName = deriveOIDCHandle(email)
		}
		if n := len([]rune(displayName)); n > 64 {
			displayName = string([]rune(displayName)[:64])
		}
		base := deriveOIDCHandle(email)
		handle := base
		var verified any
		if claims.EmailVerified {
			verified = now
		}
		for attempt := 0; attempt < 20; attempt++ {
			userID = newUUIDv7()
			_, ierr := tx.Exec(ctx, `
				INSERT INTO users (id, handle, display_name, email, email_verified_at, created_at, updated_at)
				VALUES ($1, $2, $3, $4, $5, $6, $6)`,
				userID, handle, displayName, email, verified, now)
			if ierr == nil {
				break
			}
			if !isUniqueViolation(ierr) {
				return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
			}
			suffix, rerr := randomOIDCToken(3)
			if rerr != nil {
				return "", httpx.Error(connect.CodeInternal, "internal", "failed to derive handle")
			}
			suffix = oidcHandleRe.ReplaceAllString(strings.ToLower(suffix), "x")
			if len(suffix) > 6 {
				suffix = suffix[:6]
			}
			handle = base
			if len(handle) > 32-len(suffix)-1 {
				handle = handle[:32-len(suffix)-1]
			}
			handle = handle + "_" + suffix
			userID = ""
		}
		if userID == "" {
			return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "could not allocate handle")
		}
	} else {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO identities (provider, subject, user_id, email, email_verified, display_name, created_at, updated_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
		ON CONFLICT (provider, subject) DO NOTHING`,
		provider, claims.Subject, userID, email, claims.EmailVerified, claims.Name, now); err != nil {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if _, err := tx.Exec(ctx, `
		INSERT INTO auth_audit (id, user_id, event, created_at) VALUES ($1, $2, 'oidc_login', $3)`,
		newUUIDv7(), userID, now); err != nil {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	if err := tx.Commit(ctx); err != nil {
		return "", httpx.Error(connect.CodeUnavailable, "storage_unavailable", "storage unavailable")
	}
	return userID, nil
}

func isUniqueViolation(err error) bool {
	// pgconn.PgError code 23505; avoid importing pgconn by checking message fallback.
	return strings.Contains(err.Error(), "duplicate key value violates unique constraint") ||
		strings.Contains(err.Error(), "SQLSTATE 23505")
}
