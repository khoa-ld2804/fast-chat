/* Browser-storage helpers for pending registration email and device identity. */
const PENDING_EMAIL_KEY = "chat.auth.pendingEmail.v1";

export function rememberPendingEmail(email: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PENDING_EMAIL_KEY, email.trim().toLowerCase());
    }
  } catch {
    /* storage unavailable */
  }
}

export function readPendingEmail(): string {
  try {
    if (typeof localStorage !== "undefined") {
      return localStorage.getItem(PENDING_EMAIL_KEY) ?? "";
    }
  } catch {
    /* storage unavailable */
  }
  return "";
}

const DEVICE_KEY = "chat.auth.device-id.v1";

export function readDeviceId(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const existing = localStorage.getItem(DEVICE_KEY);
      if (existing) return existing;
      const id = `web-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(DEVICE_KEY, id);
      return id;
    }
  } catch {
    /* ignore */
  }
  return "web";
}
