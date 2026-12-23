// live_e2e_oidc_phases_test.go owns the live end-to-end phase for OIDC identity
// linking, unlinking, dev login, and last-auth-method protection.
package auth

import (
	"strings"
	"testing"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhaseOIDC(t *testing.T, c *liveE2EClients, tokA string) {
	t.Helper()
	ctx, authC, base, uniq := c.ctx, c.authC, c.base, c.uniq
	withAuth := withLiveAuth
	// --- OIDC link flow (begin -> start -> callback -> linked=ok), then unlink ---
	linkReq := connect.NewRequest(&chatv1.BeginOidcLinkRequest{ProviderId: "dev"})
	withAuth(tokA, linkReq)
	linkResp, err := authC.BeginOidcLink(ctx, linkReq)
	if err != nil || !strings.Contains(linkResp.Msg.StartUrl, "/auth/oidc/dev/start") {
		t.Fatalf("BeginOidcLink: %v %v", linkResp, err)
	}
	linkStart := linkResp.Msg.StartUrl + "&email=live_link_" + uniq + "@example.com"
	finalLink := followNoRedirect(t, linkStart)
	if !strings.Contains(finalLink, "#linked=ok") {
		t.Fatalf("OIDC link final redirect = %q", finalLink)
	}
	linkIdentsReq := connect.NewRequest(&chatv1.ListIdentitiesRequest{})
	withAuth(tokA, linkIdentsReq)
	linkIdents, err := authC.ListIdentities(ctx, linkIdentsReq)
	if err != nil || len(linkIdents.Msg.Identities) != 1 || linkIdents.Msg.Identities[0].Provider != "dev" {
		t.Fatalf("ListIdentities after link: %v %v", linkIdents, err)
	}
	unlinkA := connect.NewRequest(&chatv1.UnlinkOidcIdentityRequest{ProviderId: "dev"})
	withAuth(tokA, unlinkA)
	if _, err := authC.UnlinkOidcIdentity(ctx, unlinkA); err != nil {
		t.Fatalf("UnlinkOidcIdentity: %v", err)
	}

	// --- OIDC dev login flow ---
	oidcSession := oidcDevLogin(t, base, authC)
	if oidcSession.User.Email != "dev@example.com" || oidcSession.AuthMethod != chatv1.AuthMethod_AUTH_METHOD_OIDC {
		t.Fatalf("unexpected OIDC session: %v", oidcSession)
	}
	identReq := connect.NewRequest(&chatv1.ListIdentitiesRequest{})
	withAuth(oidcSession.Token, identReq)
	idents, err := authC.ListIdentities(ctx, identReq)
	if err != nil || len(idents.Msg.Identities) != 1 || idents.Msg.Identities[0].Provider != "dev" {
		t.Fatalf("ListIdentities: %v %v", idents, err)
	}
	// OIDC-only account cannot unlink its only login method.
	unlinkReq := connect.NewRequest(&chatv1.UnlinkOidcIdentityRequest{ProviderId: "dev"})
	withAuth(oidcSession.Token, unlinkReq)
	_, err = authC.UnlinkOidcIdentity(ctx, unlinkReq)
	requireReason(t, err, connect.CodeFailedPrecondition, "last_auth_method")
}
