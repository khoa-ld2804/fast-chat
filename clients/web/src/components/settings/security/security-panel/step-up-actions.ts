/* Step-up verification actions: challenge submission, resume of pending actions and sign-out. */
import { $, isBrowser, type QRL, type Signal } from "@qwik.dev/core";
import { availableStepUpMethods } from "~/core/auth/flows";
import { errorCopy } from "~/core/auth/labels";
import type {
  AuthError,
  OidcProvider,
  PendingSecurityAction,
  StepUpProof,
} from "~/core/auth/types";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import type { SecurityUi } from "./state";

export interface StepUpSources {
  startEnrollmentNow: QRL<() => Promise<void>>;
  openProof: QRL<(kind: "disable" | "regenerate") => void>;
  openPasskeyAdd: QRL<() => void>;
  unlinkIdentityNow: QRL<(providerId: string) => Promise<void>>;
  connectIdentityNow: QRL<(provider: OidcProvider) => Promise<void>>;
}

export interface StepUpActions {
  stepUpSubmit: QRL<() => Promise<void>>;
  requestVerifyNow: QRL<() => Promise<void>>;
  signInAgain: QRL<() => void>;
}

type StepUpDeps = StepUpSources &
  Pick<
    CoreActions,
    "refreshOverview" | "openStepUp" | "closeStepUp" | "feedbackOk" | "feedbackInfo"
  >;

export function createStepUpActions(
  ui: SecurityUi,
  data: SecurityData,
  pending: Signal<PendingSecurityAction | null>,
  deps: StepUpDeps,
): StepUpActions {
  const {
    refreshOverview,
    openStepUp,
    closeStepUp,
    feedbackOk,
    feedbackInfo,
    startEnrollmentNow,
    openProof,
    openPasskeyAdd,
    unlinkIdentityNow,
    connectIdentityNow,
  } = deps;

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

  return { stepUpSubmit, requestVerifyNow, signInAgain };
}
