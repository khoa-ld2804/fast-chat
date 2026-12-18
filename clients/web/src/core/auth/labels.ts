/* Calm user-facing copy for auth/security reasons, methods and time windows.
 * Components never print raw error codes; unknown reasons fall back to a
 * generic retry line (docs/10 §4, docs/12 §8). */

import type {
  AuthError,
  AuthErrorReason,
  AuthMethod,
  MfaMethod,
  StepUpMethod,
} from "./types.ts";

export interface ReasonCopy {
  title: string;
  detail: string;
}

const REASON_COPY: Record<AuthErrorReason, ReasonCopy> = {
  invalid_email: {
    title: "Check your email address",
    detail: "Use a complete address like you@example.com.",
  },
  invalid_password: {
    title: "Check your password",
    detail:
      "Passwords need 12–128 characters. Length matters more than symbols.",
  },
  invalid_handle: {
    title: "Check your handle",
    detail:
      "Use 3–32 lowercase letters, numbers or underscores; it cannot start or end with an underscore.",
  },
  invalid_display_name: {
    title: "Check your display name",
    detail: "Use 1–64 characters without control characters.",
  },
  invalid_passkey_name: {
    title: "Check the passkey name",
    detail: "Use 1–48 characters, for example “Work laptop”.",
  },
  invalid_code: {
    title: "That code didn’t match",
    detail:
      "Check the current 6-digit code from your authenticator app and try again.",
  },
  invalid_token: {
    title: "This link is no longer valid",
    detail:
      "Verification and reset links work once and expire. Request a fresh one below.",
  },
  invalid_grant: {
    title: "Sign-in couldn’t be completed",
    detail: "The sign-in request expired or was already used. Start again.",
  },
  invalid_request: {
    title: "Check the details and try again",
    detail: "Something in the request was incomplete.",
  },
  invalid_credentials: {
    title: "Email or password doesn’t match",
    detail:
      "Check both and try again. For your safety we don’t say which one was wrong.",
  },
  invalid_ceremony: {
    title: "This verification session expired",
    detail: "Start again to get a fresh prompt.",
  },
  email_not_verified: {
    title: "Verify your email first",
    detail: "We sent a link when you registered. Confirm it, then sign in.",
  },
  email_taken: {
    title: "That email can’t be used",
    detail: "Try signing in instead, or use a different address.",
  },
  handle_taken: {
    title: "That handle is taken",
    detail: "Try a small variation — letters, numbers or an underscore.",
  },
  step_up_required: {
    title: "Confirm it’s really you",
    detail:
      "This change needs a recent verification. Re-verify, then try again.",
  },
  rate_limited: {
    title: "Slow down for a moment",
    detail:
      "Too many attempts in a short time. Wait a little before trying again.",
  },
  overloaded: {
    title: "The service is busy",
    detail: "Nothing was lost. Try again in a few seconds.",
  },
  mfa_challenge_expired: {
    title: "This verification timed out",
    detail:
      "For your safety, start signing in again to get a fresh code prompt.",
  },
  ceremony_expired: {
    title: "This prompt expired",
    detail: "Start again to get a fresh one.",
  },
  passkey_exists: {
    title: "That passkey is already added",
    detail:
      "This device or security key is already registered on your account.",
  },
  passkey_limit: {
    title: "Passkey limit reached",
    detail:
      "You can keep up to 10 passkeys. Remove one you no longer use first.",
  },
  passkey_unsupported: {
    title: "Passkeys aren’t available here",
    detail:
      "This browser or connection can’t use passkeys. Try another sign-in method.",
  },
  last_auth_method: {
    title: "Keep at least one way to sign in",
    detail: "Add another method before removing your last one.",
  },
  identity_linked_elsewhere: {
    title: "That account is already linked",
    detail:
      "It’s connected to a different Fast Chat account. Unlink it there first.",
  },
  identity_not_linked: {
    title: "That account isn’t linked",
    detail: "It may already have been disconnected. Refresh and try again.",
  },
  oidc_link_required: {
    title: "Sign in with your password first",
    detail:
      "This email already has an account. Sign in, then connect single sign-on from Security.",
  },
  oidc_provider_unavailable: {
    title: "This sign-in provider is unavailable",
    detail: "Try again shortly or use another method.",
  },
  oidc_failed: {
    title: "Single sign-on wasn’t completed",
    detail:
      "The provider cancelled or couldn’t confirm. Try again or use another sign-in method.",
  },
  session_expired: {
    title: "Your session ended",
    detail: "Sign in again to continue.",
  },
  session_revoked: {
    title: "This session was signed out",
    detail: "Sign in again to continue.",
  },
  unauthenticated: {
    title: "Sign in to continue",
    detail: "Your session is missing or has ended.",
  },
  not_found: {
    title: "We couldn’t find that",
    detail: "It may have been removed. Refresh and try again.",
  },
};

const FALLBACK: ReasonCopy = {
  title: "Something went wrong",
  detail: "Try again in a moment.",
};

