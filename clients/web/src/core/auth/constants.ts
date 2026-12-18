/* Auth limits from docs/10 §3.1 and docs/12. Shared by the mock adapter, UI
 * validation and tests so client and mock never drift. */

export const HANDLE_MIN = 3;
export const HANDLE_MAX = 32;

export const DISPLAY_NAME_MAX = 64;
export const PASSKEY_NAME_MAX = 48;

export const EMAIL_MIN_BYTES = 3;
export const EMAIL_MAX_BYTES = 254;

export const PASSWORD_MIN_BYTES = 12;
export const PASSWORD_MAX_BYTES = 128;

export const STEP_UP_WINDOW_MS = 5 * 60 * 1000;
export const MFA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
export const TOTP_ENROLLMENT_TTL_MS = 10 * 60 * 1000;
export const EMAIL_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
export const AUTH_CODE_TTL_MS = 60 * 1000;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const DEVICE_ID_MAX = 64;

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_PREFIX = "ctr1_";
export const RECOVERY_CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const MAX_MFA_ATTEMPTS = 5;
export const MAX_PASSKEYS = 10;
export const MAX_SESSIONS = 20;

export const LOGIN_FAILURE_LIMIT = 5;
export const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;

export const PASSKEY_TRANSPORTS = [
  "internal",
  "hybrid",
  "usb",
  "nfc",
  "ble",
] as const;
