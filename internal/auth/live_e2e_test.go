package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"
	"github.com/google/uuid"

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
	authC := chatv1connect.NewAuthServiceClient(httpClient, base)
	sessC := chatv1connect.NewSessionServiceClient(httpClient, base)
	roomC := chatv1connect.NewRoomServiceClient(httpClient, base)
	msgC := chatv1connect.NewMessageServiceClient(httpClient, base)
	forumC := chatv1connect.NewForumServiceClient(httpClient, base)
	docC := chatv1connect.NewDocumentServiceClient(httpClient, base)
	pushC := chatv1connect.NewPushServiceClient(httpClient, base)
	ctx := context.Background()
	uniq := fmt.Sprintf("%d", time.Now().UnixNano()%1_000_000_000)

	withAuth := func(tok string, req interface{ Header() http.Header }) {
		req.Header().Set("Authorization", "Bearer "+tok)
	}

	// --- OIDC providers ---
	providers, err := authC.ListOidcProviders(ctx, connect.NewRequest(&chatv1.ListOidcProvidersRequest{}))
	if err != nil {
		t.Fatalf("ListOidcProviders: %v", err)
	}
	if len(providers.Msg.Providers) == 0 || providers.Msg.Providers[0].Id != "dev" {
		t.Fatalf("expected dev OIDC provider, got %v", providers.Msg.Providers)
	}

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

	// --- Preferences: versions, conflict current_revision, idempotent replay ---
	prefReq := connect.NewRequest(&chatv1.GetPreferencesRequest{})
	prefReq.Header().Set("Authorization", "Bearer "+tokA)
	prefs, err := sessC.GetPreferences(ctx, prefReq)
	if err != nil {
		t.Fatalf("GetPreferences: %v", err)
	}
	if prefs.Msg.Version != 0 || prefs.Msg.Appearance.Palette != "discord" {
		t.Fatalf("unexpected default prefs: %v", prefs.Msg)
	}
	appearance := &chatv1.AppearancePreferences{
		Palette: "discord", ThemeMode: "dark", Radius: "soft", TextDensity: 100,
		MessageLayout: "bubbles", BubbleStyleMine: "solid", BubbleStyleOther: "solid",
		FontSizeMessage: 13.5, FontSizeUi: 13.5, Language: "en", SendMode: "enter",
		ShowTimestamps: true,
	}
	upd := func(app *chatv1.AppearancePreferences, ver uint64, id string) (*connect.Response[chatv1.UserPreferences], error) {
		req := connect.NewRequest(&chatv1.UpdatePreferencesRequest{Appearance: app, ExpectedVersion: ver, ClientRequestId: id})
		req.Header().Set("Authorization", "Bearer "+tokA)
		return sessC.UpdatePreferences(ctx, req)
	}
	up1, err := upd(appearance, 0, "pref-live-1")
	if err != nil {
		t.Fatalf("UpdatePreferences create: %v", err)
	}
	if up1.Msg.Version != 1 {
		t.Fatalf("version = %d, want 1", up1.Msg.Version)
	}
	// Replay same id+payload returns stored result unchanged.
	upReplay, err := upd(appearance, 0, "pref-live-1")
	if err != nil || upReplay.Msg.Version != 1 {
		t.Fatalf("replay: %v %v", upReplay, err)
	}
	// Same key + different payload at expected version -> already_exists.
	changed := &chatv1.AppearancePreferences{
		Palette: "slack", ThemeMode: "dark", Radius: "soft", TextDensity: 100,
		MessageLayout: "bubbles", BubbleStyleMine: "solid", BubbleStyleOther: "solid",
		FontSizeMessage: 13.5, FontSizeUi: 13.5, Language: "en", SendMode: "enter",
		ShowTimestamps: true,
	}
	_, err = upd(changed, 0, "pref-live-1")
	requireReason(t, err, connect.CodeAlreadyExists, "idempotency_key_reuse")
	// Stale version -> failed_precondition with current_revision.
	_, err = upd(changed, 0, "pref-live-2")
	info = requireReason(t, err, connect.CodeFailedPrecondition, "preference_version_conflict")
	if info.CurrentRevision != 1 || info.Field != "expected_version" {
		t.Fatalf("conflict info = %v", info)
	}
	up2, err := upd(changed, 1, "pref-live-3")
	if err != nil || up2.Msg.Version != 2 || up2.Msg.Appearance.Palette != "slack" {
		t.Fatalf("update v2: %v %v", up2, err)
	}
	bad := &chatv1.AppearancePreferences{
		Palette: "bogus", ThemeMode: "dark", Radius: "soft", TextDensity: 100,
		MessageLayout: "bubbles", BubbleStyleMine: "solid", BubbleStyleOther: "solid",
		FontSizeMessage: 13.5, FontSizeUi: 13.5, Language: "en", SendMode: "enter",
	}
	_, err = upd(bad, 2, "pref-live-4")
	info = requireReason(t, err, connect.CodeInvalidArgument, "invalid_preferences")
	if info.Field != "palette" {
		t.Fatalf("invalid prefs field = %q", info.Field)
	}

	// --- MFA/TOTP enrollment, challenge, recovery codes, step-up, disable ---
	beginReq := connect.NewRequest(&chatv1.BeginTotpEnrollmentRequest{})
	withAuth(tokA, beginReq)
	beginResp, err := authC.BeginTotpEnrollment(ctx, beginReq)
	if err != nil {
		t.Fatalf("BeginTotpEnrollment: %v", err)
	}
	if beginResp.Msg.SecretBase32 == "" || !strings.HasPrefix(beginResp.Msg.OtpauthUri, "otpauth://totp/") {
		t.Fatalf("bad enrollment: %v", beginResp.Msg)
	}
	secretBytes, err := decodeTOTPSecret(beginResp.Msg.SecretBase32)
	if err != nil {
		t.Fatalf("decode secret: %v", err)
	}
	baseStep := totpCounterAt(time.Now())
	confirmReq := connect.NewRequest(&chatv1.ConfirmTotpEnrollmentRequest{
		CeremonyId: beginResp.Msg.CeremonyId,
		Code:       hotp(secretBytes, uint64(baseStep)),
	})
	withAuth(tokA, confirmReq)
	confirmResp, err := authC.ConfirmTotpEnrollment(ctx, confirmReq)
	if err != nil {
		t.Fatalf("ConfirmTotpEnrollment: %v", err)
	}
	if len(confirmResp.Msg.RecoveryCodes) != 10 {
		t.Fatalf("recovery codes = %d", len(confirmResp.Msg.RecoveryCodes))
	}
	codes := confirmResp.Msg.RecoveryCodes
	statusReq := connect.NewRequest(&chatv1.GetMfaStatusRequest{})
	withAuth(tokA, statusReq)
	status, err := authC.GetMfaStatus(ctx, statusReq)
	if err != nil || !status.Msg.TotpEnabled || status.Msg.RecoveryCodesRemaining != 10 {
		t.Fatalf("GetMfaStatus: %v %v", status, err)
	}

	// Password login now returns an MFA challenge.
	mfaLogin, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: newPassA, DeviceId: "web"}))
	if err != nil || mfaLogin.Msg.GetMfa() == nil {
		t.Fatalf("expected MFA challenge: %v %v", mfaLogin, err)
	}
	challenge := mfaLogin.Msg.GetMfa()
	// Complete with TOTP using the next step (step > last_used_step).
	completeMFA := func(chal, method, code string) (*connect.Response[chatv1.AuthResult], error) {
		return authC.CompleteMfa(ctx, connect.NewRequest(&chatv1.CompleteMfaRequest{ChallengeToken: chal, Method: chatv1.MfaMethod(mustMfaMethod(method)), Code: code}))
	}
	var mfaSession *chatv1.SessionGrant
	for _, step := range []int64{baseStep + 1, baseStep + 2} {
		resp, err := completeMFA(challenge.ChallengeToken, "totp", hotp(secretBytes, uint64(step)))
		if err == nil {
			mfaSession = resp.Msg.GetSession()
			break
		}
		if !strings.Contains(err.Error(), "invalid_code") {
			t.Fatalf("CompleteMfa: %v", err)
		}
	}
	if mfaSession == nil || !mfaSession.MfaVerified || mfaSession.Token == "" {
		t.Fatal("CompleteMfa TOTP did not return session")
	}
	tokMFA := mfaSession.Token

	// Challenge with recovery code, then replay same recovery code fails.
	chal2, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: newPassA, DeviceId: "web"}))
	if err != nil || chal2.Msg.GetMfa() == nil {
		t.Fatalf("login challenge 2: %v %v", chal2, err)
	}
	recResp, err := completeMFA(chal2.Msg.GetMfa().ChallengeToken, "recovery_code", codes[0])
	if err != nil || recResp.Msg.GetSession() == nil {
		t.Fatalf("CompleteMfa recovery: %v %v", recResp, err)
	}
	tokRec := recResp.Msg.GetSession().Token
	chal3, _ := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: newPassA, DeviceId: "web"}))
	_, err = completeMFA(chal3.Msg.GetMfa().ChallengeToken, "recovery_code", codes[0])
	requireReason(t, err, connect.CodeInvalidArgument, "invalid_code")

	// StepUp with recovery code.
	stepReq := connect.NewRequest(&chatv1.StepUpRequest{Proof: &chatv1.StepUpRequest_RecoveryCode{RecoveryCode: &chatv1.RecoveryCodeProof{Code: codes[1]}}})
	withAuth(tokRec, stepReq)
	if _, err := authC.StepUp(ctx, stepReq); err != nil {
		t.Fatalf("StepUp recovery: %v", err)
	}
	// Regenerate recovery codes.
	regenReq := connect.NewRequest(&chatv1.RegenerateRecoveryCodesRequest{Method: chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE, Code: codes[2]})
	withAuth(tokRec, regenReq)
	regen, err := authC.RegenerateRecoveryCodes(ctx, regenReq)
	if err != nil || len(regen.Msg.RecoveryCodes) != 10 {
		t.Fatalf("RegenerateRecoveryCodes: %v %v", regen, err)
	}
	newCodes := regen.Msg.RecoveryCodes
	// Disable TOTP with a regenerated recovery code.
	disableReq := connect.NewRequest(&chatv1.DisableTotpRequest{Method: chatv1.MfaMethod_MFA_METHOD_RECOVERY_CODE, Code: newCodes[0]})
	withAuth(tokRec, disableReq)
	if _, err := authC.DisableTotp(ctx, disableReq); err != nil {
		t.Fatalf("DisableTotp: %v", err)
	}
	statusReq2 := connect.NewRequest(&chatv1.GetMfaStatusRequest{})
	withAuth(tokRec, statusReq2)
	status2, err := authC.GetMfaStatus(ctx, statusReq2)
	if err != nil || status2.Msg.TotpEnabled {
		t.Fatalf("GetMfaStatus after disable: %v %v", status2, err)
	}
	_ = tokMFA
	// Password login returns a session again.
	plainLogin, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: emailA, Password: newPassA, DeviceId: "web", DeviceName: "Browser"}))
	if err != nil || plainLogin.Msg.GetSession() == nil {
		t.Fatalf("plain login after disable: %v %v", plainLogin, err)
	}
	tokA = plainLogin.Msg.GetSession().Token

	// --- Passkey begin (and finish if WebAuthn helper succeeds) ---
	pkBeginReq := connect.NewRequest(&chatv1.BeginPasskeyRegistrationRequest{Name: "Test Key"})
	withAuth(tokA, pkBeginReq)
	pkBegin, err := authC.BeginPasskeyRegistration(ctx, pkBeginReq)
	if err != nil {
		t.Fatalf("BeginPasskeyRegistration: %v", err)
	}
	if pkBegin.Msg.PublicKeyOptionsJson == "" || pkBegin.Msg.CeremonyId == "" {
		t.Fatal("empty passkey options")
	}
	credJSON, err := makeSoftwareAttestation(pkBegin.Msg.PublicKeyOptionsJson, userAID, emailA, "Live A")
	if err != nil {
		t.Fatalf("software authenticator: %v", err)
	}
	pkFinishReq := connect.NewRequest(&chatv1.FinishPasskeyRegistrationRequest{CeremonyId: pkBegin.Msg.CeremonyId, CredentialJson: credJSON, Name: "Test Key"})
	withAuth(tokA, pkFinishReq)
	pkInfo, err := authC.FinishPasskeyRegistration(ctx, pkFinishReq)
	if err != nil {
		t.Fatalf("FinishPasskeyRegistration: %v", err)
	}
	if pkInfo.Msg.Id == "" {
		t.Fatal("empty passkey id")
	}
	// Passkey login (discoverable assertion).
	pkLoginReq := connect.NewRequest(&chatv1.BeginPasskeyAssertionRequest{Purpose: chatv1.PasskeyPurpose_PASSKEY_PURPOSE_LOGIN, DeviceId: "web", DeviceName: "Passkey Browser"})
	pkAssertBegin, err := authC.BeginPasskeyAssertion(ctx, pkLoginReq)
	if err != nil {
		t.Fatalf("BeginPasskeyAssertion: %v", err)
	}
	assertJSON, err := makeSoftwareAssertion(pkAssertBegin.Msg.PublicKeyOptionsJson, credJSON, "")
	if err != nil {
		t.Fatalf("software assertion: %v", err)
	}
	pkFinishAssert, err := authC.FinishPasskeyAssertion(ctx, connect.NewRequest(&chatv1.FinishPasskeyAssertionRequest{
		CeremonyId: pkAssertBegin.Msg.CeremonyId, CredentialJson: assertJSON,
	}))
	if err != nil {
		t.Fatalf("FinishPasskeyAssertion login: %v", err)
	}
	if pkFinishAssert.Msg.GetAuth().GetSession() == nil || !pkFinishAssert.Msg.GetAuth().GetSession().MfaVerified {
		t.Fatalf("passkey login result: %v", pkFinishAssert.Msg)
	}
	// Passkey step-up assertion.
	pkStepBeginReq := connect.NewRequest(&chatv1.BeginPasskeyAssertionRequest{Purpose: chatv1.PasskeyPurpose_PASSKEY_PURPOSE_STEP_UP})
	withAuth(pkFinishAssert.Msg.GetAuth().GetSession().Token, pkStepBeginReq)
	pkStepBegin, err := authC.BeginPasskeyAssertion(ctx, pkStepBeginReq)
	if err != nil {
		t.Fatalf("BeginPasskeyAssertion step-up: %v", err)
	}
	stepAssertJSON, err := makeSoftwareAssertion(pkStepBegin.Msg.PublicKeyOptionsJson, credJSON, "")
	if err != nil {
		t.Fatalf("software step-up assertion: %v", err)
	}
	pkStepFinishReq := connect.NewRequest(&chatv1.FinishPasskeyAssertionRequest{
		CeremonyId: pkStepBegin.Msg.CeremonyId, CredentialJson: stepAssertJSON,
	})
	withAuth(pkFinishAssert.Msg.GetAuth().GetSession().Token, pkStepFinishReq)
	pkStepFinish, err := authC.FinishPasskeyAssertion(ctx, pkStepFinishReq)
	if err != nil || pkStepFinish.Msg.GetStepUp().GetStepUpExpiresAt() == nil {
		t.Fatalf("FinishPasskeyAssertion step-up: %v %v", pkStepFinish, err)
	}
	// List and delete passkey (needs step-up; login via passkey is fresh).
	pkSessTok := pkFinishAssert.Msg.GetAuth().GetSession().Token
	listPkReq := connect.NewRequest(&chatv1.ListPasskeysRequest{})
	withAuth(pkSessTok, listPkReq)
	pks, err := authC.ListPasskeys(ctx, listPkReq)
	if err != nil || len(pks.Msg.Passkeys) != 1 {
		t.Fatalf("ListPasskeys: %v %v", pks, err)
	}
	delPkReq := connect.NewRequest(&chatv1.DeletePasskeyRequest{PasskeyId: pkInfo.Msg.Id})
	withAuth(pkSessTok, delPkReq)
	if _, err := authC.DeletePasskey(ctx, delPkReq); err != nil {
		t.Fatalf("DeletePasskey: %v", err)
	}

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

	// --- Rooms: CreateRoom/JoinRoom/LeaveRoom, DM dedupe, idempotency ---
	createReq := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Live Group", Topic: "testing",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createReq)
	roomG, err := roomC.CreateRoom(ctx, createReq)
	if err != nil {
		t.Fatalf("CreateRoom GROUP: %v", err)
	}
	if uuid.Validate(roomG.Msg.Id) != nil || len(roomG.Msg.Id) != 36 || roomG.Msg.OwnerId != userAID {
		t.Fatalf("bad created room: %v", roomG.Msg)
	}
	createReplay := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Live Group", Topic: "testing",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createReplay)
	roomG2, err := roomC.CreateRoom(ctx, createReplay)
	if err != nil || roomG2.Msg.Id != roomG.Msg.Id {
		t.Fatalf("CreateRoom replay: %v %v", roomG2, err)
	}
	createConflict := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Different Name",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createConflict)
	_, err = roomC.CreateRoom(ctx, createConflict)
	requireReason(t, err, connect.CodeAlreadyExists, "idempotency_key_reuse")

	// User B sees the room.
	listReq := connect.NewRequest(&chatv1.ListRoomsRequest{})
	withAuth(tokB, listReq)
	roomsB, err := roomC.ListRooms(ctx, listReq)
	if err != nil {
		t.Fatalf("ListRooms B: %v", err)
	}
	found := false
	for _, r := range roomsB.Msg.Rooms {
		if r.Id == roomG.Msg.Id {
			found = true
		}
	}
	if !found {
		t.Fatal("user B does not see created room")
	}
	// Leave and rejoin; owner transfer on owner leave.
	leaveB := connect.NewRequest(&chatv1.LeaveRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, leaveB)
	if _, err := roomC.LeaveRoom(ctx, leaveB); err != nil {
		t.Fatalf("LeaveRoom B: %v", err)
	}
	getRoomB := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, getRoomB)
	_, err = roomC.GetRoom(ctx, getRoomB)
	requireReason(t, err, connect.CodeNotFound, "room_not_found")
	joinB := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, joinB)
	joinMember, err := roomC.JoinRoom(ctx, joinB)
	if err != nil || joinMember.Msg.Role != chatv1.MemberRole_MEMBER_ROLE_MEMBER {
		t.Fatalf("JoinRoom B: %v %v", joinMember, err)
	}
	// Idempotent join.
	if _, err := roomC.JoinRoom(ctx, joinB); err != nil {
		t.Fatalf("JoinRoom idempotent: %v", err)
	}
	// Owner A leaves -> ownership transfers to B.
	leaveA := connect.NewRequest(&chatv1.LeaveRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokA, leaveA)
	if _, err := roomC.LeaveRoom(ctx, leaveA); err != nil {
		t.Fatalf("LeaveRoom A: %v", err)
	}
	getRoomB2 := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, getRoomB2)
	roomAfter, err := roomC.GetRoom(ctx, getRoomB2)
	if err != nil || roomAfter.Msg.OwnerId != userBID {
		t.Fatalf("owner transfer failed: %v %v", roomAfter, err)
	}
	// Leaving when not a member is a no-op success.
	if _, err := roomC.LeaveRoom(ctx, leaveA); err != nil {
		t.Fatalf("LeaveRoom non-member: %v", err)
	}
	// Rejoin A for DM/forum/doc/message tests.
	joinA := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokA, joinA)
	if _, err := roomC.JoinRoom(ctx, joinA); err != nil {
		t.Fatalf("JoinRoom A back: %v", err)
	}

	// DM dedupe.
	dm1Req := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{userBID}})
	withAuth(tokA, dm1Req)
	dm1, err := roomC.CreateRoom(ctx, dm1Req)
	if err != nil {
		t.Fatalf("CreateRoom DIRECT: %v", err)
	}
	dm2Req := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{userBID}})
	withAuth(tokA, dm2Req)
	dm2, err := roomC.CreateRoom(ctx, dm2Req)
	if err != nil || dm2.Msg.Id != dm1.Msg.Id {
		t.Fatalf("DM dedupe failed: %v %v %v", dm1.Msg, dm2, err)
	}

	// Seeded demo account login, seeded DM dedupe, seeded slug list/history.
	demoLogin, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: "alex@example.com", Password: "demo-password", DeviceId: "web"}))
	if err != nil || demoLogin.Msg.GetSession() == nil {
		t.Fatalf("demo login: %v %v", demoLogin, err)
	}
	tokDemo := demoLogin.Msg.GetSession().Token
	seedDmReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{"maya"}})
	withAuth(tokDemo, seedDmReq)
	seedDm, err := roomC.CreateRoom(ctx, seedDmReq)
	if err != nil || seedDm.Msg.Id != "dm-maya" {
		t.Fatalf("seeded DM dedupe returned %v %v, want dm-maya", seedDm, err)
	}
	seedHistReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: "design", Limit: 10})
	withAuth(tokDemo, seedHistReq)
	if hist, err := msgC.GetHistory(ctx, seedHistReq); err != nil || len(hist.Msg.Messages) == 0 {
		t.Fatalf("GetHistory seeded room: %v %v", hist, err)
	}
	// New user cannot join a seeded direct room.
	badJoin := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: "dm-maya"})
	withAuth(tokA, badJoin)
	_, err = roomC.JoinRoom(ctx, badJoin)
	requireReason(t, err, connect.CodeNotFound, "room_not_found")

	// Messages in UUID room: send/edit/delete/history.
	sendMsg := func(tok, roomID, text string) (*chatv1.Message, error) {
		req := connect.NewRequest(&chatv1.SendMessageRequest{
			RoomId: roomID, ClientMessageId: newUUIDv7Test(t), Kind: chatv1.MessageKind_MESSAGE_KIND_TEXT, Text: text,
		})
		withAuth(tok, req)
		resp, err := msgC.SendMessage(ctx, req)
		if err != nil {
			return nil, err
		}
		return resp.Msg, nil
	}
	msg, err := sendMsg(tokB, roomG.Msg.Id, "hello live")
	if err != nil || msg.Id == "" || msg.RoomSeq != 1 {
		t.Fatalf("SendMessage UUID room: %v %v", msg, err)
	}
	// Reactions: toggle on/off, validation, viewer-specific mine.
	badReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "ab"})
	withAuth(tokA, badReact)
	_, err = msgC.ToggleMessageReaction(ctx, badReact)
	requireReason(t, err, connect.CodeInvalidArgument, "invalid_reaction_emoji")
	addReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "👍"})
	withAuth(tokA, addReact)
	reacted, err := msgC.ToggleMessageReaction(ctx, addReact)
	if err != nil || len(reacted.Msg.Reactions) != 1 || reacted.Msg.Reactions[0].Emoji != "👍" ||
		reacted.Msg.Reactions[0].Count != 1 || !reacted.Msg.Reactions[0].Mine {
		t.Fatalf("ToggleMessageReaction add: %v %v", reacted, err)
	}
	// Pin: sender succeeds, repeat is a no-op, history preserves reactions + pin.
	pinReq := connect.NewRequest(&chatv1.PinMessageRequest{MessageId: msg.Id, Pinned: true})
	withAuth(tokB, pinReq)
	if pinned, err := msgC.PinMessage(ctx, pinReq); err != nil || !pinned.Msg.Pinned || len(pinned.Msg.Reactions) != 1 {
		t.Fatalf("PinMessage: %v %v", pinned, err)
	}
	if again, err := msgC.PinMessage(ctx, pinReq); err != nil || !again.Msg.Pinned {
		t.Fatalf("PinMessage no-op: %v %v", again, err)
	}
	histAReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomG.Msg.Id})
	withAuth(tokA, histAReq)
	histA, err := msgC.GetHistory(ctx, histAReq)
	if err != nil || len(histA.Msg.Messages) != 1 || !histA.Msg.Messages[0].Pinned ||
		len(histA.Msg.Messages[0].Reactions) != 1 || !histA.Msg.Messages[0].Reactions[0].Mine {
		t.Fatalf("GetHistory reactions/pin (A): %v %v", histA, err)
	}
	histBReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, histBReq)
	histB, err := msgC.GetHistory(ctx, histBReq)
	if err != nil || len(histB.Msg.Messages) != 1 || len(histB.Msg.Messages[0].Reactions) != 1 ||
		histB.Msg.Messages[0].Reactions[0].Mine {
		t.Fatalf("GetHistory reactions mine=false (B): %v %v", histB, err)
	}
	// Unpin and verify pinned cleared, then remove reaction.
	unpinReq := connect.NewRequest(&chatv1.PinMessageRequest{MessageId: msg.Id, Pinned: false})
	withAuth(tokB, unpinReq)
	if unpinned, err := msgC.PinMessage(ctx, unpinReq); err != nil || unpinned.Msg.Pinned {
		t.Fatalf("UnpinMessage: %v %v", unpinned, err)
	}
	removeReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "👍"})
	withAuth(tokA, removeReact)
	if removed, err := msgC.ToggleMessageReaction(ctx, removeReact); err != nil || len(removed.Msg.Reactions) != 0 {
		t.Fatalf("ToggleMessageReaction remove: %v %v", removed, err)
	}
	editReq := connect.NewRequest(&chatv1.EditMessageRequest{MessageId: msg.Id, Text: "hello edited"})
	withAuth(tokB, editReq)
	if edited, err := msgC.EditMessage(ctx, editReq); err != nil || edited.Msg.Text != "hello edited" || edited.Msg.EditedAt == nil {
		t.Fatalf("EditMessage UUID room: %v %v", edited, err)
	}
	delReq := connect.NewRequest(&chatv1.DeleteMessageRequest{MessageId: msg.Id})
	withAuth(tokB, delReq)
	if _, err := msgC.DeleteMessage(ctx, delReq); err != nil {
		t.Fatalf("DeleteMessage UUID room: %v", err)
	}
	histReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, histReq)
	hist, err := msgC.GetHistory(ctx, histReq)
	if err != nil || len(hist.Msg.Messages) != 1 || hist.Msg.Messages[0].DeletedAt == nil {
		t.Fatalf("GetHistory UUID room: %v %v", hist, err)
	}

	// --- Seeded slug room flows: messages/forum/document ---
	joinSlug := func(roomID string) {
		req := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomID})
		withAuth(tokA, req)
		if _, err := roomC.JoinRoom(ctx, req); err != nil {
			t.Fatalf("JoinRoom %q: %v", roomID, err)
		}
	}
	joinSlug("general")
	slugMsg, err := sendMsg(tokA, "general", "hello slug room")
	if err != nil {
		t.Fatalf("SendMessage slug room: %v", err)
	}
	slugEdit := connect.NewRequest(&chatv1.EditMessageRequest{MessageId: slugMsg.Id, Text: "slug edited"})
	withAuth(tokA, slugEdit)
	if _, err := msgC.EditMessage(ctx, slugEdit); err != nil {
		t.Fatalf("EditMessage slug room: %v", err)
	}
	slugDel := connect.NewRequest(&chatv1.DeleteMessageRequest{MessageId: slugMsg.Id})
	withAuth(tokA, slugDel)
	if _, err := msgC.DeleteMessage(ctx, slugDel); err != nil {
		t.Fatalf("DeleteMessage slug room: %v", err)
	}

	// Forum on new UUID room and seeded slug room.
	for _, roomID := range []string{roomG.Msg.Id, "design-review"} {
		if roomID == "design-review" {
			joinSlug(roomID)
		}
		if roomID != roomG.Msg.Id {
			// design-review is FORUM; roomG is GROUP (forum post should fail there).
			postReq := connect.NewRequest(&chatv1.CreateForumPostRequest{
				RoomId: roomID, ClientPostId: newUUIDv7Test(t), Title: "Slug forum post", Body: "body", Tags: []string{"live"},
			})
			withAuth(tokA, postReq)
			post, err := forumC.CreateForumPost(ctx, postReq)
			if err != nil || post.Msg.Id == "" {
				t.Fatalf("CreateForumPost slug: %v %v", post, err)
			}
			listPosts := connect.NewRequest(&chatv1.ListForumPostsRequest{RoomId: roomID})
			withAuth(tokA, listPosts)
			if _, err := forumC.ListForumPosts(ctx, listPosts); err != nil {
				t.Fatalf("ListForumPosts slug: %v", err)
			}
			delPost := connect.NewRequest(&chatv1.DeleteForumPostRequest{PostId: post.Msg.Id})
			withAuth(tokA, delPost)
			if _, err := forumC.DeleteForumPost(ctx, delPost); err != nil {
				t.Fatalf("DeleteForumPost slug: %v", err)
			}
		}
	}
	// Create FORUM UUID room + post + comment.
	forumRoomReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_FORUM, Name: "Live Forum", MemberIds: []string{userBID}})
	withAuth(tokA, forumRoomReq)
	forumRoom, err := roomC.CreateRoom(ctx, forumRoomReq)
	if err != nil {
		t.Fatalf("CreateRoom FORUM: %v", err)
	}
	fpReq := connect.NewRequest(&chatv1.CreateForumPostRequest{RoomId: forumRoom.Msg.Id, ClientPostId: newUUIDv7Test(t), Title: "UUID forum post", Body: "body text"})
	withAuth(tokA, fpReq)
	fp, err := forumC.CreateForumPost(ctx, fpReq)
	if err != nil {
		t.Fatalf("CreateForumPost UUID: %v", err)
	}
	// Forum vote transitions: UP -> DOWN -> NONE with declarative no-op.
	vote := func(value chatv1.ForumVoteValue) *chatv1.ForumVoteResult {
		req := connect.NewRequest(&chatv1.SetForumVoteRequest{
			TargetType: chatv1.ForumTargetType_FORUM_TARGET_TYPE_POST,
			TargetId:   fp.Msg.Id,
			Value:      value,
		})
		withAuth(tokB, req)
		res, verr := forumC.SetForumVote(ctx, req)
		if verr != nil {
			t.Fatalf("SetForumVote(%v): %v", value, verr)
		}
		return res.Msg
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP); got.Score != 1 || got.Upvotes != 1 || got.Downvotes != 0 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP {
		t.Fatalf("vote UP = %v", got)
	}
	roomBeforeNoop := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: forumRoom.Msg.Id})
	withAuth(tokB, roomBeforeNoop)
	beforeNoop, err := roomC.GetRoom(ctx, roomBeforeNoop)
	if err != nil {
		t.Fatalf("GetRoom before vote no-op: %v", err)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP); got.Score != 1 {
		t.Fatalf("vote UP no-op = %v", got)
	}
	roomAfterNoop := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: forumRoom.Msg.Id})
	withAuth(tokB, roomAfterNoop)
	afterNoop, err := roomC.GetRoom(ctx, roomAfterNoop)
	if err != nil || afterNoop.Msg.LastSeq != beforeNoop.Msg.LastSeq {
		t.Fatalf("vote no-op consumed room_seq: before=%d after=%d err=%v", beforeNoop.Msg.LastSeq, afterNoop.Msg.LastSeq, err)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN); got.Score != -1 || got.Upvotes != 0 || got.Downvotes != 1 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN {
		t.Fatalf("vote DOWN = %v", got)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE); got.Score != 0 || got.Upvotes != 0 || got.Downvotes != 0 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE {
		t.Fatalf("vote NONE = %v", got)
	}
	fcReq := connect.NewRequest(&chatv1.CreateForumCommentRequest{PostId: fp.Msg.Id, ClientCommentId: newUUIDv7Test(t), Body: "first comment"})
	withAuth(tokA, fcReq)
	if _, err := forumC.CreateForumComment(ctx, fcReq); err != nil {
		t.Fatalf("CreateForumComment UUID: %v", err)
	}
	// Message RPC on FORUM room -> room_kind_mismatch.
	if _, err := sendMsg(tokA, forumRoom.Msg.Id, "not allowed"); err == nil {
		t.Fatal("expected room_kind_mismatch")
	} else {
		requireReason(t, err, connect.CodeFailedPrecondition, "room_kind_mismatch")
	}

	// Documents on new UUID room and seeded slug room.
	docRoomReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DOCUMENT, Name: "Live Doc", MemberIds: []string{userBID}})
	withAuth(tokA, docRoomReq)
	docRoom, err := roomC.CreateRoom(ctx, docRoomReq)
	if err != nil {
		t.Fatalf("CreateRoom DOCUMENT: %v", err)
	}
	joinSlug("design-notes")
	for _, roomID := range []string{docRoom.Msg.Id, "design-notes"} {
		getDoc := connect.NewRequest(&chatv1.GetDocumentRequest{RoomId: roomID})
		withAuth(tokA, getDoc)
		doc, err := docC.GetDocument(ctx, getDoc)
		if err != nil {
			t.Fatalf("GetDocument %s: %v", roomID, err)
		}
		updDoc := connect.NewRequest(&chatv1.UpdateDocumentRequest{RoomId: roomID, BaseRevision: doc.Msg.Document.Revision, Title: "Updated " + roomID, BodyMarkdown: "# hello"})
		withAuth(tokA, updDoc)
		updRes, err := docC.UpdateDocument(ctx, updDoc)
		if err != nil || updRes.Msg.Document.Revision != doc.Msg.Document.Revision+1 {
			t.Fatalf("UpdateDocument %s: %v %v", roomID, updRes, err)
		}
		// Stale revision -> conflict with current_revision.
		stale := connect.NewRequest(&chatv1.UpdateDocumentRequest{RoomId: roomID, BaseRevision: doc.Msg.Document.Revision, Title: "Stale", BodyMarkdown: "x"})
		withAuth(tokA, stale)
		_, err = docC.UpdateDocument(ctx, stale)
		info := requireReason(t, err, connect.CodeFailedPrecondition, "conflict")
		if info.CurrentRevision != updRes.Msg.Document.Revision {
			t.Fatalf("document conflict revision = %d, want %d", info.CurrentRevision, updRes.Msg.Document.Revision)
		}
	}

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

