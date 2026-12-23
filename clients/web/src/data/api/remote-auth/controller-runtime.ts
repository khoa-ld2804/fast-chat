/* Shared auth-snapshot state, session hydration, and grant/error transitions. */
import {
  INITIAL_AUTH_SNAPSHOT,
  type AuthMe,
  type AuthResult,
  type AuthSnapshot,
  type SessionGrant,
} from "../../../core/auth/types.ts";
import { deviceLabelFromUserAgent } from "../../../core/auth/flows.ts";
import { getAuthToken, setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { ANONYMOUS, SESSION_ENDING } from "./constants.ts";

export interface RemoteAuthRuntime {
  getSnapshot(): AuthSnapshot;
  subscribe(listener: (snapshot: AuthSnapshot) => void): () => void;
  hydrate(): void;
  reloadFromStorage(): void;
  getDevice(): { deviceId: string; deviceName: string };
  emit(next: AuthSnapshot): void;
  setAnonymous(): void;
  acceptGrant(grant: SessionGrant): void;
  settle<T>(result: AuthResult<T>): AuthResult<T>;
  touch(): void;
}

export function createRemoteAuthRuntime(
  backend: RemoteAuthBackend,
): RemoteAuthRuntime {
  const listeners = new Set<(snapshot: AuthSnapshot) => void>();
  let snapshot: AuthSnapshot = INITIAL_AUTH_SNAPSHOT;
  let hydrated = false;

  function emit(next: AuthSnapshot): void {
    snapshot = next;
    for (const listener of listeners) listener(snapshot);
  }

  function setAnonymous(): void {
    setAuthToken(null);
    emit(ANONYMOUS);
  }

  function snapshotFromGrant(grant: SessionGrant): AuthSnapshot {
    return {
      status: "authenticated",
      user: grant.user,
      session: {
        sessionId: grant.sessionId,
        expiresAt: grant.expiresAt,
        user: grant.user,
        authMethod: grant.authMethod,
        mfaVerified: grant.mfaVerified,
        emailVerified: grant.emailVerified,
        stepUpExpiresAt: grant.stepUpExpiresAt,
      },
      stepUpExpiresAt: grant.stepUpExpiresAt,
    };
  }

  function snapshotFromMe(me: AuthMe): AuthSnapshot {
    return {
      status: "authenticated",
      user: me.user,
      session: {
        sessionId: me.session.id,
        expiresAt: me.session.expiresAt,
        user: me.user,
        authMethod: me.session.authMethod,
        mfaVerified: me.session.mfaVerified,
        emailVerified: me.user.emailVerified,
        stepUpExpiresAt: me.stepUpExpiresAt || 0,
      },
      stepUpExpiresAt: me.stepUpExpiresAt || null,
    };
  }

  function acceptGrant(grant: SessionGrant): void {
    setAuthToken(grant.token);
    emit(snapshotFromGrant(grant));
  }

  function settle<T>(result: AuthResult<T>): AuthResult<T> {
    if (!result.ok && SESSION_ENDING.has(result.error.reason)) setAnonymous();
    return result;
  }

  function touch(): void {
    if (snapshot.status !== "authenticated") return;
    emit({ ...snapshot });
  }

  const userAgent = () =>
    typeof navigator !== "undefined" ? navigator.userAgent : "";

  function getDevice(): { deviceId: string; deviceName: string } {
    return {
      deviceId: backend.ensureDeviceId(),
      deviceName: deviceLabelFromUserAgent(userAgent()),
    };
  }

  async function loadSession(): Promise<void> {
    const token = getAuthToken();
    if (!token) {
      emit(ANONYMOUS);
      return;
    }
    const result = await backend.resume(token);
    if (result.ok) {
      emit(snapshotFromMe(result.value));
    } else if (SESSION_ENDING.has(result.error.reason)) {
      setAnonymous();
    } else {
      // Network failure: keep token, report unauthenticated for now.
      emit(ANONYMOUS);
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    hydrate() {
      if (hydrated) return;
      hydrated = true;
      backend.ensureDeviceId();
      void loadSession();
    },
    reloadFromStorage() {
      hydrated = true;
      void loadSession();
    },
    getDevice,
    emit,
    setAnonymous,
    acceptGrant,
    settle,
    touch,
  };
}
