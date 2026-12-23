/* Assembles the SecurityHandlers QRL map from SecurityPanel action groups and UI stores. */
import { $ } from "@qwik.dev/core";
import type { MfaMethod, StepUpMethod } from "~/core/auth/types";
import type { SecurityHandlers } from "../types";
import type { CoreActions } from "./core-actions";
import type { IdentityActions } from "./identity-actions";
import type { PasskeyActions } from "./passkey-actions";
import type { PasswordActions } from "./password-actions";
import type { SessionActions } from "./session-actions";
import type { SecurityUi } from "./state";
import type { StepUpActions } from "./step-up-actions";
import type { TotpActions } from "./totp-actions";

export interface HandlerDeps {
  core: Pick<CoreActions, "closeStepUp">;
  password: PasswordActions;
  totp: TotpActions;
  passkeys: PasskeyActions;
  sessions: SessionActions;
  identities: IdentityActions;
  stepUp: StepUpActions;
}

export function createHandlers(
  ui: SecurityUi,
  deps: HandlerDeps,
): SecurityHandlers {
  const { core, password, totp, passkeys, sessions, identities, stepUp } = deps;
  const { closeStepUp } = core;
  const { clearPassword, openPassword, passwordSubmit } = password;
  const {
    requestTotpStart,
    confirmTotp,
    cancelTotpEnrollment,
    requestProof,
    proofSubmit,
    recoveryDone,
  } = totp;
  const {
    requestPasskeyAdd,
    cancelPasskeyAdd,
    passkeySubmit,
    requestPasskeyRemove,
    cancelPasskeyRemove,
    confirmPasskeyRemove,
  } = passkeys;
  const {
    requestSessionRevoke,
    cancelSessionRevoke,
    confirmSessionRevoke,
    requestLogoutAll,
    cancelLogoutAll,
    confirmLogoutAll,
  } = sessions;
  const {
    requestIdentityUnlink,
    cancelIdentityUnlink,
    confirmIdentityUnlink,
    requestIdentityConnect,
  } = identities;
  const { requestVerifyNow, stepUpSubmit, signInAgain } = stepUp;

  const handlers: SecurityHandlers = {
    onVerifyNow$: requestVerifyNow,
    onPasswordOpen$: openPassword,
    onPasswordCancel$: clearPassword,
    onPasswordCurrent$: $((value: string) => {
      ui.password.current = value;
      ui.password.currentError = undefined;
      ui.password.errorTitle = undefined;
      ui.password.errorDetail = undefined;
    }),
    onPasswordNext$: $((value: string) => {
      ui.password.next = value;
      ui.password.nextError = undefined;
      ui.password.errorTitle = undefined;
    }),
    onPasswordConfirm$: $((value: string) => {
      ui.password.confirm = value;
      ui.password.confirmError = undefined;
    }),
    onPasswordSubmit$: passwordSubmit,
    onTotpStart$: requestTotpStart,
    onTotpCode$: $((value: string) => {
      ui.totp.confirmCode = value;
      ui.totp.confirmError = undefined;
    }),
    onTotpConfirm$: confirmTotp,
    onTotpCancel$: cancelTotpEnrollment,
    onTotpRestart$: requestTotpStart,
    onRecoveryAck$: $((checked: boolean) => {
      ui.totp.recoveryAck = checked;
    }),
    onRecoveryDone$: recoveryDone,
    onProofOpen$: requestProof,
    onProofMethod$: $((method: MfaMethod) => {
      if (!ui.totp.proof) return;
      ui.totp.proof.method = method;
      ui.totp.proof.code = "";
      ui.totp.proof.errorTitle = undefined;
      ui.totp.proof.errorDetail = undefined;
    }),
    onProofCode$: $((code: string) => {
      if (!ui.totp.proof) return;
      ui.totp.proof.code = code;
      ui.totp.proof.errorTitle = undefined;
      ui.totp.proof.errorDetail = undefined;
    }),
    onProofCancel$: $(() => {
      ui.totp.proof = null;
    }),
    onProofSubmit$: proofSubmit,
    onPasskeyOpen$: requestPasskeyAdd,
    onPasskeyName$: $((value: string) => {
      ui.passkeys.name = value;
      ui.passkeys.addError = undefined;
    }),
    onPasskeyCancel$: cancelPasskeyAdd,
    onPasskeySubmit$: passkeySubmit,
    onPasskeyRemove$: requestPasskeyRemove,
    onPasskeyRemoveCancel$: cancelPasskeyRemove,
    onPasskeyRemoveConfirm$: confirmPasskeyRemove,
    onSessionRevoke$: requestSessionRevoke,
    onSessionRevokeCancel$: cancelSessionRevoke,
    onSessionRevokeConfirm$: confirmSessionRevoke,
    onLogoutAll$: requestLogoutAll,
    onLogoutAllCancel$: cancelLogoutAll,
    onLogoutAllConfirm$: confirmLogoutAll,
    onIdentityUnlink$: requestIdentityUnlink,
    onIdentityUnlinkCancel$: cancelIdentityUnlink,
    onIdentityUnlinkConfirm$: confirmIdentityUnlink,
    onIdentityConnect$: requestIdentityConnect,
    onStepUpMethod$: $((method: StepUpMethod) => {
      ui.dialog.method = method;
      ui.dialog.code = "";
      ui.dialog.errorTitle = undefined;
      ui.dialog.errorDetail = undefined;
      ui.dialog.attemptsRemaining = undefined;
    }),
    onStepUpCode$: $((code: string) => {
      ui.dialog.code = code;
      ui.dialog.errorTitle = undefined;
      ui.dialog.errorDetail = undefined;
    }),
    onStepUpSubmit$: stepUpSubmit,
    onStepUpCancel$: $(async () => {
      if (ui.dialog.busy) return;
      await closeStepUp();
    }),
    onSignInAgain$: signInAgain,
  };

  return handlers;
}