export function reasonCopy(
  reason: AuthErrorReason | string | undefined,
): ReasonCopy {
  if (reason && reason in REASON_COPY)
    return REASON_COPY[reason as AuthErrorReason];
  return FALLBACK;
}

/** Resolve an error object to copy; rate limits add the wait time. */
export function errorCopy(
  error: Pick<AuthError, "reason" | "retryAfterMs"> | null | undefined,
): ReasonCopy {
  if (!error) return FALLBACK;
  const base = reasonCopy(error.reason);
  if (
    (error.reason === "rate_limited" || error.reason === "overloaded") &&
    error.retryAfterMs
  ) {
    return {
      title: base.title,
      detail: `${base.detail} Try again in ${formatWait(error.retryAfterMs)}.`,
    };
  }
  return base;
}

export const AUTH_METHOD_LABELS: Record<AuthMethod | "recovery_code", string> =
  {
    password: "Password",
    passkey: "Passkey",
    oidc: "Single sign-on",
    recovery_code: "Recovery code",
  };

export const MFA_METHOD_LABELS: Record<MfaMethod, string> = {
  totp: "Authenticator app",
  recovery_code: "Recovery code",
};

export const STEP_UP_METHOD_LABELS: Record<StepUpMethod, string> = {
  passkey: "Use a passkey",
  password: "Enter your password",
  totp: "Authenticator code",
  recovery_code: "Recovery code",
  oidc: "Verify with single sign-on",
};

export const STEP_UP_METHOD_HINTS: Record<StepUpMethod, string> = {
  passkey: "Touch your security key or approve with this device.",
  password: "Confirm with the password you use to sign in.",
  totp: "Enter the current 6-digit code from your authenticator app.",
  recovery_code: "Use one of your saved single-use recovery codes.",
  oidc: "Open your identity provider in a new window to confirm.",
};

/** “4:07” — compact countdown for step-up / lockout windows. */
export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Human phrasing for short waits: “45 seconds”, “2 minutes”. */
export function formatWait(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) return `${seconds} second${seconds === 1 ? "" : "s"}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Friendly relative time for session and passkey rows (“Just now”, “2 h ago”). */
export function formatRelativeTime(timestamp: number, now: number): string {
  const diff = Math.max(0, now - timestamp);
  if (diff < 45_000) return "Just now";
  if (diff < HOUR) {
    const minutes = Math.max(1, Math.round(diff / MINUTE));
    return `${minutes} min ago`;
  }
  if (diff < DAY) {
    const hours = Math.round(diff / HOUR);
    return `${hours} h ago`;
  }
  if (diff < 7 * DAY) {
    const days = Math.round(diff / DAY);
    return `${days} d ago`;
  }
  const date = new Date(timestamp);
  const month = date.toLocaleString("en-US", { month: "short" });
  return `${month} ${date.getDate()}`;
}

/** Friendly “expires in” for a session. */
export function formatSessionExpiry(expiresAt: number, now: number): string {
  const remaining = Math.max(0, expiresAt - now);
  if (remaining >= DAY) {
    const days = Math.round(remaining / DAY);
    return `in ${days} day${days === 1 ? "" : "s"}`;
  }
  if (remaining >= HOUR)
    return `in ${Math.max(1, Math.round(remaining / HOUR))} h`;
  return `in ${Math.max(1, Math.round(remaining / MINUTE))} min`;
}

/** Device label fallback when neither device name nor UA is stored. */
export function describeDevice(
  deviceName: string,
  userAgent: string,
): { label: string; detail: string } {
  const label = deviceName.trim() || deviceFromUserAgent(userAgent);
  return {
    label,
    detail: userAgent ? shortUserAgent(userAgent) : "Unknown device",
  };
}

export function deviceFromUserAgent(userAgent: string): string {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "iOS device";
  if (/Android/i.test(userAgent)) return "Android device";
  if (/Macintosh|Mac OS X/i.test(userAgent)) return "Mac";
  if (/Windows/i.test(userAgent)) return "Windows PC";
  if (/Linux/i.test(userAgent)) return "Linux device";
  return "Web browser";
}

export function shortUserAgent(userAgent: string): string {
  const browser =
    /Firefox\/\d+/.exec(userAgent)?.[0] ??
    /Edg\/\d+/.exec(userAgent)?.[0] ??
    /Chrome\/\d+/.exec(userAgent)?.[0] ??
    /Version\/\d+(\.\d+)? Safari/.exec(userAgent)?.[0] ??
    "";
  const platform =
    /Windows NT [\d.]+/i.exec(userAgent)?.[0] ??
    /Mac OS X [\d_.]+/i.exec(userAgent)?.[0] ??
    /Android \d+/i.exec(userAgent)?.[0] ??
    (/Linux/i.test(userAgent) ? "Linux" : "");
  const parts = [
    browser.replace(/\/.*/, "") || "Browser",
    platform && platform !== "Linux"
      ? platform.replace(/Mac OS X [\d_.]+/i, "macOS")
      : platform,
  ];
  return parts.filter(Boolean).join(" · ");
}
