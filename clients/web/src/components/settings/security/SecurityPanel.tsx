import {
  $,
  component$,
  isBrowser,
  useSignal,
  useStore,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { cx, focusRing } from "~/components/ui/cx";
import { errorCopy, reasonCopy } from "~/core/auth/labels";
import {
  availableStepUpMethods,
  isStepUpFresh,
  pendingLabel,
} from "~/core/auth/flows";
import type {
  AuthError,
  AuthErrorReason,
  AuthSnapshot,
  MfaMethod,
  OidcProvider,
  PasskeyInfo,
  PendingSecurityAction,
  SessionInfo,
  StepUpMethod,
  StepUpProof,
} from "~/core/auth/types";
import {
  isTotpCodeFormat,
  validatePasskeyName,
  validatePassword,
} from "~/core/auth/validation";
import { authActions, useSecurityData } from "~/data/auth/qwik";
import { SecurityPanelView } from "./SecurityPanelView";
import type {
  PasskeySectionState,
  PasswordFormState,
  ProofFormState,
  SecurityFeedback,
  SecurityHandlers,
  SessionSectionState,
  StepUpDialogState,
  TotpSectionState,
} from "./types";

export interface SecurityPanelProps {
  class?: string;
}

interface SecurityUi {
  password: PasswordFormState;
  totp: TotpSectionState;
  passkeys: PasskeySectionState;
  sessions: SessionSectionState;
  identities: { unlinkingProvider: string | null; busyProvider: string | null };
  dialog: StepUpDialogState;
  feedback: SecurityFeedback | null;
}

function emptyPassword(open = false): PasswordFormState {
  return { open, current: "", next: "", confirm: "", busy: false };
}

function emptyProof(kind: "disable" | "regenerate"): ProofFormState {
  return { kind, method: "totp", code: "", busy: false };
}

function createUi(): SecurityUi {
  return {
    password: emptyPassword(),
    totp: {
      enrollment: null,
      confirmCode: "",
      confirmBusy: false,
      recovery: null,
      recoveryAck: false,
      proof: null,
      now: 0,
      previewCode: null,
    },
    passkeys: {
      addOpen: false,
      name: "",
      busy: false,
      removingId: null,
      removeBusy: false,
    },
    sessions: { confirmRevokeId: null, confirmLogoutAll: false, busy: false },
    identities: { unlinkingProvider: null, busyProvider: null },
    dialog: {
      open: false,
      pendingLabel: null,
      method: "password",
      code: "",
      busy: false,
    },
    feedback: null,
  };
}

function isFreshNow(
  snapshot: AuthSnapshot,
  overview: { stepUpExpiresAt: number | null } | null,
): boolean {
  const expiresAt =
    overview?.stepUpExpiresAt ?? snapshot.stepUpExpiresAt ?? null;
  return isStepUpFresh(expiresAt, Date.now());
}

function errorMessage(error: AuthError): string {
  const copy = errorCopy(error);
  return `${copy.title} ${copy.detail}`;
}

function fieldMessage(reason: AuthErrorReason): string {
  return reasonCopy(reason).detail;
}

const cardSurface =
  "rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-1)]";
const skeletonBar =
  "rounded-full bg-[var(--surface-2)] motion-reduce:animate-none";

/** Loading placeholder matching SecurityPanelView card rhythm. */
const SecurityPanelLoading = component$(() => (
  <div
    class="mx-auto flex w-full max-w-[720px] flex-col gap-4"
    role="status"
    aria-live="polite"
  >
    <span class="sr-only">Loading security settings…</span>
    <div class="flex flex-col gap-2">
      <div class={cx("h-5 w-32 animate-pulse", skeletonBar)} />
      <div class={cx("h-3 w-72 max-w-full animate-pulse", skeletonBar)} />
    </div>
    <div
      class={cx(
        "h-[132px] animate-pulse",
        cardSurface,
        "motion-reduce:animate-none",
      )}
    />
    {[0, 1, 2].map((index) => (
      <div
        key={index}
        class={cx(
          "h-[112px] animate-pulse",
          cardSurface,
          "motion-reduce:animate-none",
        )}
      />
    ))}
  </div>
));

/**
 * Connected Security panel: binds the mock auth controller to the pure
 * `SecurityPanelView`, owns step-up gating, pending-action resume and all
 * unsaved form state. Mountable directly inside settings dialogs.
 */
export const SecurityPanel = component$<SecurityPanelProps>((props) => {
  const data = useSecurityData();
  const ui = useStore<SecurityUi>(createUi());
  const pending = useSignal<PendingSecurityAction | null>(null);

  /* --------------------------- helpers / refresh ------------------------- */

  const refreshOverview = $(async () => {
    const result = await authActions().getSecurityOverview();
    if (result.ok) {
      data.overview.value = result.value;
      data.error.value = null;
    } else {
      data.error.value = result.error;
    }
  });

  const retryLoad = $(async () => {
    await refreshOverview();
  });

  const refreshOverviewNow = $(async () => {
    await refreshOverview();
  });

  const feedbackOk = $((message: string) => {
    ui.feedback = { tone: "ok", message };
  });
  const feedbackError = $((message: string) => {
    ui.feedback = { tone: "error", message };
  });
  const feedbackInfo = $((message: string) => {
    ui.feedback = { tone: "info", message };
  });

  const openStepUp = $((action: PendingSecurityAction) => {
    const current = data.overview.value;
    const methods = current
      ? availableStepUpMethods({
          hasPassword: current.hasPassword,
          mfa: current.mfa,
          passkeys: current.passkeys,
        })
      : [];
    pending.value = action;
    ui.dialog = {
      open: true,
      pendingLabel: pendingLabel(action),
      method: methods[0] ?? "password",
      code: "",
      busy: false,
    };
  });

  const closeStepUp = $(() => {
    pending.value = null;
    ui.dialog = {
      open: false,
      pendingLabel: null,
      method: "password",
      code: "",
      busy: false,
    };
  });

  /* ------------------------------- password ------------------------------- */

  const clearPassword = $(() => {
    ui.password = emptyPassword(false);
  });

  const openPassword = $(() => {
    ui.password = emptyPassword(true);
    ui.feedback = null;
  });

  const passwordSubmit = $(async () => {
    const state = ui.password;
    if (state.busy) return;
    const hasPassword = data.overview.value?.hasPassword ?? false;
    state.currentError = undefined;
    state.nextError = undefined;
    state.confirmError = undefined;
    state.errorTitle = undefined;
    state.errorDetail = undefined;
    if (hasPassword && state.current.length === 0) {
      state.currentError = "Enter your current password.";
      return;
    }
    const check = validatePassword(state.next);
    if (!check.ok) {
      state.nextError = fieldMessage(check.reason);
      return;
    }
    if (state.next !== state.confirm) {
      state.confirmError =
        "Enter the same password again so we’re sure it’s right.";
      return;
    }
    state.busy = true;
    await Promise.resolve();
    const result = await authActions().changePassword(
      hasPassword ? state.current : "",
      state.next,
    );
    state.busy = false;
    if (result.ok) {
      ui.password = emptyPassword(false);
      await refreshOverview();
      feedbackOk("Password updated. Other devices were signed out.");
      return;
    }
    const reason = result.error.reason;
    if (reason === "step_up_required") {
      await openStepUp({ kind: "change_password" });
      return;
    }
    if (reason === "invalid_credentials") {
      const copy = errorCopy(result.error);
      state.currentError = copy.detail;
      state.errorTitle = copy.title;
      state.errorDetail = copy.detail;
      return;
    }
    if (reason === "invalid_password") {
      state.nextError = fieldMessage(reason);
      return;
    }
    const copy = errorCopy(result.error);
    state.errorTitle = copy.title;
    state.errorDetail = copy.detail;
  });

  /* ----------------------------- authenticator ---------------------------- */

  const startEnrollmentNow = $(async () => {
    if (ui.totp.confirmBusy) return;
    ui.feedback = null;
    ui.totp.confirmBusy = true;
    ui.totp.enrollment = null;
    ui.totp.confirmError = undefined;
    ui.totp.confirmCode = "";
    await Promise.resolve();
    const result = await authActions().beginTotpEnrollment();
    ui.totp.confirmBusy = false;
    if (result.ok) {
      ui.totp.enrollment = result.value;
      ui.totp.now = Date.now();
      return;
    }
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "start_totp" });
      return;
    }
    feedbackError(errorMessage(result.error));
  });

  const requestTotpStart = $(async () => {
    if (isFreshNow(data.snapshot.value, data.overview.value)) {
      await startEnrollmentNow();
    } else await openStepUp({ kind: "start_totp" });
  });

  const confirmTotp = $(async () => {
    const enrollment = ui.totp.enrollment;
    if (!enrollment || ui.totp.confirmBusy) return;
    if (!isTotpCodeFormat(ui.totp.confirmCode)) return;
    ui.totp.confirmBusy = true;
    ui.totp.confirmError = undefined;
    await Promise.resolve();
    const result = await authActions().confirmTotpEnrollment(
      enrollment.ceremonyId,
      ui.totp.confirmCode,
    );
    ui.totp.confirmBusy = false;
    if (result.ok) {
      ui.totp.enrollment = null;
      ui.totp.confirmCode = "";
      ui.totp.confirmError = undefined;
      ui.totp.recovery = {
        source: "enroll",
        codes: result.value.recoveryCodes,
      };
      ui.totp.recoveryAck = false;
      await refreshOverview();
      feedbackInfo(
        "Authenticator codes are on. Save your 10 recovery codes below.",
      );
      return;
    }
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "start_totp" });
      return;
    }
    if (result.error.reason === "invalid_code") {
      const copy = errorCopy(result.error);
      ui.totp.confirmError = {
        title: copy.title,
        detail: reasoning(result.error.reason),
        attemptsRemaining: result.error.attemptsRemaining,
      };
      return;
    }
    if (
      result.error.reason === "ceremony_expired" ||
      result.error.reason === "invalid_ceremony" ||
      result.error.reason === "invalid_request"
    ) {
      const copy = errorCopy(result.error);
      ui.totp.enrollment = null;
      ui.totp.confirmCode = "";
      ui.totp.confirmError = undefined;
      feedbackError(`${copy.title} ${copy.detail}`);
      return;
    }
    const copy = errorCopy(result.error);
    ui.totp.confirmError = { title: copy.title, detail: copy.detail };
  });

  const cancelTotpEnrollment = $(() => {
    ui.totp.enrollment = null;
    ui.totp.confirmCode = "";
    ui.totp.confirmError = undefined;
    ui.totp.confirmBusy = false;
  });

  const openProof = $((kind: "disable" | "regenerate") => {
    ui.feedback = null;
    ui.totp.enrollment = null;
    ui.totp.confirmError = undefined;
    ui.totp.proof = emptyProof(kind);
  });

  const requestProof = $(async (kind: "disable" | "regenerate") => {
    const action: PendingSecurityAction =
      kind === "disable"
        ? { kind: "disable_totp" }
        : { kind: "regenerate_recovery" };
    if (isFreshNow(data.snapshot.value, data.overview.value))
      await openProof(kind);
    else await openStepUp(action);
  });

  const proofSubmit = $(async () => {
    const proof = ui.totp.proof;
    if (!proof || proof.busy) return;
    proof.errorTitle = undefined;
    proof.errorDetail = undefined;
    const code = proof.code.trim();
    if (proof.method === "totp" && !isTotpCodeFormat(code)) {
      proof.errorTitle = reasonCopy("invalid_code").title;
      proof.errorDetail =
        "Enter the current 6-digit code from your authenticator app.";
      return;
    }
    if (proof.method === "recovery_code" && code.length < 8) {
      proof.errorTitle = reasonCopy("invalid_code").title;
      proof.errorDetail =
        "Enter one saved recovery code, including the ctr1_ prefix.";
      return;
    }
    proof.busy = true;
    await Promise.resolve();
    const kind = proof.kind;
    const result =
      kind === "disable"
        ? await authActions().disableTotp(proof.method, code)
        : await authActions().regenerateRecoveryCodes(proof.method, code);
    proof.busy = false;
    if (result.ok) {
      ui.totp.proof = null;
      if (kind === "disable") {
        ui.totp.recovery = null;
        ui.totp.recoveryAck = false;
        await refreshOverview();
        feedbackOk(
          "Authenticator codes are off. Other devices were signed out.",
        );
        return;
      }
      if (result.value) {
        ui.totp.recovery = {
          source: "regenerate",
          codes: result.value.recoveryCodes,
        };
        ui.totp.recoveryAck = false;
      }
      feedbackInfo("New recovery codes are ready. Old codes stopped working.");
      return;
    }
    if (result.error.reason === "step_up_required") {
      ui.totp.proof = null;
      await openStepUp(
        kind === "disable"
          ? { kind: "disable_totp" }
          : { kind: "regenerate_recovery" },
      );
      return;
    }
    if (result.error.reason === "invalid_code") {
      const copy = errorCopy(result.error);
      proof.errorTitle = copy.title;
      proof.errorDetail = fieldMessage("invalid_code");
      return;
    }
    const copy = errorCopy(result.error);
    proof.errorTitle = copy.title;
    proof.errorDetail = copy.detail;
  });

  const recoveryDone = $(() => {
    if (!ui.totp.recovery || !ui.totp.recoveryAck) return;
    ui.totp.recovery = null;
    ui.totp.recoveryAck = false;
    feedbackOk("Recovery codes saved. They won’t be shown again.");
  });

  /* -------------------------------- passkeys ------------------------------ */

  const openPasskeyAdd = $(() => {
    ui.passkeys.addOpen = true;
    ui.passkeys.name = "";
    ui.passkeys.addError = undefined;
    ui.feedback = null;
  });

  const requestPasskeyAdd = $(async () => {
    if (isFreshNow(data.snapshot.value, data.overview.value))
      await openPasskeyAdd();
    else await openStepUp({ kind: "add_passkey" });
  });

  const cancelPasskeyAdd = $(() => {
    ui.passkeys.addOpen = false;
    ui.passkeys.name = "";
    ui.passkeys.addError = undefined;
    ui.passkeys.busy = false;
  });

  const passkeySubmit = $(async () => {
    if (ui.passkeys.busy) return;
    ui.passkeys.addError = undefined;
    const nameCheck = validatePasskeyName(ui.passkeys.name);
    if (!nameCheck.ok) {
      ui.passkeys.addError = fieldMessage(nameCheck.reason);
      return;
    }
    ui.passkeys.busy = true;
    await Promise.resolve();
    const result = await authActions().addPasskey(nameCheck.value);
    ui.passkeys.busy = false;
    if (result.ok) {
      const added = result.value;
      ui.passkeys.addOpen = false;
      ui.passkeys.name = "";
      await refreshOverview();
      feedbackOk(`“${added.name}” is ready for passkey sign-in.`);
      return;
    }
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "add_passkey" });
      return;
    }
    ui.passkeys.addError = errorMessage(result.error);
  });

  const requestPasskeyRemove = $(async (passkey: PasskeyInfo) => {
    const action: PendingSecurityAction = {
      kind: "delete_passkey",
      passkeyId: passkey.id,
    };
    if (isFreshNow(data.snapshot.value, data.overview.value)) {
      ui.identities.unlinkingProvider = null;
      ui.passkeys.removingId = passkey.id;
      ui.passkeys.removeBusy = false;
    } else {
      await openStepUp(action);
    }
  });

  const cancelPasskeyRemove = $(() => {
    ui.passkeys.removingId = null;
    ui.passkeys.removeBusy = false;
  });

  const confirmPasskeyRemove = $(async () => {
    const id = ui.passkeys.removingId;
    if (!id || ui.passkeys.removeBusy) return;
    ui.passkeys.removeBusy = true;
    await Promise.resolve();
    const result = await authActions().removePasskey(id);
    ui.passkeys.removeBusy = false;
    if (result.ok) {
      ui.passkeys.removingId = null;
      await refreshOverview();
      feedbackOk("Passkey removed. It can no longer sign in.");
      return;
    }
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "delete_passkey", passkeyId: id });
      return;
    }
    ui.passkeys.removingId = null;
    await refreshOverview();
    feedbackError(errorMessage(result.error));
  });

  /* -------------------------------- sessions ------------------------------ */

  const requestSessionRevoke = $((session: SessionInfo) => {
    ui.sessions.confirmLogoutAll = false;
    ui.sessions.confirmRevokeId = session.id;
  });

  const cancelSessionRevoke = $(() => {
    ui.sessions.confirmRevokeId = null;
    ui.sessions.busy = false;
  });

  const confirmSessionRevoke = $(async () => {
    const id = ui.sessions.confirmRevokeId;
    if (!id || ui.sessions.busy) return;
    ui.sessions.busy = true;
    await Promise.resolve();
    const result = await authActions().revokeSession(id);
    ui.sessions.busy = false;
    if (result.ok) {
      ui.sessions.confirmRevokeId = null;
      await refreshOverviewNow();
      if (data.snapshot.value.status === "authenticated") {
        feedbackOk("Session revoked.");
      }
      return;
    }
    ui.sessions.confirmRevokeId = null;
    await refreshOverviewNow();
    if (data.snapshot.value.status === "authenticated") {
      feedbackError(errorMessage(result.error));
    }
  });

  const requestLogoutAll = $(() => {
    ui.sessions.confirmRevokeId = null;
    ui.sessions.confirmLogoutAll = true;
  });

  const cancelLogoutAll = $(() => {
    ui.sessions.confirmLogoutAll = false;
    ui.sessions.busy = false;
  });

  const confirmLogoutAll = $(async () => {
    if (ui.sessions.busy) return;
    ui.sessions.busy = true;
    await Promise.resolve();
    const result = await authActions().logoutAll();
    ui.sessions.busy = false;
    ui.sessions.confirmLogoutAll = false;
    if (!result.ok) {
      feedbackError(errorMessage(result.error));
    }
  });

  /* ------------------------------- identities ----------------------------- */

  const requestIdentityUnlink = $(async (providerId: string) => {
    const action: PendingSecurityAction = {
      kind: "unlink_identity",
      providerId,
    };
    if (isFreshNow(data.snapshot.value, data.overview.value)) {
      ui.identities.unlinkingProvider = providerId;
      ui.feedback = null;
    } else {
      await openStepUp(action);
    }
  });

  const cancelIdentityUnlink = $(() => {
    ui.identities.unlinkingProvider = null;
    ui.identities.busyProvider = null;
  });

  const unlinkIdentityNow = $(async (providerId: string) => {
    if (ui.identities.busyProvider !== null) return;
    ui.identities.busyProvider = providerId;
    await Promise.resolve();
    const identity = data.overview.value?.identities.find(
      (entry) => entry.provider === providerId,
    );
    const result = await authActions().unlinkOidc(providerId);
    ui.identities.busyProvider = null;
    if (result.ok) {
      ui.identities.unlinkingProvider = null;
      await refreshOverview();
      feedbackOk(`${identity?.displayName ?? "Single sign-on"} disconnected.`);
      return;
    }
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "unlink_identity", providerId });
      return;
    }
    ui.identities.unlinkingProvider = null;
    await refreshOverview();
    feedbackError(errorMessage(result.error));
  });

  const confirmIdentityUnlink = $(async () => {
    const providerId = ui.identities.unlinkingProvider;
    if (!providerId) return;
    await unlinkIdentityNow(providerId);
  });

  const connectIdentityNow = $(async (provider: OidcProvider) => {
    if (ui.identities.busyProvider !== null) return;
    ui.identities.busyProvider = provider.id;
    await Promise.resolve();
    const result = await authActions().linkOidc(provider.id);
    if (result.ok) {
      window.location.assign(result.value.startUrl);
      return;
    }
    ui.identities.busyProvider = null;
    if (result.error.reason === "step_up_required") {
      await openStepUp({ kind: "link_identity", providerId: provider.id });
      return;
    }
    feedbackError(errorMessage(result.error));
  });

  const requestIdentityConnect = $(async (provider: OidcProvider) => {
    ui.feedback = null;
    if (isFreshNow(data.snapshot.value, data.overview.value))
      await connectIdentityNow(provider);
    else await openStepUp({ kind: "link_identity", providerId: provider.id });
  });

  /* -------------------------------- step-up ------------------------------- */

  const resumePending = $(async (action: PendingSecurityAction | null) => {
    if (!action) {
      feedbackOk("Verified. Sensitive changes are unlocked for 5 minutes.");
      return;
    }
    switch (action.kind) {
      case "change_password":
        feedbackInfo("Confirmed. Press Update password to finish.");
        return;
      case "start_totp":
        await startEnrollmentNow();
        return;
      case "disable_totp":
        await openProof("disable");
        return;
      case "regenerate_recovery":
        await openProof("regenerate");
        return;
      case "add_passkey":
        await openPasskeyAdd();
        return;
      case "delete_passkey": {
        ui.identities.unlinkingProvider = null;
        ui.passkeys.removingId = action.passkeyId;
        ui.passkeys.removeBusy = false;
        return;
      }
      case "unlink_identity":
        ui.identities.unlinkingProvider = action.providerId;
        ui.identities.busyProvider = null;
        await unlinkIdentityNow(action.providerId);
        return;
      case "link_identity": {
        const provider = data.overview.value?.providers.find(
          (entry) => entry.id === action.providerId,
        );
        if (provider) await connectIdentityNow(provider);
        return;
      }
      case "verify_only":
        feedbackOk("Verified. Sensitive changes are unlocked for 5 minutes.");
        return;
    }
  });

  const stepUpSubmit = $(async () => {
    const dialog = ui.dialog;
    if (!dialog.open || dialog.busy) return;
    const current = data.overview.value;
    if (!current) return;
    const methods = availableStepUpMethods({
      hasPassword: current.hasPassword,
      mfa: current.mfa,
      passkeys: current.passkeys,
    });
    if (methods.length === 0) return;
    dialog.errorTitle = undefined;
    dialog.errorDetail = undefined;
    dialog.attemptsRemaining = undefined;
    dialog.busy = true;
    const method = dialog.method;
    const code = dialog.code.trim();
    await Promise.resolve();
    let result: { ok: true; value: unknown } | { ok: false; error: AuthError };
    if (method === "passkey") {
      result = await authActions().stepUpWithPasskey();
    } else if (
      method === "password" ||
      method === "totp" ||
      method === "recovery_code"
    ) {
      const proof: StepUpProof = { method, code };
      result = await authActions().stepUp(proof);
    } else {
      result = { ok: false, error: { reason: "invalid_request" } };
    }
    dialog.busy = false;
    if (!result.ok) {
      const copy = errorCopy(result.error);
      dialog.errorTitle = copy.title;
      dialog.errorDetail = copy.detail;
      dialog.attemptsRemaining = result.error.attemptsRemaining;
      return;
    }
    const action = pending.value;
    await closeStepUp();
    await refreshOverview();
    await resumePending(action);
  });

  const requestVerifyNow = $(async () => {
    await openStepUp({ kind: "verify_only" });
  });

  const signInAgain = $(() => {
    authActions().logout();
    if (isBrowser) window.location.assign("/login/");
  });

  /* ------------------------------ live clock ------------------------------ */

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const tick = () => {
      const current = Date.now();
      ui.totp.now = current;
      ui.totp.previewCode =
        authActions().backend.previewTotpForCurrent()?.code ?? null;
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    cleanup(() => window.clearInterval(timer));
  });

  /* --------------------------------- render ------------------------------- */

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

  if (
    data.snapshot.value.status === "loading" ||
    (data.loading.value && !data.overview.value && !data.error.value)
  ) {
    return <SecurityPanelLoading />;
  }

  if (data.snapshot.value.status !== "authenticated") {
    return (
      <div
        class={cx(
          "mx-auto flex w-full max-w-[720px] flex-col gap-4",
          props.class,
        )}
      >
        <div class={cx(cardSurface, "flex flex-col items-start gap-3 p-5")}>
          <span class="flex size-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <Icon name="lock" size={18} />
          </span>
          <div>
            <h2 class="m-0 font-display text-[18px] leading-snug font-bold tracking-[-0.02em] text-[var(--text-primary)]">
              Sign in to manage security
            </h2>
            <p class="mt-1 mb-0 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
              Sign-in methods, passkeys, authenticator codes and active sessions
              show up here after you sign in. This preview keeps them in this
              browser.
            </p>
          </div>
          <Link
            href="/login/"
            class={cx(
              "inline-flex h-9 items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[12.5px] font-medium text-[var(--text-on-accent)] no-underline transition-colors duration-150 hover:bg-[var(--accent-hover)]",
              focusRing,
            )}
          >
            Go to sign in
          </Link>
        </div>
      </div>
    );
  }

  if (!data.overview.value) {
    const copy = data.error.value ? errorCopy(data.error.value) : null;
    return (
      <div
        class={cx(
          "mx-auto flex w-full max-w-[720px] flex-col gap-4",
          props.class,
        )}
      >
        <div class={cx(cardSurface, "flex flex-col items-start gap-3 p-5")}>
          <h2 class="m-0 font-display text-[18px] leading-snug font-bold text-[var(--text-primary)]">
            {copy ? copy.title : "Security settings aren’t available"}
          </h2>
          <p class="mt-0 mb-0 max-w-[52ch] text-[12.5px] leading-relaxed text-[var(--text-secondary)]">
            {copy ? copy.detail : "Try loading this section again."}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick$={retryLoad}
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const overview = data.overview.value;
  return (
    <SecurityPanelView
      class={props.class}
      overview={overview}
      now={ui.totp.now}
      stepUpExpiresAt={overview.stepUpExpiresAt}
      password={ui.password}
      totp={ui.totp}
      passkeys={ui.passkeys}
      sessions={ui.sessions}
      identities={ui.identities}
      dialog={ui.dialog}
      feedback={ui.feedback}
      handlers={handlers}
    />
  );
});

/** Why a invalid_code error happened, formatted with calm copy. */
function reasoning(reason: AuthErrorReason): string {
  return reasonCopy(reason).detail;
}
