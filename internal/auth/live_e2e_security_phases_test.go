// live_e2e_security_phases_test.go owns live end-to-end phases for appearance
// preferences, MFA/TOTP enrollment and recovery, and passkey registration/login.
package auth

import (
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhasePreferences(t *testing.T, c *liveE2EClients, tokA string) {
	t.Helper()
	ctx, sessC := c.ctx, c.sessC
	var info *chatv1.ErrorInfo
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
}

func liveE2EPhaseMFA(t *testing.T, c *liveE2EClients, tokA, emailA, newPassA string) string {
	t.Helper()
	ctx, authC := c.ctx, c.authC
	withAuth := withLiveAuth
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
	return tokA
}

func liveE2EPhasePasskeys(t *testing.T, c *liveE2EClients, tokA, emailA, userAID string) {
	t.Helper()
	ctx, authC := c.ctx, c.authC
	withAuth := withLiveAuth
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
}
