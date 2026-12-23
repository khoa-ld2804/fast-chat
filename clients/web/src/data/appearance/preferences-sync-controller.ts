/* Runtime controller for lightweight appearance preference synchronization.
 * Owns the single persisted pending DTO, in-memory status, optional debounced
 * auto-flush, pull/push reconciliation, conflict recovery, and listener hooks.
 * Transport-driven and DOM-free apart from injected storage/transport adapters. */
import {
  appearancePreferencesEqual,
  normalizeAppearancePreferences,
  type AppearancePreferences,
} from "../../core/appearance/preferences.ts";
import {
  createClientRequestId,
  errorMessage,
  isRecord,
  normalizeEchoedPreferences,
  normalizeVersion,
  parseEnvelope,
  parsePending,
  readConflict,
} from "./preferences-sync-codec.ts";
import {
  PENDING_PREFERENCES_KEY,
  type PendingPreferences,
  type PreferencesSyncConflict,
  type PreferencesSyncController,
  type PreferencesSyncOptions,
  type PreferencesSyncResult,
} from "./preferences-sync-types.ts";

export function createPreferencesSync(
  options: PreferencesSyncOptions = {},
): PreferencesSyncController {
  const key = PENDING_PREFERENCES_KEY;
  const storage = options.storage === undefined ? null : options.storage;
  const autoFlush = options.autoFlush ?? false;
  const debounceMs = options.debounceMs ?? 200;
  const now = options.now ?? (() => Date.now());

  let transport = options.transport ?? null;
  let onAdopt = options.onAdopt ?? null;
  let onConflict = options.onConflict ?? null;
  let readLocal = options.readLocal ?? null;
  let pending: PendingPreferences | null = null;
  let server: AppearancePreferences | null = null;
  let serverVersion = 0;
  let syncing = false;
  let lastSyncedAt: number | null = null;
  let error: string | null = null;
  let conflict: PreferencesSyncConflict | null = null;
  let needsReconcile = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<PreferencesSyncResult> | null = null;

  const readStorage = (): PendingPreferences | null => {
    if (!storage) return null;
    try {
      return parsePending(storage.getItem(key), now);
    } catch {
      return null;
    }
  };
  const writePending = (next: PendingPreferences | null): void => {
    if (!storage) return;
    try {
      if (next) storage.setItem(key, JSON.stringify(next));
      else storage.removeItem(key);
    } catch {
      /* Storage can be unavailable; the in-memory queue still pushes in this tab. */
    }
  };

  pending = readStorage();
  if (pending) {
    serverVersion = pending.expectedVersion;
    // Persist migrated fields (expectedVersion/clientRequestId) for stable retries.
    writePending(pending);
  }

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const scheduleFlush = (): void => {
    if (!autoFlush || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void flushPending();
    }, debounceMs);
  };

  const fail = (message: string, isConflict = false): PreferencesSyncResult => {
    error = message;
    return {
      ok: false,
      pending: pending !== null,
      preferences: null,
      version: serverVersion,
      error: message,
      ...(isConflict ? { conflict: true } : {}),
    };
  };

  // Pick up a queue written by another tab while this controller held none.
  const refreshPending = (): void => {
    if (!pending) {
      const stored = readStorage();
      if (stored) {
        pending = stored;
        serverVersion = Math.max(serverVersion, stored.expectedVersion);
      }
    }
  };

  const pullRemote = (): Promise<PreferencesSyncResult> => {
    if (!transport) return Promise.resolve(fail("Appearance sync is not configured"));
    if (typeof transport.pull !== "function") {
      return Promise.resolve(fail("Appearance pull is not supported by the transport"));
    }
    if (inflight) return inflight;

    const activeTransport = transport;
    syncing = true;
    const run = (async (): Promise<PreferencesSyncResult> => {
      let raw: unknown;
      try {
        raw = await activeTransport.pull!();
      } catch (caught) {
        syncing = false;
        inflight = null;
        return fail(errorMessage(caught));
      }
      syncing = false;
      inflight = null;

      const envelope = parseEnvelope(raw);
      if (!envelope) {
        return fail("Appearance sync returned an invalid preferences payload");
      }
      server = envelope.preferences;
      serverVersion = envelope.version;
      error = null;
      conflict = null;
      needsReconcile = false;
      lastSyncedAt = now();

      if (pending) {
        const local = readLocal?.() ?? null;
        if (appearancePreferencesEqual(pending.preferences, envelope.preferences)) {
          // Server already holds the local pending edit; nothing left to push.
          pending = null;
          clearTimer();
          writePending(null);
          if (local && !appearancePreferencesEqual(local, envelope.preferences)) {
            onAdopt?.(envelope.preferences);
          }
          return {
            ok: true,
            pending: false,
            preferences: envelope.preferences,
            version: serverVersion,
          };
        }
        // Rebase the local edit onto the current server version; keep its
        // idempotency key so the retry stays stable.
        pending = { ...pending, expectedVersion: envelope.version };
        writePending(pending);
        return {
          ok: true,
          pending: true,
          preferences: envelope.preferences,
          version: serverVersion,
        };
      }

      const local = readLocal?.() ?? null;
      if (!local || !appearancePreferencesEqual(local, envelope.preferences)) {
        onAdopt?.(envelope.preferences);
      }
      return {
        ok: true,
        pending: false,
        preferences: envelope.preferences,
        version: serverVersion,
      };
    })();

    inflight = run;
    pendingCleanup(run);
    return run;
  };

  function pendingCleanup(run: Promise<PreferencesSyncResult>): void {
    void run.then(
      () => {
        if (inflight === run) inflight = null;
      },
      () => {
        if (inflight === run) inflight = null;
      },
    );
  }

  const flushPending = (): Promise<PreferencesSyncResult> => {
    if (!transport) return Promise.resolve(fail("Appearance sync is not configured"));
    refreshPending();
    if (!pending) {
      return Promise.resolve({
        ok: true,
        pending: false,
        preferences: server,
        version: serverVersion,
      });
    }
    if (inflight) return inflight;

    return (async (): Promise<PreferencesSyncResult> => {
      // Conflict recovery: pull the canonical version/row first, then push the
      // local pending edit rebased onto that version (or clear if already equal).
      if (needsReconcile && typeof transport?.pull === "function") {
        const pulled = await pullRemote();
        if (!pulled.ok) return pulled;
        if (!pending) return pulled;
        if (!transport) return fail("Appearance sync is not configured");
        if (inflight) return inflight;
      }

      const activeTransport = transport;
      const attempt = pending;
      if (!activeTransport) return fail("Appearance sync is not configured");
      if (!attempt) {
        return {
          ok: true,
          pending: false,
          preferences: server,
          version: serverVersion,
        };
      }

      syncing = true;
      const run = (async (): Promise<PreferencesSyncResult> => {
        let raw: unknown;
        try {
          raw = await activeTransport.push(attempt.preferences, {
            expectedVersion: attempt.expectedVersion,
            clientRequestId: attempt.clientRequestId,
          });
        } catch (caught) {
          syncing = false;
          const message = errorMessage(caught);
          const detected = readConflict(caught);
          if (detected.conflict) {
            conflict = { currentVersion: detected.currentVersion, message };
            needsReconcile = true;
            // Without a pull transport, rebase directly onto the reported
            // current revision and let the next retry push with the same id.
            if (
              typeof activeTransport.pull !== "function" &&
              detected.currentVersion !== null &&
              pending
            ) {
              pending = { ...pending, expectedVersion: detected.currentVersion };
              serverVersion = Math.max(serverVersion, detected.currentVersion);
              writePending(pending);
            }
            onConflict?.({
              error: caught,
              currentVersion: detected.currentVersion,
              pending: pending ?? attempt,
            });
            return fail(message, true);
          }
          return fail(message);
        }

        const response = isRecord(raw) ? raw : null;
        const version = response ? normalizeVersion(response.version) : null;
        if (version === null) {
          syncing = false;
          return fail("Appearance sync returned an invalid version");
        }
        const echoed = response ? normalizeEchoedPreferences(response) : null;
        const remote = echoed ?? attempt.preferences;
        server = remote;
        serverVersion = version;
        error = null;
        conflict = null;
        needsReconcile = false;
        lastSyncedAt = now();
        syncing = false;

        if (pending && pending.revision === attempt.revision) {
          pending = null;
          clearTimer();
          writePending(null);
          if (!appearancePreferencesEqual(remote, attempt.preferences)) {
            onAdopt?.(remote);
          }
          return { ok: true, pending: false, preferences: remote, version };
        }

        if (pending) {
          // A newer edit landed while this push was in flight; rebase it onto
          // the version just acknowledged and keep it queued for the next push.
          pending = { ...pending, expectedVersion: version };
          writePending(pending);
          if (appearancePreferencesEqual(pending.preferences, remote)) {
            pending = null;
            clearTimer();
            writePending(null);
          } else {
            scheduleFlush();
          }
        }

        return { ok: true, pending: pending !== null, preferences: remote, version };
      })();

      inflight = run;
      pendingCleanup(run);
      return run;
    })();
  };

  const enqueue = (preferences: unknown): void => {
    const normalized = normalizeAppearancePreferences(preferences);
    if (pending && appearancePreferencesEqual(pending.preferences, normalized)) return;
    if (!pending && server && appearancePreferencesEqual(server, normalized)) return;
    const next: PendingPreferences = {
      preferences: normalized,
      revision: pending ? pending.revision + 1 : 1,
      updatedAt: now(),
      expectedVersion: pending ? pending.expectedVersion : serverVersion,
      clientRequestId: createClientRequestId(now()),
    };
    pending = next;
    error = null;
    writePending(next);
    scheduleFlush();
  };

  const sync = (): Promise<PreferencesSyncResult> => {
    if (!transport) return Promise.resolve(fail("Appearance sync is not configured"));
    refreshPending();
    if (pending) return flushPending();
    return pullRemote();
  };

  return {
    key,
    getPending: () => pending,
    getStatus: () => ({
      pending,
      server,
      version: serverVersion,
      syncing,
      lastSyncedAt,
      error,
      conflict,
      configured: transport !== null,
    }),
    setTransport: (next) => {
      transport = next;
    },
    setOnAdopt: (next) => {
      onAdopt = next;
    },
    setOnConflict: (next) => {
      onConflict = next;
    },
    setReadLocal: (next) => {
      readLocal = next;
    },
    enqueue,
    flushPending,
    sync,
    dispose: () => {
      clearTimer();
      transport = null;
    },
  };
}
