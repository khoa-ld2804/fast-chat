/* Passkey enrollment and removal actions, including step-up and confirmation state. */
import { $, type QRL } from "@qwik.dev/core";
import type {
  PasskeyInfo,
  PendingSecurityAction,
} from "~/core/auth/types";
import { validatePasskeyName } from "~/core/auth/validation";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import { errorMessage, fieldMessage, isFreshNow, type SecurityUi } from "./state";

export interface PasskeyActions {
  openPasskeyAdd: QRL<() => void>;
  requestPasskeyAdd: QRL<() => Promise<void>>;
  cancelPasskeyAdd: QRL<() => void>;
  passkeySubmit: QRL<() => Promise<void>>;
  requestPasskeyRemove: QRL<(passkey: PasskeyInfo) => Promise<void>>;
  cancelPasskeyRemove: QRL<() => void>;
  confirmPasskeyRemove: QRL<() => Promise<void>>;
}

type PasskeyDeps = Pick<
  CoreActions,
  "refreshOverview" | "openStepUp" | "feedbackOk" | "feedbackError"
>;

export function createPasskeyActions(
  ui: SecurityUi,
  data: SecurityData,
  deps: PasskeyDeps,
): PasskeyActions {
  const { refreshOverview, openStepUp, feedbackOk, feedbackError } = deps;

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

  return {
    openPasskeyAdd,
    requestPasskeyAdd,
    cancelPasskeyAdd,
    passkeySubmit,
    requestPasskeyRemove,
    cancelPasskeyRemove,
    confirmPasskeyRemove,
  };
}
