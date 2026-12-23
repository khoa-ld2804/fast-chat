/* SecurityPanel UI store shape, form defaults, freshness checks and auth message helpers. */
import { errorCopy, reasonCopy } from "~/core/auth/labels";
import { isStepUpFresh } from "~/core/auth/flows";
import type {
  AuthError,
  AuthErrorReason,
  AuthSnapshot,
} from "~/core/auth/types";
import type {
  PasskeySectionState,
  PasswordFormState,
  ProofFormState,
  SecurityFeedback,
  SessionSectionState,
  StepUpDialogState,
  TotpSectionState,
} from "../types";

export interface SecurityUi {
  password: PasswordFormState;
  totp: TotpSectionState;
  passkeys: PasskeySectionState;
  sessions: SessionSectionState;
  identities: { unlinkingProvider: string | null; busyProvider: string | null };
  dialog: StepUpDialogState;
  feedback: SecurityFeedback | null;
}

export function emptyPassword(open = false): PasswordFormState {
  return { open, current: "", next: "", confirm: "", busy: false };
}

export function emptyProof(kind: "disable" | "regenerate"): ProofFormState {
  return { kind, method: "totp", code: "", busy: false };
}

export function createUi(): SecurityUi {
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

export function isFreshNow(
  snapshot: AuthSnapshot,
  overview: { stepUpExpiresAt: number | null } | null,
): boolean {
  const expiresAt =
    overview?.stepUpExpiresAt ?? snapshot.stepUpExpiresAt ?? null;
  return isStepUpFresh(expiresAt, Date.now());
}

export function errorMessage(error: AuthError): string {
  const copy = errorCopy(error);
  return `${copy.title} ${copy.detail}`;
}

export function fieldMessage(reason: AuthErrorReason): string {
  return reasonCopy(reason).detail;
}

/** Why a invalid_code error happened, formatted with calm copy. */
export function reasoning(reason: AuthErrorReason): string {
  return reasonCopy(reason).detail;
}