func waitMailLink(t *testing.T, mailpit, to, subject string) string {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		link := findMailLink(mailpit, to, subject)
		if link != "" {
			return link
		}
		time.Sleep(150 * time.Millisecond)
	}
	t.Fatalf("mail to %s with subject %q not found in Mailpit", to, subject)
	return ""
}

func findMailLink(mailpit, to, subject string) string {
	resp, err := http.Get(strings.TrimRight(mailpit, "/") + "/api/v1/messages?limit=100")
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var list struct {
		Messages []struct {
			ID      string `json:"ID"`
			Subject string `json:"Subject"`
			To      []struct {
				Address string `json:"Address"`
			} `json:"To"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil {
		return ""
	}
	for _, m := range list.Messages {
		if m.Subject != subject {
			continue
		}
		match := false
		for _, rcpt := range m.To {
			if strings.EqualFold(rcpt.Address, to) {
				match = true
			}
		}
		if !match {
			continue
		}
		mresp, err := http.Get(strings.TrimRight(mailpit, "/") + "/api/v1/message/" + url.PathEscape(m.ID))
		if err != nil {
			continue
		}
		var detail struct {
			Text string `json:"Text"`
		}
		_ = json.NewDecoder(mresp.Body).Decode(&detail)
		mresp.Body.Close()
		re := regexp.MustCompile(`https?://[^\s]+#token=[A-Za-z0-9_-]+[^\s]*`)
		if u := re.FindString(detail.Text); u != "" {
			return u
		}
	}
	return ""
}

func extractHashParam(t *testing.T, link, key string) string {
	t.Helper()
	idx := strings.Index(link, "#")
	if idx < 0 {
		t.Fatalf("no fragment in %q", link)
	}
	vals, err := url.ParseQuery(link[idx+1:])
	if err != nil {
		t.Fatalf("parse fragment: %v", err)
	}
	v := vals.Get(key)
	if v == "" {
		t.Fatalf("missing %s in %q", key, link)
	}
	return v
}

func oidcDevLogin(t *testing.T, base string, authC chatv1connect.AuthServiceClient) *chatv1.SessionGrant {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	noRedirect := &http.Client{
		Jar:     jar,
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	start := strings.TrimRight(base, "/") + "/auth/oidc/dev/start?intent=login&redirect_uri=/auth/callback"
	resp, err := noRedirect.Get(start)
	if err != nil {
		t.Fatalf("OIDC start: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC start status = %d", resp.StatusCode)
	}
	loc := resp.Header.Get("Location")
	if !strings.Contains(loc, "/auth/oidc/dev/authorize") {
		t.Fatalf("unexpected authorize redirect: %q", loc)
	}
	resp, err = noRedirect.Get(loc)
	if err != nil {
		t.Fatalf("OIDC authorize: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC authorize status = %d", resp.StatusCode)
	}
	loc = resp.Header.Get("Location")
	resp, err = noRedirect.Get(loc)
	if err != nil {
		t.Fatalf("OIDC callback: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC callback status = %d", resp.StatusCode)
	}
	final := resp.Header.Get("Location")
	idx := strings.Index(final, "#")
	if idx < 0 {
		t.Fatalf("no fragment in OIDC redirect %q", final)
	}
	vals, _ := url.ParseQuery(final[idx+1:])
	code := vals.Get("code")
	if code == "" {
		t.Fatalf("no code in OIDC redirect %q", final)
	}
	ex, err := authC.ExchangeAuthCode(context.Background(), connect.NewRequest(&chatv1.ExchangeAuthCodeRequest{
		Code: code, DeviceId: "web", DeviceName: "OIDC Browser",
	}))
	if err != nil {
		t.Fatalf("ExchangeAuthCode: %v", err)
	}
	if ex.Msg.GetSession() == nil {
		t.Fatalf("ExchangeAuthCode returned no session: %v", ex.Msg)
	}
	// Reusing code fails.
	_, err = authC.ExchangeAuthCode(context.Background(), connect.NewRequest(&chatv1.ExchangeAuthCodeRequest{Code: code, DeviceId: "web"}))
	requireReason(t, err, connect.CodeUnauthenticated, "invalid_grant")
	return ex.Msg.GetSession()
}

func followNoRedirect(t *testing.T, startURL string) string {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{
		Jar:     jar,
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	current := startURL
	for i := 0; i < 6; i++ {
		resp, err := client.Get(current)
		if err != nil {
			t.Fatalf("GET %s: %v", current, err)
		}
		resp.Body.Close()
		if resp.StatusCode < 300 || resp.StatusCode >= 400 {
			t.Fatalf("GET %s status = %d", current, resp.StatusCode)
		}
		loc := resp.Header.Get("Location")
		if loc == "" {
			t.Fatalf("missing Location from %s", current)
		}
		if strings.HasPrefix(loc, "http://localhost:5173") {
			return loc
		}
		if strings.HasPrefix(loc, "/") {
			u, _ := url.Parse(current)
			loc = u.Scheme + "://" + u.Host + loc
		}
		current = loc
	}
	t.Fatal("too many redirects")
	return ""
}

func newUUIDv7Test(t *testing.T) string {
	t.Helper()
	id, err := uuid.NewV7()
	if err != nil {
		t.Fatalf("uuid v7: %v", err)
	}
	return id.String()
}
