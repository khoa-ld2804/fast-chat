// live_e2e_test.go owns the TestLiveE2E entrypoint and wires the shared client
// fixture to independent end-to-end phases in sibling live_e2e_*_test.go files.
package auth

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
)

// TestLiveE2E exercises real auth/room/message/push flows against a running core
// and Mailpit. Enable with LIVE_CORE_URL=http://127.0.0.1:58080 (Mailpit defaults
// to http://127.0.0.1:58025, override with LIVE_MAILPIT_URL).
func TestLiveE2E(t *testing.T) {
	base := os.Getenv("LIVE_CORE_URL")
	if base == "" {
		t.Skip("LIVE_CORE_URL not set")
	}
	mailpit := os.Getenv("LIVE_MAILPIT_URL")
	if mailpit == "" {
		mailpit = "http://127.0.0.1:58025"
	}
	httpClient := &http.Client{Timeout: 15 * time.Second}
	c := &liveE2EClients{
		base:    base,
		mailpit: mailpit,
		uniq:    fmt.Sprintf("%d", time.Now().UnixNano()%1_000_000_000),
		ctx:     context.Background(),
		authC:   chatv1connect.NewAuthServiceClient(httpClient, base),
		sessC:   chatv1connect.NewSessionServiceClient(httpClient, base),
		roomC:   chatv1connect.NewRoomServiceClient(httpClient, base),
		msgC:    chatv1connect.NewMessageServiceClient(httpClient, base),
		forumC:  chatv1connect.NewForumServiceClient(httpClient, base),
		docC:    chatv1connect.NewDocumentServiceClient(httpClient, base),
		pushC:   chatv1connect.NewPushServiceClient(httpClient, base),
	}

	// --- OIDC providers ---
	providers, err := c.authC.ListOidcProviders(c.ctx, connect.NewRequest(&chatv1.ListOidcProvidersRequest{}))
	if err != nil {
		t.Fatalf("ListOidcProviders: %v", err)
	}
	if len(providers.Msg.Providers) == 0 || providers.Msg.Providers[0].Id != "dev" {
		t.Fatalf("expected dev OIDC provider, got %v", providers.Msg.Providers)
	}

	tokA, emailA, passA, newPassA, userAID := liveE2EPhaseAuthLifecycle(t, c)
	liveE2EPhasePreferences(t, c, tokA)
	tokA = liveE2EPhaseMFA(t, c, tokA, emailA, newPassA)
	liveE2EPhasePasskeys(t, c, tokA, emailA, userAID)
	liveE2EPhaseOIDC(t, c, tokA)
	tokB, userBID := liveE2EPhaseSecondUser(t, c, passA, userAID)
	roomGID := liveE2EPhaseRooms(t, c, tokA, tokB, userAID, userBID)
	liveE2EPhaseSeededDemo(t, c, tokA)
	liveE2EPhaseContent(t, c, tokA, tokB, userBID, roomGID)
	liveE2EPhasePush(t, c, tokA)
}
