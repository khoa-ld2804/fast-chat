// live_e2e_account_phases_test.go owns live end-to-end phases for email
// registration, verification, password reset, and the second-user resend
// verification flow.
package auth

import (
	"strings"
	"testing"

	"connectrpc.com/connect"
	"github.com/google/uuid"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhaseAuthLifecycle(t *testing.T, c *liveE2EClients) (string, string, string, string, string) {
	t.Helper()
	ctx, authC, sessC, mailpit, uniq := c.ctx, c.authC, c.sessC, c.mailpit, c.uniq
	var err error
	// --- Register, email verification via Mailpit, login ---
	emailA := "live_a_" + uniq + "@example.com"
	passA := "correct-horse-battery-staple"
	handleA := "live_a_" + uniq
	regReq := connect.NewRequest(&chatv1.RegisterEmailRequest{Email: emailA, Password: passA, Handle: handleA, DisplayName: "Live A"})
	if _, err := authC.RegisterEmail(ctx, regReq); err != nil {
		t.Fatalf("RegisterEmail: %v", err)
	}
	// Unverified login blocked after valid password.
	loginReq := connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: passA, DeviceId: "web", DeviceName: "Browser"})
	_, err = authC.LoginEmail(ctx, loginReq)
	if err == nil {
		t.Fatal("expected email_not_verified")
	}
	info := requireReason(t, err, connect.CodeFailedPrecondition, "email_not_verified")
	if info.Action != "verify_email" {
		t.Fatalf("email_not_verified action = %q", info.Action)
	}
	verifyLink := waitMailLink(t, mailpit, emailA, "Verify your Chat email")
	verifyToken := extractHashParam(t, verifyLink, "token")
	if _, err := authC.VerifyEmail(ctx, connect.NewRequest(&chatv1.VerifyEmailRequest{Token: verifyToken})); err != nil {
		t.Fatalf("VerifyEmail: %v", err)
	}
	// Reusing verification token fails generically.
	_, err = authC.VerifyEmail(ctx, connect.NewRequest(&chatv1.VerifyEmailRequest{Token: verifyToken}))
	requireReason(t, err, connect.CodeInvalidArgument, "invalid_token")

	loginResp, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: passA, DeviceId: "web", DeviceName: "Browser"}))
	if err != nil {
		t.Fatalf("LoginEmail: %v", err)
	}
	sessionA := loginResp.Msg.GetSession()
	if sessionA == nil || sessionA.Token == "" || !sessionA.EmailVerified || sessionA.MfaVerified {
		t.Fatalf("unexpected login session: %v", loginResp.Msg)
	}
	if sessionA.StepUpExpiresAt == nil {
		t.Fatal("expected step_up_expires_at on fresh login")
	}
	userAID := sessionA.User.Id
	tokA := sessionA.Token

	// --- Password reset via Mailpit ---
	if _, err := authC.RequestPasswordReset(ctx, connect.NewRequest(&chatv1.RequestPasswordResetRequest{Email: emailA})); err != nil {
		t.Fatalf("RequestPasswordReset: %v", err)
	}
	resetLink := waitMailLink(t, mailpit, emailA, "Reset your Chat password")
	resetToken := extractHashParam(t, resetLink, "token")
	if !strings.HasPrefix(resetToken, "ctp1_") {
		t.Fatalf("reset token %q must use canonical ctp1_ prefix", resetToken)
	}
	newPassA := "a-new-correct-horse-battery"
	if _, err := authC.ResetPassword(ctx, connect.NewRequest(&chatv1.ResetPasswordRequest{Token: resetToken, NewPassword: newPassA})); err != nil {
		t.Fatalf("ResetPassword: %v", err)
	}
	// Reuse reset token fails.
	_, err = authC.ResetPassword(ctx, connect.NewRequest(&chatv1.ResetPasswordRequest{Token: resetToken, NewPassword: "another-password-123"}))
	requireReason(t, err, connect.CodeInvalidArgument, "invalid_token")
	// Old session revoked.
	getMeReq := connect.NewRequest(&chatv1.GetMeRequest{})
	getMeReq.Header().Set("Authorization", "Bearer "+tokA)
	_, err = sessC.GetMe(ctx, getMeReq)
	requireReason(t, err, connect.CodeUnauthenticated, "session_revoked")
	// Old password rejected, new password works.
	_, err = authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: passA, DeviceId: "web"}))
	requireReason(t, err, connect.CodeUnauthenticated, "invalid_credentials")
	loginResp, err = authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: newPassA, DeviceId: "web", DeviceName: "Browser"}))
	if err != nil {
		t.Fatalf("LoginEmail(new pass): %v", err)
	}
	tokA = loginResp.Msg.GetSession().Token
	return tokA, emailA, passA, newPassA, userAID
}

func liveE2EPhaseSecondUser(t *testing.T, c *liveE2EClients, passA, userAID string) (string, string) {
	t.Helper()
	ctx, authC, mailpit, uniq := c.ctx, c.authC, c.mailpit, c.uniq
	var err error
	// --- Second user: resend verification flow ---
	emailB := "live_b_" + uniq + "@example.com"
	handleB := "live_b_" + uniq
	if _, err := authC.RegisterEmail(ctx, connect.NewRequest(&chatv1.RegisterEmailRequest{Email: emailB, Password: passA, Handle: handleB})); err != nil {
		t.Fatalf("RegisterEmail B: %v", err)
	}
	if _, err := authC.ResendVerificationEmail(ctx, connect.NewRequest(&chatv1.ResendVerificationEmailRequest{Email: emailB})); err != nil {
		t.Fatalf("ResendVerificationEmail: %v", err)
	}
	// Unknown email stays generic success.
	if _, err := authC.ResendVerificationEmail(ctx, connect.NewRequest(&chatv1.ResendVerificationEmailRequest{Email: "nobody_" + uniq + "@example.com"})); err != nil {
		t.Fatalf("Resend unknown: %v", err)
	}
	verifyLinkB := waitMailLink(t, mailpit, emailB, "Verify your Chat email")
	// The newest email must contain a fresh token (first one invalidated).
	if _, err := authC.VerifyEmail(ctx, connect.NewRequest(&chatv1.VerifyEmailRequest{Token: extractHashParam(t, verifyLinkB, "token")})); err != nil {
		t.Fatalf("VerifyEmail B: %v", err)
	}
	loginB, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailB, Password: passA, DeviceId: "web"}))
	if err != nil {
		t.Fatalf("Login B: %v", err)
	}
	tokB := loginB.Msg.GetSession().Token
	userBID := loginB.Msg.GetSession().User.Id
	if uuid.Validate(userAID) != nil || uuid.Validate(userBID) != nil {
		t.Fatalf("new user ids must be UUIDs: %q %q", userAID, userBID)
	}
	return tokB, userBID
}
