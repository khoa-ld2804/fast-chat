// oidc_http.go owns the browser-facing OIDC HTTP endpoints: redirect URI
// validation, start/authorize/callback handlers, PKCE helpers, and route wiring.
package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"connectrpc.com/connect"
)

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
