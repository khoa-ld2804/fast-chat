/* Lightweight appearance sync: local cache stays authoritative offline, one
 * pending DTO is queued in localStorage, remote owns serialization.
 * Maps directly onto SessionService.GetPreferences / UpdatePreferences:
 * envelopes carry the optimistic-concurrency `version`, pushes carry
 * `expectedVersion` + a persisted idempotency `clientRequestId`.
 * Pure module (no Qwik/browser imports at top level) so Node tests drive it. */
import {
  appearancePreferencesEqual,
  normalizeAppearancePreferences,
  type AppearancePreferences,
  type PreferencesEnvelope,
} from "../../core/appearance/preferences.ts";

export type { PreferencesEnvelope };

export const PENDING_PREFERENCES_KEY = "chat.design.pending.v1";

/** Optimistic concurrency token + idempotency key sent to UpdatePreferences. */
export interface UpdatePreferencesMeta {
  expectedVersion: number;
  clientRequestId: string;
}

export interface PreferencesPushResult {
  version: number;
  /** Optional full UserPreferences appearance if the server echoes one back. */
  preferences?: AppearancePreferences;
}

/** Minimal transport adapter; a Connect client wires to Get/UpdatePreferences. */
export interface PreferencesTransport {
  pull?(): Promise<PreferencesEnvelope>;
  push(preferences: AppearancePreferences, meta: UpdatePreferencesMeta): Promise<PreferencesPushResult>;
}

export interface PendingPreferences {
  preferences: AppearancePreferences;
  /** Local queue revision (monotonic per edit; coalesces in-flight changes). */
  revision: number;
  updatedAt: number;
  /** Last server version observed; sent as UpdatePreferences.expected_version. */
  expectedVersion: number;
  /** Idempotency key (UUIDv7-like, [A-Za-z0-9_-]{1,64}); stable across retries. */
  clientRequestId: string;
}

export interface PreferencesSyncConflict {
  currentVersion: number | null;
  message: string;
}

export interface PreferencesConflictInfo {
  error: unknown;
  currentVersion: number | null;
  pending: PendingPreferences;
}

export interface PreferencesSyncStatus {
  pending: PendingPreferences | null;
  server: AppearancePreferences | null;
  version: number;
  syncing: boolean;
  lastSyncedAt: number | null;
  error: string | null;
  conflict: PreferencesSyncConflict | null;
  configured: boolean;
}

export interface PreferencesSyncResult {
  ok: boolean;
  pending: boolean;
  preferences: AppearancePreferences | null;
  version: number;
  error?: string;
  conflict?: boolean;
}

export interface PreferencesSyncOptions {
  storage?: SyncStorage | null;
  transport?: PreferencesTransport | null;
  autoFlush?: boolean;
  debounceMs?: number;
  now?: () => number;
  readLocal?: () => AppearancePreferences | null;
  onAdopt?: (preferences: AppearancePreferences) => void;
  /** Called when UpdatePreferences rejects with a version conflict. */
  onConflict?: (info: PreferencesConflictInfo) => void;
}

export interface PreferencesSyncController {
  readonly key: string;
  getPending(): PendingPreferences | null;
  getStatus(): PreferencesSyncStatus;
  setTransport(transport: PreferencesTransport | null): void;
  setOnAdopt(onAdopt: ((preferences: AppearancePreferences) => void) | null): void;
  setOnConflict(onConflict: ((info: PreferencesConflictInfo) => void) | null): void;
  setReadLocal(readLocal: (() => AppearancePreferences | null) | null): void;
  enqueue(preferences: unknown): void;
  flushPending(): Promise<PreferencesSyncResult>;
  sync(): Promise<PreferencesSyncResult>;
  dispose(): void;
}

export interface SyncStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
let requestCounter = 0;

/** Monotonic-ish UUIDv7-style idempotency key valid for UpdatePreferences. */
function createClientRequestId(nowMs: number): string {
  requestCounter = (requestCounter + 1) % 46656;
  let random: string;
  try {
    const bytes = new Uint8Array(6);
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    random = Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0"))
      .join("")
      .slice(0, 10);
  } catch {
    random = Math.random().toString(36).slice(2, 12);
  }
  const time = Math.max(0, Math.floor(nowMs)).toString(36);
  const seq = requestCounter.toString(36).padStart(3, "0");
  return `req_${time}_${seq}_${random}`.slice(0, 64);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeVersion(value: unknown): number | null {
  if (typeof value === "bigint") {
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  }
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    const n = Math.floor(value);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || "Preferences sync failed";
  if (isRecord(error) && typeof error.message === "string" && error.message) {
    return error.message;
  }
  if (typeof error === "string" && error) return error;
  return "Preferences sync failed";
}

/** Detect preference_version_conflict (or a failure carrying current revision). */
function readConflict(error: unknown): { conflict: boolean; currentVersion: number | null } {
  const queue: unknown[] = [error];
  const seen = new Set<unknown>();
  let conflict = false;
  let currentVersion: number | null = null;
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    if (item instanceof Error && item.cause) queue.push(item.cause);
    if (!isRecord(item)) {
      if (typeof item === "string" && /preference_version_conflict/i.test(item)) conflict = true;
      continue;
    }
    if (item.cause) queue.push(item.cause);
    for (const key of ["code", "name", "reason", "message", "rawMessage"]) {
      const text = item[key];
      if (
        typeof text === "string" &&
        /(preference_version_conflict|failed_precondition|version[_ ]conflict)/i.test(text)
      ) {
        conflict = true;
      }
    }
    for (const key of [
      "currentRevision",
      "current_revision",
      "currentVersion",
      "current_version",
      "version",
    ]) {
      const parsed = normalizeVersion(item[key]);
      if (parsed !== null) {
        currentVersion = currentVersion === null ? parsed : Math.max(currentVersion, parsed);
      }
    }
  }
  return { conflict: conflict || currentVersion !== null, currentVersion };
}

