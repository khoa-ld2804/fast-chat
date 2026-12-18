/* Qwik hooks binding the auth controller to component state (SSR-safe).
 * All storage/session access lives behind `data/auth`; components only see
 * serializable snapshots and the controller's return values. */

import {
  isBrowser,
  useSignal,
  useVisibleTask$,
  type Signal,
} from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
import {
  INITIAL_AUTH_SNAPSHOT,
  type AuthError,
  type AuthSnapshot,
  type PreviewMail,
  type SecurityOverview,
} from "~/core/auth/types";
import {
  AUTH_TOKEN_KEY,
  getAuthController,
  type AuthController,
} from "./controller.ts";
import { AUTH_STORAGE_KEY } from "./backend.ts";

export type { AuthController } from "./controller";
export { createAuthController, getAuthController } from "./controller";

/** Auth controller singleton for imperative handlers in components. */
export function authActions(): AuthController {
  return getAuthController();
}

/** Configured OIDC providers in display order (mock list until server wire). */
export function authOidcProviders() {
  return getAuthController().backend.listOidcProviders();
}

/**
 * Subscribe to the current session snapshot. SSR renders `loading`; the
 * visible task hydrates from localStorage, confirms with the mock backend
 * and follows revocation / cross-tab sign-out.
 */
export function useAuth(): Signal<AuthSnapshot> {
  const snapshot = useSignal<AuthSnapshot>(INITIAL_AUTH_SNAPSHOT);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const client = getAuthController();
    const apply = (next: AuthSnapshot) => {
      snapshot.value = { ...next };
    };
    client.hydrate();
    apply(client.getSnapshot());
    const unsubscribe = client.subscribe(apply);
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === AUTH_TOKEN_KEY ||
        event.key === AUTH_STORAGE_KEY
      ) {
        client.reloadFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
    });
  });

  return snapshot;
}

export interface SecurityData {
  snapshot: Signal<AuthSnapshot>;
  overview: Signal<SecurityOverview | null>;
  error: Signal<AuthError | null>;
  loading: Signal<boolean>;
}

/**
 * Live security overview for the authenticated user. Automatically reloads
 * whenever a controller action touches the session (step-up, sessions,
 * passkeys, TOTP, identities) and empties on sign-out.
 */
export function useSecurityData(): SecurityData {
  const snapshot = useAuth();
  const overview = useSignal<SecurityOverview | null>(null);
  const error = useSignal<AuthError | null>(null);
  const loading = useSignal(true);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!isBrowser) return;
    const current = track(() => snapshot.value);
    const client = getAuthController();
    if (current.status !== "authenticated") {
      overview.value = null;
      error.value = null;
      loading.value = false;
      return;
    }
    if (overview.value === null) loading.value = true;
    const result = client.getSecurityOverview();
    if (result.ok) {
      overview.value = result.value;
      error.value = null;
    } else {
      overview.value = null;
      error.value = result.error;
    }
    loading.value = false;
  });

  return { snapshot, overview, error, loading };
}

/** Ticking clock for countdowns; `0` on the server so SSR stays deterministic. */
export function useNow(intervalMs = 1000): Signal<number> {
  const now = useSignal(0);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    now.value = Date.now();
    const timer = window.setInterval(() => {
      now.value = Date.now();
    }, intervalMs);
    cleanup(() => window.clearInterval(timer));
  });

  return now;
}

/**
 * Mock-only preview inbox for one email (or all mail when omitted). Lets the
 * offline preview reach verification/reset links without a network; never
 * rendered as if a real email was sent.
 */
export function usePreviewOutbox(
  email?: Signal<string>,
): Signal<PreviewMail[]> {
  const mail = useSignal<PreviewMail[]>([]);
  const snapshot = useAuth();

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!isBrowser) return;
    track(() => snapshot.value);
    const address = email ? track(() => email.value) : undefined;
    const client = getAuthController();
    const apply = () => {
      mail.value = client.backend.previewOutbox(
        address ? address.trim() : undefined,
      );
    };
    apply();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === AUTH_STORAGE_KEY) apply();
    };
    window.addEventListener("storage", onStorage);
    cleanup(() => window.removeEventListener("storage", onStorage));
  });

  return mail;
}

/** Resolve a browser-persisted mock TOTP hint; null outside a session. */
export function authPreviewTotp(): {
  code: string;
  secondsRemaining: number;
} | null {
  if (!isBrowser) return null;
  try {
    return getAuthController().backend.previewTotpForCurrent();
  } catch {
    return null;
  }
}

/**
 * Current URL fragment (`#…`) for token-consuming auth screens. Follows both
 * Qwik Router client navigations and plain hash/history changes; stays ""
 * during SSR so the first render is deterministic.
 */
export function useRouteHash(): Signal<string | null> {
  const location = useLocation();
  const hash = useSignal<string | null>(null);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    if (!isBrowser) return;
    const routerHref = track(() => location.url.href);
    const sync = () => {
      hash.value = window.location.hash;
    };
    let routerHash = "";
    if (routerHref) {
      try {
        routerHash = new URL(routerHref, window.location.origin).hash;
      } catch {
        routerHash = "";
      }
    }
    hash.value = window.location.hash || routerHash;
    window.addEventListener("hashchange", sync);
    window.addEventListener("popstate", sync);
    cleanup(() => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("popstate", sync);
    });
  });

  return hash;
}
