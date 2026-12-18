/* Qwik-facing mock API access.
 * SSR never shares mutable state: `getMockApi()` returns a fresh seeded
 * instance when no browser exists (or when no singleton was created yet).
 * Browser creates one pinned singleton backed by localStorage; tests use
 * `createFreshMockApi` / `createMockBackend` directly.
 *
 * Never hold the API (a graph of functions) in `useConstant`/serializable
 * component state: Qwik would try to serialize it during SSR/hydration. The
 * hook therefore exposes a browser-only `NoSerialize` signal populated from a
 * visible task, and the chat adapter obtains the singleton inside its own
 * client-only task. */
import {
  isBrowser,
  noSerialize,
  useSignal,
  useVisibleTask$,
  type NoSerialize,
  type Signal,
} from "@qwik.dev/core";
import { createTransportClient } from "../../core/api/client";
import type { ChatApi } from "../../core/api/types";
import { configurePreferencesTransport } from "../appearance/preferences-sync";
import { createChatPreferencesTransport } from "./preferences-transport";
import { createRemoteChatApi } from "./remote";
import { getAuthToken, isRemoteMode } from "./remote-config";
import {
  createMockBackend,
  createMockTransport,
  DEMO_EMAIL,
  DEMO_PASSWORD,
  type MockBackendOptions,
  type MockChatBackend,
} from "./mock-backend";

interface BrowserMockState {
  backend: MockChatBackend;
  api: ChatApi;
}

let browserState: BrowserMockState | null = null;
let remoteApi: ChatApi | null = null;

function build(options: MockBackendOptions = {}): BrowserMockState {
  const backend = createMockBackend(options);
  const api = createTransportClient(createMockTransport(backend));
  return { backend, api };
}

/** Fresh state + API. Always safe in SSR; never reuses global state. */
export function createFreshMockApi(options: MockBackendOptions = {}): ChatApi {
  return build(options).api;
}

/** Real ConnectRPC client singleton (browser only; fresh per SSR call). */
export function createRealApi(): ChatApi {
  if (!isBrowser) return createRemoteChatApi();
  if (!remoteApi) remoteApi = createRemoteChatApi();
  return remoteApi;
}

/** True when the app talks to the real backend (default in browser). */
export function isRealApiMode(): boolean {
  return isRemoteMode();
}

/** Active client for the current mode: real backend by default, mock when
 * explicitly requested (`VITE_CHAT_MODE=mock` / `chat.api.mode=mock`). */
export function getMockApi(options: MockBackendOptions = {}): ChatApi {
  if (!isBrowser) return createFreshMockApi(options);
  if (isRemoteMode()) return createRealApi();
  if (!browserState) browserState = build(options);
  return browserState.api;
}

export function getMockBackend(options: MockBackendOptions = {}): MockChatBackend {
  if (!isBrowser) return createMockBackend(options);
  if (!browserState) browserState = build(options);
  return browserState.backend;
}

export function resetBrowserMockApi(): void {
  browserState = null;
  remoteApi = null;
}

/** Wire the shared appearance sync controller to the mock session API. */
export function wireMockPreferences(api: ChatApi): void {
  if (!isBrowser) return;
  configurePreferencesTransport(createChatPreferencesTransport(api));
}

/**
 * Ensure the browser mock backend has an authenticated demo session so
 * preference sync and the chat-store mirror sink can mutate data. Idempotent:
 * a persisted or in-memory active token short-circuits via `getMe`.
 */
export async function ensureMockApiSession(api: ChatApi): Promise<void> {
  if (!isBrowser) return;
  if (isRemoteMode()) {
    // Real backend: never auto-login the demo account. The auth controller
    // owns the token; just validate it when present.
    if (!getAuthToken()) return;
    try {
      await api.session.getMe();
    } catch {
      /* invalid/expired token is handled by the auth controller */
    }
    return;
  }
  try {
    await api.session.getMe();
    return;
  } catch {
    /* No active session (fresh state or expired token). */
  }
  try {
    await api.auth.loginEmail({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      deviceId: "web_preview_demo",
      deviceName: "Preview browser",
    });
  } catch {
    /* Variant accounts (MFA) are not required for the mock mirror. */
  }
}

/**
 * Qwik component helper: a browser-only, non-serializable API handle.
 * Returns `undefined` during SSR and after hydration until the visible task
 * creates the singleton, so callers must null-check it.
 */
export function useMockApi(): Signal<NoSerialize<ChatApi> | undefined> {
  const api = useSignal<NoSerialize<ChatApi> | undefined>();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    let cancelled = false;
    const client = getMockApi();
    api.value = noSerialize(client);
    void ensureMockApiSession(client).then(() => {
      if (cancelled) return;
      wireMockPreferences(client);
    });
    cleanup(() => {
      cancelled = true;
    });
  });

  return api;
}
