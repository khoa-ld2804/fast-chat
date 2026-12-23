// oidc.go owns OIDC provider configuration, flow payload types, provider
// discovery helpers, and the ListOidcProviders RPC. HTTP endpoints live in
// oidc_http.go, account linking in oidc_accounts.go, and RPC handlers in
// oidc_rpc.go.
package auth

import (
	"context"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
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