function browserStorage(): SyncStorage | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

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

  const parsePending = (raw: string | null): PendingPreferences | null => {
    if (!raw) return null;
    try {
      const value: unknown = JSON.parse(raw);
      if (!isRecord(value) || !isRecord(value.preferences)) return null;
      const revision =
        typeof value.revision === "number" && Number.isFinite(value.revision) && value.revision > 0
          ? Math.floor(value.revision)
          : 1;
      const updatedAt =
        typeof value.updatedAt === "number" && Number.isFinite(value.updatedAt)
          ? value.updatedAt
          : 0;
      const expectedVersion = normalizeVersion(value.expectedVersion) ?? 0;
      const clientRequestId =
        typeof value.clientRequestId === "string" && REQUEST_ID_RE.test(value.clientRequestId)
          ? value.clientRequestId
          : createClientRequestId(now());
      return {
        preferences: normalizeAppearancePreferences(value.preferences),
        revision,
        updatedAt,
        expectedVersion,
        clientRequestId,
      };
    } catch {
      return null;
    }
  };

  const readStorage = (): PendingPreferences | null => {
    if (!storage) return null;
    try {
      return parsePending(storage.getItem(key));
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

  const parseEnvelope = (raw: unknown): PreferencesEnvelope | null => {
    if (!isRecord(raw)) return null;
    const prefsRaw = isRecord(raw.preferences)
      ? raw.preferences
      : isRecord(raw.appearance)
        ? raw.appearance
        : null;
    const version = normalizeVersion(raw.version);
    if (!prefsRaw || version === null) return null;
    return { preferences: normalizeAppearancePreferences(prefsRaw), version };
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
        const echoed = response && isRecord(response.preferences)
          ? normalizeAppearancePreferences(response.preferences)
          : response && isRecord(response.appearance)
            ? normalizeAppearancePreferences(response.appearance)
            : null;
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

/* Shared browser controller used by the root engine and appearance controls. */
let sharedSync: PreferencesSyncController | null = null;
let adoptHandler: ((preferences: AppearancePreferences) => void) | null = null;
let conflictHandler: ((info: PreferencesConflictInfo) => void) | null = null;
let localReader: (() => AppearancePreferences | null) | null = null;

export function getPreferencesSync(): PreferencesSyncController {
  if (!sharedSync) {
    sharedSync = createPreferencesSync({
      storage: browserStorage(),
      autoFlush: true,
      onAdopt: (preferences) => adoptHandler?.(preferences),
      onConflict: (info) => conflictHandler?.(info),
    });
  }
  return sharedSync;
}

export function setPreferencesAdoptHandler(
  handler: ((preferences: AppearancePreferences) => void) | null,
): void {
  adoptHandler = handler;
  sharedSync?.setOnAdopt(handler ? (preferences) => handler(preferences) : null);
}

export function setPreferencesConflictHandler(
  handler: ((info: PreferencesConflictInfo) => void) | null,
): void {
  conflictHandler = handler;
  sharedSync?.setOnConflict(handler ? (info) => handler(info) : null);
}

export function setPreferencesLocalReader(
  reader: (() => AppearancePreferences | null) | null,
): void {
  localReader = reader;
  sharedSync?.setReadLocal(reader ? () => reader() : null);
}

export function configurePreferencesTransport(
  transport: PreferencesTransport | null,
): PreferencesSyncController {
  const sync = getPreferencesSync();
  sync.setOnAdopt(adoptHandler ? (preferences) => adoptHandler?.(preferences) : null);
  sync.setOnConflict(conflictHandler ? (info) => conflictHandler?.(info) : null);
  sync.setReadLocal(localReader ? () => localReader?.() ?? null : null);
  sync.setTransport(transport);
  if (transport) void sync.sync();
  return sync;
}
