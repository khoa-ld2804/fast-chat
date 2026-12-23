/* Active-session revocation and logout-all actions with confirmation state. */
import { $, type QRL } from "@qwik.dev/core";
import type { SessionInfo } from "~/core/auth/types";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import { errorMessage, type SecurityUi } from "./state";

export interface SessionActions {
  requestSessionRevoke: QRL<(session: SessionInfo) => void>;
  cancelSessionRevoke: QRL<() => void>;
  confirmSessionRevoke: QRL<() => Promise<void>>;
  requestLogoutAll: QRL<() => void>;
  cancelLogoutAll: QRL<() => void>;
  confirmLogoutAll: QRL<() => Promise<void>>;
}

type SessionDeps = Pick<
  CoreActions,
  "refreshOverviewNow" | "feedbackOk" | "feedbackError"
>;

export function createSessionActions(
  ui: SecurityUi,
  data: SecurityData,
  deps: SessionDeps,
): SessionActions {
  const { refreshOverviewNow, feedbackOk, feedbackError } = deps;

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

  return {
    requestSessionRevoke,
    cancelSessionRevoke,
    confirmSessionRevoke,
    requestLogoutAll,
    cancelLogoutAll,
    confirmLogoutAll,
  };
}
