package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
	"example.com/chat/internal/store"
)

const (
	oidcProviderDev       = "dev"
	oidcStateTTL          = 10 * time.Minute
	oidcAuthCodeTTL       = 60 * time.Second
	oidcLinkTicketTTL     = 5 * time.Minute
	ceremonyKindOIDCLink  = "oidc_link_ticket"
	ceremonyKindOIDCState = "oidc_state"
	ceremonyKindOIDCDevCd = "oidc_dev_code"
)

type oidcProvider struct {
	ID          string
	DisplayName string
}

type oidcClaims struct {
	Subject       string `json:"sub"`
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
}

type oidcStatePayload struct {
	Provider     string `json:"provider"`
	Nonce        string `json:"nonce"`
	CodeVerifier string `json:"code_verifier"`
	Intent       string `json:"intent"`
	Channel      string `json:"channel"`
	RedirectURI  string `json:"redirect_uri"`
	LinkUserID   string `json:"link_user_id,omitempty"`
	LinkSession  string `json:"link_session,omitempty"`
}

type oidcAuthCodePayload struct {
	UserID        string `json:"user_id"`
	Provider      string `json:"provider"`
	Subject       string `json:"subject"`
	EmailVerified bool   `json:"email_verified"`
}

type oidcLinkTicketPayload struct {
	UserID      string `json:"user_id"`
	SessionID   string `json:"session_id"`
	Provider    string `json:"provider"`
	RedirectURI string `json:"redirect_uri"`
}

func (s *Service) devOIDCEnabled() bool {
	return s.cfg != nil && (s.cfg.IsDevelopment() || s.cfg.Env == "")
}

func (s *Service) oidcProviders() []oidcProvider {
	var out []oidcProvider
	if s.devOIDCEnabled() {
		out = append(out, oidcProvider{ID: oidcProviderDev, DisplayName: "Dev SSO"})
	}
	return out
}

func (s *Service) findOIDCProvider(id string) (oidcProvider, bool) {
	for _, p := range s.oidcProviders() {
		if p.ID == id {
			return p, true
		}
	}
	return oidcProvider{}, false
}

func (s *Service) ListOidcProviders(_ context.Context, _ *connect.Request[chatv1.ListOidcProvidersRequest]) (*connect.Response[chatv1.ListOidcProvidersResponse], error) {
	resp := &chatv1.ListOidcProvidersResponse{}
	for _, p := range s.oidcProviders() {
		resp.Providers = append(resp.Providers, &chatv1.OidcProviderInfo{Id: p.ID, DisplayName: p.DisplayName})
	}
	return connect.NewResponse(resp), nil
}

// validateRedirectURI accepts same-origin app callback paths (default /auth/callback)
// and native loopback http://127.0.0.1:<port>/callback (or localhost).
func (s *Service) validateRedirectURI(raw string, linkIntent bool) (string, string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		if linkIntent {
			return strings.TrimRight(s.cfg.AppPublicURL, "/") + "/settings/security", "web", nil
		}
		return strings.TrimRight(s.cfg.AppPublicURL, "/") + "/auth/callback", "web", nil
	}
	if strings.HasPrefix(raw, "/") && !strings.HasPrefix(raw, "//") {
		return strings.TrimRight(s.cfg.AppPublicURL, "/") + raw, "web", nil
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "http" || u.Host == "" {
		return "", "", errors.New("invalid redirect_uri")
	}
	if u.Fragment != "" || u.User != nil || !strings.HasPrefix(u.Path, "/") || strings.HasPrefix(u.Path, "//") {
		return "", "", errors.New("invalid redirect_uri")
	}
	// Same-origin app URL (web).
	if app, perr := url.Parse(s.cfg.AppPublicURL); perr == nil && app.Scheme == u.Scheme && app.Host == u.Host {
		return raw, "web", nil
	}
	host, _, splitErr := net.SplitHostPort(u.Host)
	if splitErr != nil {
		host = u.Host
	}
	if host != "127.0.0.1" && host != "localhost" && host != "::1" {
		return "", "", errors.New("redirect_uri not allowlisted")
	}
	if u.Path != "/callback" {
		return "", "", errors.New("invalid redirect_uri")
	}
	return raw, "native", nil
}

