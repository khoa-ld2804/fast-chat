import type { IconName } from "~/components/Icon";
import type {
  LinkedIdentity,
  MfaMethod,
  OidcProvider,
  PasskeyInfo,
  RecoveryCodeSource,
  SecurityOverview,
  SessionInfo,
  StepUpMethod,
  TotpEnrollment,
} from "~/core/auth/types";
import type { QRL } from "@qwik.dev/core";

/** Serializable form/state slices passed from the wrapper to the pure view. */
export interface PasswordFormState {
  open: boolean;
  current: string;
  next: string;
  confirm: string;
  busy: boolean;
  currentError?: string;
  nextError?: string;
  confirmError?: string;
  errorTitle?: string;
  errorDetail?: string;
}

export interface TotpConfirmError {
  title: string;
  detail: string;
  attemptsRemaining?: number;
}

export interface ProofFormState {
  kind: "disable" | "regenerate";
  method: MfaMethod;
  code: string;
  busy: boolean;
  errorTitle?: string;
  errorDetail?: string;
  attemptsRemaining?: number;
}

export interface RecoveryRevealState {
  source: RecoveryCodeSource;
  codes: string[];
}

export interface TotpSectionState {
  enrollment: TotpEnrollment | null;
  confirmCode: string;
  confirmBusy: boolean;
  confirmError?: TotpConfirmError;
  recovery: RecoveryRevealState | null;
  recoveryAck: boolean;
  proof: ProofFormState | null;
  /** Used only to tick the preview helper code + enrollment expiry. */
  now: number;
  /** Preview-only current code from the mock (never part of the real API). */
  previewCode?: string | null;
}

export interface PasskeySectionState {
  addOpen: boolean;
  name: string;
  busy: boolean;
  addError?: string;
  removingId: string | null;
  removeBusy: boolean;
}

export interface SessionSectionState {
  confirmRevokeId: string | null;
  confirmLogoutAll: boolean;
  busy: boolean;
}

export interface IdentitySectionState {
  unlinkingProvider: string | null;
  busyProvider: string | null;
}

export interface StepUpDialogState {
  open: boolean;
  pendingLabel: string | null;
  method: StepUpMethod;
  code: string;
  busy: boolean;
  errorTitle?: string;
  errorDetail?: string;
  attemptsRemaining?: number;
}

export interface SecurityFeedback {
  tone: "ok" | "error" | "info";
  message: string;
}

/** Pure view-model slices provided to every presentational security card. */
export interface SecurityCardsModel {
  overview: SecurityOverview;
  now: number;
  /** Fresh-auth window shown in the summary and step-up prompt. */
  stepUpExpiresAt: number | null;
  password: PasswordFormState;
  totp: TotpSectionState;
  passkeys: PasskeySectionState;
  sessions: SessionSectionState;
  identities: IdentitySectionState;
}

export interface SecurityHandlers {
  onVerifyNow$: QRL<() => void>;
  /* Password */
  onPasswordOpen$: QRL<() => void>;
  onPasswordCancel$: QRL<() => void>;
  onPasswordCurrent$: QRL<(value: string) => void>;
  onPasswordNext$: QRL<(value: string) => void>;
  onPasswordConfirm$: QRL<(value: string) => void>;
  onPasswordSubmit$: QRL<() => void>;
  /* Authenticator / TOTP */
  onTotpStart$: QRL<() => void>;
  onTotpCode$: QRL<(value: string) => void>;
  onTotpConfirm$: QRL<() => void>;
  onTotpCancel$: QRL<() => void>;
  onTotpRestart$: QRL<() => void>;
  onRecoveryAck$: QRL<(checked: boolean) => void>;
  onRecoveryDone$: QRL<() => void>;
  onProofOpen$: QRL<(kind: "disable" | "regenerate") => void>;
  onProofMethod$: QRL<(method: MfaMethod) => void>;
  onProofCode$: QRL<(code: string) => void>;
  onProofCancel$: QRL<() => void>;
  onProofSubmit$: QRL<() => void>;
  /* Passkeys */
  onPasskeyOpen$: QRL<() => void>;
  onPasskeyName$: QRL<(value: string) => void>;
  onPasskeyCancel$: QRL<() => void>;
  onPasskeySubmit$: QRL<() => void>;
  onPasskeyRemove$: QRL<(passkey: PasskeyInfo) => void>;
  onPasskeyRemoveCancel$: QRL<() => void>;
  onPasskeyRemoveConfirm$: QRL<() => void>;
  /* Sessions */
  onSessionRevoke$: QRL<(session: SessionInfo) => void>;
  onSessionRevokeCancel$: QRL<() => void>;
  onSessionRevokeConfirm$: QRL<() => void>;
  onLogoutAll$: QRL<() => void>;
  onLogoutAllCancel$: QRL<() => void>;
  onLogoutAllConfirm$: QRL<() => void>;
  /* Identities */
  onIdentityUnlink$: QRL<(providerId: string) => void>;
  onIdentityUnlinkCancel$: QRL<() => void>;
  onIdentityUnlinkConfirm$: QRL<() => void>;
  onIdentityConnect$: QRL<(provider: OidcProvider) => void>;
  /* Step-up dialog */
  onStepUpMethod$: QRL<(method: StepUpMethod) => void>;
  onStepUpCode$: QRL<(code: string) => void>;
  onStepUpSubmit$: QRL<() => void>;
  onStepUpCancel$: QRL<() => void>;
  onSignInAgain$: QRL<() => void>;
}

export interface SecurityPanelViewProps extends SecurityCardsModel {
  feedback: SecurityFeedback | null;
  dialog: StepUpDialogState;
  handlers: SecurityHandlers;
  class?: string;
}

export type { IconName, LinkedIdentity };
