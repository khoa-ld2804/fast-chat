/* Shared, SSR-safe configuration + session token storage for the real
 * ConnectRPC backend. No Qwik / DOM access at module load. */

export type ChatApiMode = "remote" | "mock";

export const AUTH_TOKEN_STORAGE_KEY = "chat.auth.token.v1";
export const AUTH_CHANGE_EVENT = "chat:auth-change";

type EnvRecord = Record<string, string | boolean | undefined>;

function env(): EnvRecord {
  try {
    const meta = import.meta as unknown as { env?: EnvRecord };
    return meta?.env ?? {};
  } catch {
    return {};
  }
}

/** Explicit mode switch: `VITE_CHAT_MODE=mock`, `VITE_CHAT_MOCK=1`, or a
 * per-browser override in localStorage (`chat.api.mode`). Default = remote. */
export function resolveChatApiMode(): ChatApiMode {
  const e = env();
  const flag = String(e.VITE_CHAT_MODE ?? "").trim().toLowerCase();
  const mockFlag = String(e.VITE_CHAT_MOCK ?? "").trim().toLowerCase();
  if (e.VITE_CHAT_PREVIEW === "1" && flag === "") {
    // Preview builds still default to the real backend.
  }
  if (flag === "mock" || mockFlag === "1" || mockFlag === "true") return "mock";
  if (flag === "remote" || flag === "real") return "remote";
  if (typeof localStorage !== "undefined") {
    try {
      const override = localStorage.getItem("chat.api.mode");
      if (override === "mock" || override === "remote") return override;
    } catch {
      /* storage may be unavailable */
    }
  }
  return "remote";
}

export function isRemoteMode(): boolean {
  return resolveChatApiMode() === "remote";
}

/** Base URL for ConnectRPC: env override, else `<hostname>:58080` (http). */
export function resolveChatApiUrl(): string {
  const e = env();
  const configured = typeof e.VITE_CHAT_API_URL === "string" ? e.VITE_CHAT_API_URL.trim() : "";
  if (configured) return configured.replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.location?.hostname) {
    const injected = (window as unknown as { __CHAT_API_URL__?: string }).__CHAT_API_URL__;
    if (typeof injected === "string" && injected.trim()) return injected.trim().replace(/\/+$/, "");
    const protocol = window.location.protocol === "https:" ? "https:" : "http:";
    return `${protocol}//${window.location.hostname}:58080`;
  }
  return "http://127.0.0.1:58080";
}

/* --------------------------- token storage ---------------------------- */

let memoryToken: string | null = null;
let tokenLoaded = false;

function safeStorage(): Storage | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    /* ignore sandboxed storage */
  }
  return null;
}

export function getAuthToken(): string | null {
  const storage = safeStorage();
  if (storage) {
    try {
      const stored = storage.getItem(AUTH_TOKEN_STORAGE_KEY);
      if (stored) {
        memoryToken = stored;
        tokenLoaded = true;
        return stored;
      }
      if (tokenLoaded) return memoryToken;
      tokenLoaded = true;
      return null;
    } catch {
      /* fall through to memory */
    }
  }
  return memoryToken;
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  tokenLoaded = true;
  const storage = safeStorage();
  if (storage) {
    try {
      if (token) storage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
      else storage.removeItem(AUTH_TOKEN_STORAGE_KEY);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(AUTH_CHANGE_EVENT, { detail: { token: !!token } }));
      }
    } catch {
      /* ignore */
    }
  }
}
