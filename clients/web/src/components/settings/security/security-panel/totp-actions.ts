/* TOTP enrollment, confirmation, recovery-code and disable/regenerate proof actions. */
import { $, type QRL } from "@qwik.dev/core";
import { errorCopy, reasonCopy } from "~/core/auth/labels";
import type { PendingSecurityAction } from "~/core/auth/types";
import { isTotpCodeFormat } from "~/core/auth/validation";
import { authActions, type SecurityData } from "~/data/auth/qwik";
import type { CoreActions } from "./core-actions";
import {
  emptyProof,
  errorMessage,
  fieldMessage,
  isFreshNow,
  reasoning,
  type SecurityUi,
} from "./state";

export interface TotpActions {
  startEnrollmentNow: QRL<() => Promise<void>>;
  requestTotpStart: QRL<() => Promise<void>>;
  confirmTotp: QRL<() => Promise<void>>;
  cancelTotpEnrollment: QRL<() => void>;
  openProof: QRL<(kind: "disable" | "regenerate") => void>;
  requestProof: QRL<(kind: "disable" | "regenerate") => Promise<void>>;
  proofSubmit: QRL<() => Promise<void>>;
  recoveryDone: QRL<() => void>;
}

type TotpDeps = Pick<
  CoreActions,
  | "refreshOverview"
  | "openStepUp"
  | "feedbackOk"
  | "feedbackError"
  | "feedbackInfo"
>;

export function createTotpActions(
  ui: SecurityUi,
  data: SecurityData,
  deps: TotpDeps,
): TotpActions {
  const { refreshOverview, openStepUp, feedbackOk, feedbackError, feedbackInfo } =
    deps;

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

  return {
    startEnrollmentNow,
    requestTotpStart,
    confirmTotp,
    cancelTotpEnrollment,
    openProof,
    requestProof,
    proofSubmit,
    recoveryDone,
  };
}
