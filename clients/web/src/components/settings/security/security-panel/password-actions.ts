/* Password change form actions: open/clear, validation and step-up handling. */
import { $, type QRL } from "@qwik.dev/core";
import { errorCopy } from "~/core/auth/labels";
import { validatePassword } from "~/core/auth/validation";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import { emptyPassword, fieldMessage, type SecurityUi } from "./state";

export interface PasswordActions {
  clearPassword: QRL<() => void>;
  openPassword: QRL<() => void>;
  passwordSubmit: QRL<() => Promise<void>>;
}

type PasswordDeps = Pick<
  CoreActions,
  "refreshOverview" | "openStepUp" | "feedbackOk"
>;

export function createPasswordActions(
  ui: SecurityUi,
  data: SecurityData,
  deps: PasswordDeps,
): PasswordActions {
  const { refreshOverview, openStepUp, feedbackOk } = deps;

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

  return { clearPassword, openPassword, passwordSubmit };
}
