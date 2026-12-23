/* OIDC identity link/unlink actions with freshness checks and step-up fallback. */
import { $, type QRL } from "@qwik.dev/core";
import type {
  OidcProvider,
  PendingSecurityAction,
} from "~/core/auth/types";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import { errorMessage, isFreshNow, type SecurityUi } from "./state";

export interface IdentityActions {
  requestIdentityUnlink: QRL<(providerId: string) => Promise<void>>;
  cancelIdentityUnlink: QRL<() => void>;
  unlinkIdentityNow: QRL<(providerId: string) => Promise<void>>;
  confirmIdentityUnlink: QRL<() => Promise<void>>;
  connectIdentityNow: QRL<(provider: OidcProvider) => Promise<void>>;
  requestIdentityConnect: QRL<(provider: OidcProvider) => Promise<void>>;
}

type IdentityDeps = Pick<
  CoreActions,
  "refreshOverview" | "openStepUp" | "feedbackOk" | "feedbackError"
>;

export function createIdentityActions(
  ui: SecurityUi,
  data: SecurityData,
  deps: IdentityDeps,
): IdentityActions {
  const { refreshOverview, openStepUp, feedbackOk, feedbackError } = deps;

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

  return {
    requestIdentityUnlink,
    cancelIdentityUnlink,
    unlinkIdentityNow,
    confirmIdentityUnlink,
    connectIdentityNow,
    requestIdentityConnect,
  };
}
