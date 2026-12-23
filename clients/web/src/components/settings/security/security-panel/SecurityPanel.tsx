/* Connected SecurityPanel module: owns the connected `SecurityPanel` component
 * and its `SecurityPanelProps` contract, wiring auth state/actions into the
 * pure `SecurityPanelView`. */
import {
  component$,
  isBrowser,
  useSignal,
  useStore,
  useVisibleTask$,
} from "@qwik.dev/core";
import type { PendingSecurityAction } from "~/core/auth/types";
import { authActions, useSecurityData } from "~/data/auth/qwik";
import { SecurityPanelView } from "../SecurityPanelView";
import { createCoreActions } from "./core-actions";
import {
  SecurityLoadErrorFallback,
  SecurityPanelLoading,
  SecuritySignInFallback,
} from "./fallbacks";
import { createHandlers } from "./handlers";
import { createIdentityActions } from "./identity-actions";
import { createPasskeyActions } from "./passkey-actions";
import { createPasswordActions } from "./password-actions";
import { createSessionActions } from "./session-actions";
import { createUi, type SecurityUi } from "./state";
import { createStepUpActions } from "./step-up-actions";
import { createTotpActions } from "./totp-actions";

export interface SecurityPanelProps {
  class?: string;
}

/**
 * Connected Security panel: binds the mock auth controller to the pure
 * `SecurityPanelView`, owns step-up gating, pending-action resume and all
 * unsaved form state. Mountable directly inside settings dialogs.
 */
export const SecurityPanel = component$<SecurityPanelProps>((props) => {
  const data = useSecurityData();
  const ui = useStore<SecurityUi>(createUi());
  const pending = useSignal<PendingSecurityAction | null>(null);

  const core = createCoreActions(ui, data, pending);
  const password = createPasswordActions(ui, data, core);
  const totp = createTotpActions(ui, data, core);
  const passkeys = createPasskeyActions(ui, data, core);
  const sessions = createSessionActions(ui, data, core);
  const identities = createIdentityActions(ui, data, core);
  const stepUp = createStepUpActions(ui, data, pending, {
    refreshOverview: core.refreshOverview,
    openStepUp: core.openStepUp,
    closeStepUp: core.closeStepUp,
    feedbackOk: core.feedbackOk,
    feedbackInfo: core.feedbackInfo,
    startEnrollmentNow: totp.startEnrollmentNow,
    openProof: totp.openProof,
    openPasskeyAdd: passkeys.openPasskeyAdd,
    unlinkIdentityNow: identities.unlinkIdentityNow,
    connectIdentityNow: identities.connectIdentityNow,
  });
  const handlers = createHandlers(ui, {
    core,
    password,
    totp,
    passkeys,
    sessions,
    identities,
    stepUp,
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

  if (
    data.snapshot.value.status === "loading" ||
    (data.loading.value && !data.overview.value && !data.error.value)
  ) {
    return <SecurityPanelLoading />;
  }

  if (data.snapshot.value.status !== "authenticated") {
    return <SecuritySignInFallback class={props.class} />;
  }

  if (!data.overview.value) {
    return (
      <SecurityLoadErrorFallback
        class={props.class}
        error={data.error.value}
        onRetry$={core.retryLoad}
      />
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
