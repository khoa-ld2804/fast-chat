/* Core SecurityPanel actions: overview refresh/retry, feedback and step-up dialog open/close. */
import { $, type QRL, type Signal } from "@qwik.dev/core";
import { availableStepUpMethods, pendingLabel } from "~/core/auth/flows";
import type { PendingSecurityAction } from "~/core/auth/types";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { SecurityUi } from "./state";

export interface CoreActions {
  refreshOverview: QRL<() => Promise<void>>;
  retryLoad: QRL<() => Promise<void>>;
  refreshOverviewNow: QRL<() => Promise<void>>;
  feedbackOk: QRL<(message: string) => void>;
  feedbackError: QRL<(message: string) => void>;
  feedbackInfo: QRL<(message: string) => void>;
  openStepUp: QRL<(action: PendingSecurityAction) => void>;
  closeStepUp: QRL<() => void>;
}

export function createCoreActions(
  ui: SecurityUi,
  data: SecurityData,
  pending: Signal<PendingSecurityAction | null>,
): CoreActions {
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

  return {
    refreshOverview,
    retryLoad,
    refreshOverviewNow,
    feedbackOk,
    feedbackError,
    feedbackInfo,
    openStepUp,
    closeStepUp,
  };
}
