/* Pure auth/login state machine shared by auth UI and mock client tests. */
import type { ApiErrorShape, MfaChallenge, SessionGrant, User } from "./types";

export type AuthStatus =
  | "anonymous"
  | "authenticating"
  | "mfa_required"
  | "email_verification_required"
  | "authenticated"
  | "error";

export interface AuthState {
  status: AuthStatus;
  user: User | null;
  session: SessionGrant | null;
  mfaChallenge: MfaChallenge | null;
  pendingEmail: string | null;
  error: ApiErrorShape | null;
  stepUpExpiresAt: string | null;
}

export type AuthAction =
  | { type: "loginStarted"; email: string }
  | { type: "loginSucceeded"; session: SessionGrant }
  | { type: "mfaRequired"; challenge: MfaChallenge; email?: string }
  | { type: "mfaCompleted"; session: SessionGrant }
  | { type: "emailVerificationRequired"; email: string }
  | { type: "emailVerified" }
  | { type: "loginFailed"; error: ApiErrorShape }
  | { type: "registered"; email: string }
  | { type: "stepUpGranted"; stepUpExpiresAt: string }
  | { type: "sessionUpdated"; session: SessionGrant }
  | { type: "signedOut" }
  | { type: "clearError" };

export function createInitialAuthState(): AuthState {
  return {
    status: "anonymous",
    user: null,
    session: null,
    mfaChallenge: null,
    pendingEmail: null,
    error: null,
    stepUpExpiresAt: null,
  };
}

export function authReducer(state: AuthState, action: AuthAction): AuthState {
  switch (action.type) {
    case "loginStarted":
      return {
        ...state,
        status: "authenticating",
        pendingEmail: action.email,
        mfaChallenge: null,
        error: null,
      };
    case "loginSucceeded":
      return {
        ...state,
        status: "authenticated",
        user: action.session.user,
        session: action.session,
        mfaChallenge: null,
        pendingEmail: null,
        error: null,
        stepUpExpiresAt: action.session.stepUpExpiresAt ?? null,
      };
    case "mfaRequired":
      return {
        ...state,
        status: "mfa_required",
        mfaChallenge: action.challenge,
        pendingEmail: action.email ?? state.pendingEmail,
        error: null,
      };
    case "mfaCompleted":
      return {
        ...state,
        status: "authenticated",
        user: action.session.user,
        session: action.session,
        mfaChallenge: null,
        pendingEmail: null,
        error: null,
        stepUpExpiresAt: action.session.stepUpExpiresAt ?? null,
      };
    case "emailVerificationRequired":
      return {
        ...state,
        status: "email_verification_required",
        pendingEmail: action.email,
        user: null,
        session: null,
        mfaChallenge: null,
        error: null,
      };
    case "emailVerified":
      return {
        ...state,
        status: "anonymous",
        error: null,
      };
    case "loginFailed":
      return {
        ...state,
        status: "error",
        error: action.error,
        mfaChallenge: null,
      };
    case "registered":
      return {
        ...state,
        status: "email_verification_required",
        pendingEmail: action.email,
        user: null,
        session: null,
        error: null,
      };
    case "stepUpGranted":
      return {
        ...state,
        error: null,
        stepUpExpiresAt: action.stepUpExpiresAt,
        session: state.session
          ? { ...state.session, stepUpExpiresAt: action.stepUpExpiresAt }
          : state.session,
      };
    case "sessionUpdated":
      return {
        ...state,
        session: action.session,
        user: action.session.user,
        stepUpExpiresAt: action.session.stepUpExpiresAt ?? state.stepUpExpiresAt,
      };
    case "signedOut":
      return {
        ...createInitialAuthState(),
        status: "anonymous",
      };
    case "clearError":
      if (!state.error) return state;
      return {
        ...state,
        error: null,
        status: state.status === "error" ? "anonymous" : state.status,
      };
  }
}
