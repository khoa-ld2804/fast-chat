// live_e2e_assertions_test.go owns shared test assertions (Connect error
// reasons, MFA method mapping) and UUIDv7 fixture generation for live tests.
package auth

import (
	"errors"
	"testing"

	"connectrpc.com/connect"
	"github.com/google/uuid"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func mustMfaMethod(s string) int32 {
	if s == "recovery_code" {
		return int32(chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE)
	}
	return int32(chatv1.MfaMethod_MFA_METHOD_TOTP)
}

func requireReason(t *testing.T, err error, code connect.Code, reason string) *chatv1.ErrorInfo {
	t.Helper()
	if err == nil {
		t.Fatalf("expected error %v/%s, got nil", code, reason)
	}
	var cerr *connect.Error
	if !errors.As(err, &cerr) {
		t.Fatalf("expected connect error, got %T: %v", err, err)
	}
	if cerr.Code() != code {
		t.Fatalf("code = %v, want %v (err=%v)", cerr.Code(), code, err)
	}
	for _, d := range cerr.Details() {
		msg, verr := d.Value()
		if verr != nil {
			continue
		}
		if info, ok := msg.(*chatv1.ErrorInfo); ok {
			if info.Reason == reason {
				return info
			}
			t.Fatalf("reason = %q, want %q", info.Reason, reason)
		}
	}
	t.Fatalf("missing ErrorInfo detail; err=%v", err)
	return nil
}

func newUUIDv7Test(t *testing.T) string {
	t.Helper()
	id, err := uuid.NewV7()
	if err != nil {
		t.Fatalf("uuid v7: %v", err)
	}
	return id.String()
}