func randomOIDCToken(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func pkceChallenge(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func (s *Service) oidcCallbackURL(provider string) string {
	return strings.TrimRight(s.cfg.PublicBaseURL, "/") + "/auth/oidc/" + provider + "/callback"
}

func (s *Service) RegisterHTTP(mux *http.ServeMux) {
	mux.HandleFunc("GET /auth/oidc/{provider}/start", s.handleOIDCStart)
	mux.HandleFunc("GET /auth/oidc/dev/authorize", s.handleOIDCDevAuthorize)
	mux.HandleFunc("GET /auth/oidc/{provider}/callback", s.handleOIDCCallback)
}

func (s *Service) handleOIDCStart(w http.ResponseWriter, r *http.Request) {
	providerID := r.PathValue("provider")
	if _, ok := s.findOIDCProvider(providerID); !ok {
		http.Error(w, "unknown provider", http.StatusNotFound)
		return
	}
	intent := strings.TrimSpace(r.URL.Query().Get("intent"))
	if intent == "" {
		intent = "login"
	}
	if intent != "login" && intent != "link" {
		http.Error(w, "invalid intent", http.StatusBadRequest)
		return
	}
	redirect, channel, err := s.validateRedirectURI(r.URL.Query().Get("redirect_uri"), intent == "link")
	if err != nil {
		http.Error(w, "invalid redirect_uri", http.StatusBadRequest)
		return
	}
	state, err := randomOIDCToken(32)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	nonce, err := randomOIDCToken(32)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	verifier, err := randomOIDCToken(48)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	payload := oidcStatePayload{
		Provider:     providerID,
		Nonce:        nonce,
		CodeVerifier: verifier,
		Intent:       intent,
		Channel:      channel,
		RedirectURI:  redirect,
	}
	if intent == "link" {
		ticket := strings.TrimSpace(r.URL.Query().Get("link_ticket"))
		if ticket == "" {
			http.Error(w, "link ticket required", http.StatusForbidden)
			return
		}
		tc, err := s.takeCeremony(r.Context(), ceremonyKindOIDCLink, ticket)
		if err != nil {
			http.Error(w, "invalid link ticket", http.StatusForbidden)
			return
		}
		var tp oidcLinkTicketPayload
		if err := decodeCeremonyPayload(tc, &tp); err != nil || tp.Provider != providerID || tp.UserID == "" {
			http.Error(w, "invalid link ticket", http.StatusForbidden)
			return
		}
		payload.LinkUserID = tp.UserID
		payload.LinkSession = tp.SessionID
		if strings.TrimSpace(r.URL.Query().Get("redirect_uri")) == "" && tp.RedirectURI != "" {
			payload.RedirectURI = tp.RedirectURI
		}
	}
	// Store ceremony keyed by state so the callback can consume it once.
	if _, err := s.putCeremonyWithToken(r.Context(), ceremonyKindOIDCState, state, payload.LinkUserID, payload.LinkSession, payload, oidcStateTTL); err != nil {
		http.Error(w, "storage unavailable", http.StatusServiceUnavailable)
		return
	}
	secure := strings.HasPrefix(strings.ToLower(s.cfg.PublicBaseURL), "https://")
	cookie := &http.Cookie{
		Name:     "chat_oidc_state",
		Value:    state,
		Path:     "/auth/oidc",
		MaxAge:   int(oidcStateTTL / time.Second),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   secure,
	}
	http.SetCookie(w, cookie)
	// Dev provider: redirect to the built-in OIDC authorize endpoint.
	params := url.Values{
		"state":          []string{state},
		"nonce":          []string{nonce},
		"code_challenge": []string{pkceChallenge(verifier)},
		"redirect_uri":   []string{s.oidcCallbackURL(providerID)},
	}
	if providerID == oidcProviderDev {
		if hint := strings.TrimSpace(r.URL.Query().Get("email")); hint != "" {
			if norm, ok := validEmail(hint); ok {
				params.Set("email", norm)
			}
		}
	}
	authorize := strings.TrimRight(s.cfg.PublicBaseURL, "/") + "/auth/oidc/" + providerID + "/authorize?" + params.Encode()
	_ = channel
	http.Redirect(w, r, authorize, http.StatusFound)
}

// handleOIDCDevAuthorize is the built-in development IdP authorization endpoint.
// It auto-authenticates a fixed dev identity and issues a one-time code.
func (s *Service) handleOIDCDevAuthorize(w http.ResponseWriter, r *http.Request) {
	if !s.devOIDCEnabled() {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	q := r.URL.Query()
	state := q.Get("state")
	codeChallenge := q.Get("code_challenge")
	redirectURI := q.Get("redirect_uri")
	if state == "" || codeChallenge == "" || redirectURI == "" {
		http.Error(w, "missing parameters", http.StatusBadRequest)
		return
	}
	// Only redirect back to our own callback.
	if redirectURI != s.oidcCallbackURL(oidcProviderDev) {
		http.Error(w, "invalid redirect_uri", http.StatusBadRequest)
		return
	}
	// Default dev identity is fixed; an allowlisted email query hint selects a
	// deterministic test identity for that email.
	claims := oidcClaims{Subject: "dev-user", Email: "dev@example.com", EmailVerified: true, Name: "Dev User"}
	if hint, ok := validEmail(q.Get("email")); ok && hint != "dev@example.com" {
		name := strings.SplitN(hint, "@", 2)[0]
		claims = oidcClaims{Subject: "dev:" + hint, Email: hint, EmailVerified: true, Name: name}
	}
	code, err := randomOIDCToken(32)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	if _, err := s.putCeremonyWithToken(r.Context(), ceremonyKindOIDCDevCd, code, "", "", map[string]any{
		"state":          state,
		"code_challenge": codeChallenge,
		"claims":         claims,
	}, oidcStateTTL); err != nil {
		http.Error(w, "storage unavailable", http.StatusServiceUnavailable)
		return
	}
	http.Redirect(w, r, redirectURI+"?"+url.Values{"code": []string{code}, "state": []string{state}}.Encode(), http.StatusFound)
}

func oidcRedirectWith(base, fragmentOrQuery string, query bool) string {
	if query {
		sep := "?"
		if strings.Contains(base, "?") {
			sep = "&"
		}
		return base + sep + fragmentOrQuery
	}
	return base + "#" + fragmentOrQuery
}

func (s *Service) handleOIDCCallback(w http.ResponseWriter, r *http.Request) {
	providerID := r.PathValue("provider")
	if _, ok := s.findOIDCProvider(providerID); !ok {
		http.Error(w, "unknown provider", http.StatusNotFound)
		return
	}
	q := r.URL.Query()
	state := q.Get("state")
	fallback := strings.TrimRight(s.cfg.AppPublicURL, "/") + "/auth/callback"
	fail := func() {
		http.Redirect(w, r, fallback+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
	}
	cookie, err := r.Cookie("chat_oidc_state")
	if err != nil || state == "" || subtle.ConstantTimeCompare([]byte(cookie.Value), []byte(state)) != 1 {
		fail()
		return
	}
	// Consume the state ceremony atomically.
	sc, err := s.takeCeremony(r.Context(), ceremonyKindOIDCState, state)
	if err != nil {
		fail()
		return
	}
	var sp oidcStatePayload
	if err := decodeCeremonyPayload(sc, &sp); err != nil || sp.Provider != providerID {
		fail()
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "chat_oidc_state", Value: "", Path: "/auth/oidc", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	if q.Get("error") != "" || q.Get("code") == "" {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	isNative := sp.Channel == "native"
	// Dev provider: validate the one-time dev code against PKCE and state.
	if providerID != oidcProviderDev {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	dc, err := s.takeCeremony(r.Context(), ceremonyKindOIDCDevCd, q.Get("code"))
	if err != nil {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	var dp struct {
		State         string     `json:"state"`
		CodeChallenge string     `json:"code_challenge"`
		Claims        oidcClaims `json:"claims"`
	}
	if err := decodeCeremonyPayload(dc, &dp); err != nil || dp.State != state || dp.CodeChallenge != pkceChallenge(sp.CodeVerifier) {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	claims := dp.Claims
	if claims.Subject == "" {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	ctx := r.Context()
	if sp.Intent == "link" {
		if err := s.linkOIDCIdentity(ctx, sp.LinkUserID, providerID, claims); err != nil {
			http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
			return
		}
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"linked": []string{"ok"}}.Encode(), http.StatusFound)
		return
	}
	userID, err := s.resolveOIDCUser(ctx, providerID, claims)
	if err != nil {
		reason := "oidc_failed"
		var apiErr *connect.Error
		if errors.As(err, &apiErr) {
			if info, ok := apiErrorInfo(err); ok && info.Reason != "" {
				reason = info.Reason
			}
		}
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{reason}}.Encode(), http.StatusFound)
		return
	}
	rawToken, _, terr := newRawToken("cta_")
	if terr != nil {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	if _, err := s.putCeremonyWithToken(ctx, ceremonyKindAuthCd, rawToken, userID, "", oidcAuthCodePayload{
		UserID:        userID,
		Provider:      providerID,
		Subject:       claims.Subject,
		EmailVerified: claims.EmailVerified,
	}, oidcAuthCodeTTL); err != nil {
		http.Redirect(w, r, sp.RedirectURI+"#"+url.Values{"error": []string{"oidc_failed"}}.Encode(), http.StatusFound)
		return
	}
	http.Redirect(w, r, oidcRedirectWith(sp.RedirectURI, url.Values{"code": []string{rawToken}}.Encode(), isNative), http.StatusFound)
}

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
