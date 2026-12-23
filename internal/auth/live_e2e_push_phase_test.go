// live_e2e_push_phase_test.go owns the live end-to-end phase for push token
// registration and idempotent unregistration.
package auth

import (
	"testing"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhasePush(t *testing.T, c *liveE2EClients, tokA string) {
	t.Helper()
	ctx, pushC, uniq := c.ctx, c.pushC, c.uniq
	withAuth := withLiveAuth
	var err error
	// --- Push tokens ---
	pushReq := connect.NewRequest(&chatv1.RegisterPushTokenRequest{Platform: chatv1.PushPlatform_PUSH_PLATFORM_IOS, Token: "live-token-" + uniq, DeviceId: "device-1"})
	withAuth(tokA, pushReq)
	if _, err := pushC.RegisterPushToken(ctx, pushReq); err != nil {
		t.Fatalf("RegisterPushToken: %v", err)
	}
	if _, err := pushC.RegisterPushToken(ctx, pushReq); err != nil {
		t.Fatalf("RegisterPushToken upsert: %v", err)
	}
	badPush := connect.NewRequest(&chatv1.RegisterPushTokenRequest{Platform: chatv1.PushPlatform_PUSH_PLATFORM_UNSPECIFIED, Token: "x"})
	withAuth(tokA, badPush)
	_, err = pushC.RegisterPushToken(ctx, badPush)
	requireReason(t, err, connect.CodeInvalidArgument, "unsupported_value")
	unreg := connect.NewRequest(&chatv1.UnregisterPushTokenRequest{Token: "live-token-" + uniq})
	withAuth(tokA, unreg)
	if _, err := pushC.UnregisterPushToken(ctx, unreg); err != nil {
		t.Fatalf("UnregisterPushToken: %v", err)
	}
	if _, err := pushC.UnregisterPushToken(ctx, unreg); err != nil {
		t.Fatalf("UnregisterPushToken idempotent: %v", err)
	}
}
