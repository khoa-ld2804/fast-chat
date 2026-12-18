import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DESIGN_SETTINGS } from "../design.ts";
import {
  toAppearancePreferences,
  type AppearancePreferences,
} from "../preferences.ts";
import {
  PENDING_PREFERENCES_KEY,
  createPreferencesSync,
  type PreferencesConflictInfo,
  type PreferencesEnvelope,
  type PreferencesPushResult,
  type SyncStorage,
  type UpdatePreferencesMeta,
} from "../../../data/appearance/preferences-sync.ts";

function memoryStorage(): SyncStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

function prefs(overrides: Partial<AppearancePreferences> = {}): AppearancePreferences {
  return {
    ...toAppearancePreferences(DEFAULT_DESIGN_SETTINGS, { mode: "dark", palette: "discord" }),
    ...overrides,
  };
}

function envelope(preferences: AppearancePreferences, version: number): PreferencesEnvelope {
  return { preferences, version };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function conflictError(currentRevision?: number): Error & {
  code: string;
  currentRevision?: number;
} {
  const error = new Error("preference_version_conflict") as Error & {
    code: string;
    currentRevision?: number;
  };
  error.code = "preference_version_conflict";
  if (currentRevision !== undefined) error.currentRevision = currentRevision;
  return error;
}

test("enqueue coalesces edits into one persisted pending DTO with request metadata", () => {
  const storage = memoryStorage();
  let clock = 1000;
  const sync = createPreferencesSync({ storage, now: () => clock++ });
  sync.enqueue(prefs({ textDensity: 120, fontSizeMessage: 14.2 }));
  const first = sync.getPending();
  assert.ok(first);
  assert.equal(first.revision, 1);
  assert.equal(first.preferences.textDensity, 120);
  assert.equal(first.preferences.fontSizeMessage, 14.2);
  assert.equal(first.expectedVersion, 0);
  assert.match(first.clientRequestId, /^[A-Za-z0-9_-]{1,64}$/);
  assert.ok(storage.getItem(PENDING_PREFERENCES_KEY));

  sync.enqueue(prefs({ textDensity: 137, fontSizeUi: 13.7 }));
  const second = sync.getPending();
  assert.equal(second?.revision, 2);
  assert.equal(second?.preferences.textDensity, 137);
  assert.equal(second?.preferences.fontSizeUi, 13.7);
  assert.notEqual(second?.clientRequestId, first.clientRequestId);
  assert.equal(second?.expectedVersion, 0);
  const stored = JSON.parse(storage.getItem(PENDING_PREFERENCES_KEY)!);
  assert.equal(stored.revision, 2);
  assert.equal(stored.preferences.textDensity, 137);
  assert.equal(stored.clientRequestId, second?.clientRequestId);
  assert.equal(stored.expectedVersion, 0);

  // Duplicate enqueue is a no-op (no revision/id churn).
  sync.enqueue(second!.preferences);
  assert.equal(sync.getPending()?.revision, 2);
  assert.equal(sync.getPending()?.clientRequestId, second?.clientRequestId);
});

test("clientRequestIds are monotonic per edit and stable on duplicate enqueue", () => {
  const fixed = 1_700_000_000_000;
  const sync = createPreferencesSync({ storage: memoryStorage(), now: () => fixed });
  sync.enqueue(prefs({ textDensity: 101 }));
  const first = sync.getPending()!;
  sync.enqueue(prefs({ textDensity: 102 }));
  const second = sync.getPending()!;
  sync.enqueue(prefs({ textDensity: 103 }));
  const third = sync.getPending()!;
  assert.ok(first.clientRequestId < second.clientRequestId);
  assert.ok(second.clientRequestId < third.clientRequestId);
  // Coalescing a different edit always rotates the idempotency key.
  assert.equal(new Set([first, second, third].map((p) => p.clientRequestId)).size, 3);
});

test("pending survives reload with stable clientRequestId and expectedVersion; push consumes version", async () => {
  const storage = memoryStorage();
  const first = createPreferencesSync({ storage });
  first.enqueue(prefs({ textDensity: 137 }));
  const queued = first.getPending()!;
  assert.equal(first.getPending()?.revision, 1);

  const pushed: { dto: AppearancePreferences; meta: UpdatePreferencesMeta }[] = [];
  const second = createPreferencesSync({ storage });
  assert.equal(second.getPending()?.preferences.textDensity, 137);
  assert.equal(second.getPending()?.clientRequestId, queued.clientRequestId);
  assert.equal(second.getPending()?.expectedVersion, 0);
  second.setTransport({
    pull: async () => envelope(prefs(), 0),
    push: async (dto, meta) => {
      pushed.push({ dto, meta });
      return { version: 7 };
    },
  });
  const result = await second.flushPending();
  assert.equal(result.ok, true);
  assert.equal(result.pending, false);
  assert.equal(result.version, 7);
  assert.deepEqual(result.preferences, prefs({ textDensity: 137 }));
  assert.deepEqual(pushed, [
    {
      dto: prefs({ textDensity: 137 }),
      meta: { expectedVersion: 0, clientRequestId: queued.clientRequestId },
    },
  ]);
  assert.equal(second.getPending(), null);
  assert.equal(storage.getItem(PENDING_PREFERENCES_KEY), null);
  assert.equal(second.getStatus().version, 7);
  assert.deepEqual(second.getStatus().server, prefs({ textDensity: 137 }));
  assert.equal(second.getStatus().lastSyncedAt !== null, true);
});

test("failed push preserves pending and retries with the same clientRequestId and expectedVersion", async () => {
  const storage = memoryStorage();
  const sync = createPreferencesSync({ storage });
  sync.enqueue(prefs({ textDensity: 150 }));
  const queued = sync.getPending()!;
  const metas: UpdatePreferencesMeta[] = [];
  let pullCalls = 0;
  let attempts = 0;
  sync.setTransport({
    pull: async () => {
      pullCalls += 1;
      return envelope(prefs(), 0);
    },
    push: async (_dto, meta) => {
      metas.push(meta);
      attempts += 1;
      if (attempts === 1) throw new Error("offline");
      return { version: 3 };
    },
  });
  const failed = await sync.flushPending();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.equal(failed.error, "offline");
  assert.equal(failed.version, 0);
  assert.equal(sync.getStatus().conflict, null);
  assert.equal(sync.getPending()?.preferences.textDensity, 150);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);
  assert.equal(sync.getPending()?.expectedVersion, 0);
  assert.ok(storage.getItem(PENDING_PREFERENCES_KEY));
  assert.equal(pullCalls, 0);

  // Reloading keeps the same id/version so the retry is idempotent.
  const reloaded = createPreferencesSync({ storage });
  assert.equal(reloaded.getPending()?.clientRequestId, queued.clientRequestId);
  assert.equal(reloaded.getPending()?.expectedVersion, 0);
  reloaded.setTransport({
    pull: async () => {
      pullCalls += 1;
      return envelope(prefs(), 0);
    },
    push: async (_dto, meta) => {
      metas.push(meta);
      return { version: 3 };
    },
  });
  const retried = await reloaded.flushPending();
  assert.equal(retried.ok, true);
  assert.equal(retried.pending, false);
  assert.equal(retried.version, 3);
  assert.deepEqual(metas, [
    { expectedVersion: 0, clientRequestId: queued.clientRequestId },
    { expectedVersion: 0, clientRequestId: queued.clientRequestId },
  ]);
  assert.equal(reloaded.getPending(), null);
  assert.equal(reloaded.getStatus().version, 3);
  assert.equal(pullCalls, 0);
});

test("expectedVersion updates after successful push response and new edits use it", async () => {
  const sync = createPreferencesSync({ storage: memoryStorage() });
  const metas: UpdatePreferencesMeta[] = [];
  sync.setTransport({
    pull: async () => envelope(prefs(), 0),
    push: async (_dto, meta) => {
      metas.push(meta);
      return { version: metas.length === 1 ? 2 : 5 };
    },
  });
  sync.enqueue(prefs({ textDensity: 110 }));
  const first = sync.getPending()!;
  const firstResult = await sync.flushPending();
  assert.equal(firstResult.version, 2);
  assert.equal(sync.getPending(), null);

  sync.enqueue(prefs({ textDensity: 111 }));
  const second = sync.getPending()!;
  assert.notEqual(second.clientRequestId, first.clientRequestId);
  assert.equal(second.expectedVersion, 2);
  const secondResult = await sync.flushPending();
  assert.equal(secondResult.ok, true);
  assert.equal(secondResult.version, 5);
  assert.deepEqual(metas, [
    { expectedVersion: 0, clientRequestId: first.clientRequestId },
    { expectedVersion: 2, clientRequestId: second.clientRequestId },
  ]);
  assert.equal(sync.getStatus().version, 5);
});

test("queued edit during an in-flight push stays pending, gets a new id, and rebases on ack", async () => {
  const storage = memoryStorage();
  const sync = createPreferencesSync({ storage });
  sync.enqueue(prefs({ textDensity: 120 }));
  const firstAttempt = sync.getPending()!;
  const hold = deferred<PreferencesPushResult>();
  const pushes: { dto: AppearancePreferences; meta: UpdatePreferencesMeta }[] = [];
  sync.setTransport({
    pull: async () => envelope(prefs(), 0),
    push: async (dto, meta) => {
      pushes.push({ dto, meta });
      if (pushes.length === 1) return hold.promise;
      return { version: 2 };
    },
  });
  const inFlight = sync.flushPending();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0]?.meta.expectedVersion, 0);
  assert.equal(pushes[0]?.meta.clientRequestId, firstAttempt.clientRequestId);

  // New edit lands while the first push is still awaiting the network.
  sync.enqueue(prefs({ textDensity: 130 }));
  const newer = sync.getPending()!;
  assert.equal(newer.revision, 2);
  assert.notEqual(newer.clientRequestId, firstAttempt.clientRequestId);
  assert.equal(newer.expectedVersion, 0);

  hold.resolve({ version: 1 });
  const first = await inFlight;
  assert.equal(first.ok, true);
  assert.equal(first.pending, true);
  assert.equal(first.version, 1);
  assert.equal(sync.getPending()?.preferences.textDensity, 130);
  assert.equal(sync.getPending()?.revision, 2);
  assert.equal(sync.getPending()?.expectedVersion, 1);
  assert.equal(sync.getPending()?.clientRequestId, newer.clientRequestId);
  const stored = JSON.parse(storage.getItem(PENDING_PREFERENCES_KEY)!);
  assert.equal(stored.expectedVersion, 1);
  assert.equal(stored.preferences.textDensity, 130);

  const second = await sync.flushPending();
  assert.equal(second.ok, true);
  assert.equal(second.pending, false);
  assert.equal(second.version, 2);
  assert.equal(sync.getPending(), null);
  assert.deepEqual(pushes[1], {
    dto: prefs({ textDensity: 130 }),
    meta: { expectedVersion: 1, clientRequestId: newer.clientRequestId },
  });
});

test("pull sets server version and adopts differing remote; matching local does not re-adopt", async () => {
  const remote = prefs({ textDensity: 120, themeMode: "light", palette: "slack" });
  const adopted: AppearancePreferences[] = [];
  const local = prefs({ textDensity: 100 });
  const sync = createPreferencesSync({
    storage: memoryStorage(),
    readLocal: () => local,
    onAdopt: (next) => adopted.push(next),
  });
  sync.setTransport({
    pull: async () => envelope(remote, 9),
    push: async () => {
      throw new Error("should not push");
    },
  });
  const result = await sync.sync();
  assert.equal(result.ok, true);
  assert.equal(result.pending, false);
  assert.equal(result.version, 9);
  assert.deepEqual(result.preferences, remote);
  assert.equal(sync.getStatus().version, 9);
  assert.deepEqual(sync.getStatus().server, remote);
  assert.equal(adopted.length, 1);
  assert.deepEqual(adopted[0], remote);

  // Subsequent local edit uses the pulled version.
  sync.enqueue(prefs({ textDensity: 140 }));
  assert.equal(sync.getPending()?.expectedVersion, 9);
  // Enqueueing exactly what the server already has is a no-op.
  const matching = createPreferencesSync({
    storage: memoryStorage(),
    readLocal: () => remote,
    onAdopt: () => {
      throw new Error("should not adopt matching prefs");
    },
  });
  matching.setTransport({ pull: async () => envelope(remote, 9), push: async () => ({ version: 10 }) });
  const again = await matching.sync();
  assert.equal(again.ok, true);
  assert.equal(again.version, 9);
  matching.enqueue(remote);
  assert.equal(matching.getPending(), null);
});

test("conflict preserves pending, reports currentVersion, then pull rebases and retries with same id", async () => {
  const storage = memoryStorage();
  const localEdit = prefs({ textDensity: 137 });
  const serverOld = prefs({ textDensity: 80, palette: "slack" });
  const adopted: AppearancePreferences[] = [];
  const conflicts: PreferencesConflictInfo[] = [];
  const sync = createPreferencesSync({
    storage,
    onAdopt: (next) => adopted.push(next),
    onConflict: (info) => conflicts.push(info),
  });
  sync.enqueue(localEdit);
  const queued = sync.getPending()!;
  const pushes: { dto: AppearancePreferences; meta: UpdatePreferencesMeta }[] = [];
  let pullCalls = 0;
  let attempts = 0;
  sync.setTransport({
    pull: async () => {
      pullCalls += 1;
      return envelope(serverOld, 5);
    },
    push: async (dto, meta) => {
      pushes.push({ dto, meta });
      attempts += 1;
      if (attempts === 1) throw conflictError(5);
      return { version: 6 };
    },
  });

  const failed = await sync.flushPending();
  assert.equal(failed.ok, false);
  assert.equal(failed.pending, true);
  assert.equal(failed.conflict, true);
  assert.equal(failed.error, "preference_version_conflict");
  assert.equal(failed.version, 0);
  assert.equal(pullCalls, 0);
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0]?.meta.expectedVersion, 0);
  assert.equal(sync.getPending()?.preferences.textDensity, 137);
  assert.equal(sync.getPending()?.expectedVersion, 0);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);
  assert.ok(storage.getItem(PENDING_PREFERENCES_KEY));
  assert.deepEqual(sync.getStatus().conflict, {
    currentVersion: 5,
    message: "preference_version_conflict",
  });
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0]?.currentVersion, 5);
  assert.equal(conflicts[0]?.pending.clientRequestId, queued.clientRequestId);
  assert.equal(adopted.length, 0);

  // Next sync pulls canonical server version/row, rebases local pending edit,
  // then retries the push with the same idempotency key.
  const synced = await sync.sync();
  assert.equal(synced.ok, true);
  assert.equal(synced.pending, false);
  assert.equal(synced.version, 6);
  assert.equal(pullCalls, 1);
  assert.equal(pushes.length, 2);
  assert.deepEqual(pushes[1], {
    dto: localEdit,
    meta: { expectedVersion: 5, clientRequestId: queued.clientRequestId },
  });
  assert.equal(sync.getPending(), null);
  assert.equal(storage.getItem(PENDING_PREFERENCES_KEY), null);
  assert.equal(sync.getStatus().conflict, null);
  assert.equal(sync.getStatus().error, null);
  assert.equal(sync.getStatus().version, 6);
  assert.deepEqual(sync.getStatus().server, localEdit);
  // Local pending edit won the conflict; stale server prefs were not adopted.
  assert.equal(adopted.length, 0);
});

test("conflict pull that already matches pending clears the queue without another push", async () => {
  const localEdit = prefs({ textDensity: 133 });
  const sync = createPreferencesSync({ storage: memoryStorage() });
  sync.enqueue(localEdit);
  const queued = sync.getPending()!;
  let pushes = 0;
  let pulls = 0;
  sync.setTransport({
    pull: async () => {
      pulls += 1;
      return envelope(localEdit, 5);
    },
    push: async () => {
      pushes += 1;
      throw conflictError(5);
    },
  });
  const failed = await sync.flushPending();
  assert.equal(failed.conflict, true);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);

  const synced = await sync.sync();
  assert.equal(synced.ok, true);
  assert.equal(synced.pending, false);
  assert.equal(synced.version, 5);
  assert.equal(pulls, 1);
  assert.equal(pushes, 1);
  assert.equal(sync.getPending(), null);
  assert.equal(sync.getStatus().version, 5);
});

test("conflict without pull transport rebases expectedVersion from currentRevision and retries same id", async () => {
  const storage = memoryStorage();
  const sync = createPreferencesSync({ storage });
  sync.enqueue(prefs({ textDensity: 145 }));
  const queued = sync.getPending()!;
  const metas: UpdatePreferencesMeta[] = [];
  let attempts = 0;
  sync.setTransport({
    push: async (_dto, meta) => {
      metas.push(meta);
      attempts += 1;
      if (attempts === 1) throw conflictError(4);
      return { version: 5 };
    },
  });
  const failed = await sync.flushPending();
  assert.equal(failed.ok, false);
  assert.equal(failed.conflict, true);
  assert.equal(failed.version, 4);
  assert.equal(sync.getPending()?.expectedVersion, 4);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);
  assert.equal(JSON.parse(storage.getItem(PENDING_PREFERENCES_KEY)!).expectedVersion, 4);

  const retried = await sync.sync();
  assert.equal(retried.ok, true);
  assert.equal(retried.version, 5);
  assert.deepEqual(metas, [
    { expectedVersion: 0, clientRequestId: queued.clientRequestId },
    { expectedVersion: 4, clientRequestId: queued.clientRequestId },
  ]);
  assert.equal(sync.getPending(), null);
});

test("non-conflict errors keep pending without triggering pull on retry", async () => {
  const sync = createPreferencesSync({ storage: memoryStorage() });
  sync.enqueue(prefs({ textDensity: 150 }));
  const queued = sync.getPending()!;
  const metas: UpdatePreferencesMeta[] = [];
  let pullCalls = 0;
  let attempts = 0;
  sync.setTransport({
    pull: async () => {
      pullCalls += 1;
      return envelope(prefs(), 0);
    },
    push: async (_dto, meta) => {
      metas.push(meta);
      attempts += 1;
      if (attempts === 1) throw new Error("network down");
      return { version: 1 };
    },
  });
  const failed = await sync.flushPending();
  assert.equal(failed.ok, false);
  assert.equal(failed.conflict, undefined);
  assert.equal(sync.getStatus().conflict, null);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);

  const retried = await sync.sync();
  assert.equal(retried.ok, true);
  assert.equal(retried.version, 1);
  assert.equal(pullCalls, 0);
  assert.deepEqual(metas, [
    { expectedVersion: 0, clientRequestId: queued.clientRequestId },
    { expectedVersion: 0, clientRequestId: queued.clientRequestId },
  ]);
});

test("push response adopting server-normalized preferences keeps version", async () => {
  const adopted: AppearancePreferences[] = [];
  const sync = createPreferencesSync({
    storage: memoryStorage(),
    onAdopt: (next) => adopted.push(next),
  });
  sync.enqueue(prefs({ textDensity: 150 }));
  const normalized = prefs({ textDensity: 151 });
  sync.setTransport({
    pull: async () => envelope(prefs(), 0),
    push: async () => ({ version: 2, preferences: normalized }),
  });
  const result = await sync.flushPending();
  assert.equal(result.ok, true);
  assert.equal(result.version, 2);
  assert.deepEqual(result.preferences, normalized);
  assert.equal(adopted.length, 1);
  assert.deepEqual(adopted[0], normalized);
  assert.equal(sync.getStatus().version, 2);
});

test("invalid server payloads/versions fail safely and preserve pending", async () => {
  const storage = memoryStorage();
  const sync = createPreferencesSync({ storage });
  const unconfigured = await sync.sync();
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.pending, false);
  assert.equal(unconfigured.version, 0);

  sync.enqueue(prefs({ textDensity: 150 }));
  const queued = sync.getPending()!;
  sync.setTransport({
    pull: async () => "nope" as unknown as PreferencesEnvelope,
    push: async () => ({ version: 1 }),
  });
  // Conflict marks reconcile; invalid pull keeps the pending edit + id intact.
  let attempts = 0;
  sync.setTransport({
    pull: async () => "nope" as unknown as PreferencesEnvelope,
    push: async () => {
      attempts += 1;
      if (attempts === 1) throw conflictError(2);
      return { version: 3 };
    },
  });
  const failed = await sync.flushPending();
  assert.equal(failed.conflict, true);
  const badPull = await sync.sync();
  assert.equal(badPull.ok, false);
  assert.equal(badPull.pending, true);
  assert.match(badPull.error ?? "", /invalid preferences payload/);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);
  assert.equal(sync.getPending()?.expectedVersion, 0);

  // Invalid push response version also preserves pending for retry.
  sync.setTransport({
    pull: async () => envelope(prefs(), 2),
    push: async () => ({ version: "bogus" as unknown as number }),
  });
  const badPush = await sync.flushPending();
  assert.equal(badPush.ok, false);
  assert.match(badPush.error ?? "", /invalid version/);
  assert.equal(sync.getPending()?.clientRequestId, queued.clientRequestId);
});

test("remote payload missing new fields migrates legacy density safely", async () => {
  const sync = createPreferencesSync({ storage: memoryStorage() });
  sync.setTransport({
    pull: async () =>
      ({
        preferences: { density: "roomy", fontSizeUi: 14 },
        version: 3,
      }) as unknown as PreferencesEnvelope,
    push: async () => {
      throw new Error("unused");
    },
  });
  const result = await sync.sync();
  assert.equal(result.ok, true);
  assert.equal(result.version, 3);
  assert.equal(result.preferences?.textDensity, 112);
  assert.equal(result.preferences?.fontSizeUi, 14);
  assert.equal(result.preferences?.fontSizeMessage, 13.5);
  assert.equal(result.preferences?.palette, "discord");
  sync.setTransport({
    pull: async () => "nope" as unknown as PreferencesEnvelope,
    push: async () => ({ version: 4 }),
  });
  const invalid = await sync.sync();
  assert.equal(invalid.ok, false);
  assert.equal(invalid.version, 3);
});

test("transport without pull can still push pending edits", async () => {
  const sync = createPreferencesSync({ storage: memoryStorage() });
  sync.enqueue(prefs({ textDensity: 105 }));
  const queued = sync.getPending()!;
  sync.setTransport({
    push: async (_dto, meta) => {
      assert.equal(meta.clientRequestId, queued.clientRequestId);
      return { version: 1 };
    },
  });
  const result = await sync.sync();
  assert.equal(result.ok, true);
  assert.equal(result.version, 1);
  assert.equal(sync.getPending(), null);

  // Pull-only sync without pending reports a clear error.
  const idle = await sync.sync();
  assert.equal(idle.ok, false);
  assert.match(idle.error ?? "", /pull is not supported/);
});

test("autoFlush debounces and coalesces edits before pushing latest", async () => {
  const pushes: PreferencesPushResult[] = [];
  const seen: AppearancePreferences[] = [];
  const sync = createPreferencesSync({
    storage: memoryStorage(),
    autoFlush: true,
    debounceMs: 10,
  });
  sync.setTransport({
    pull: async () => envelope(prefs(), 0),
    push: async (dto) => {
      seen.push(dto);
      const version = pushes.length + 1;
      pushes.push({ version });
      return { version };
    },
  });
  sync.enqueue(prefs({ textDensity: 101 }));
  sync.enqueue(prefs({ textDensity: 102 }));
  sync.enqueue(prefs({ textDensity: 103 }));
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.textDensity, 103);
  assert.equal(sync.getPending(), null);
  assert.equal(sync.getStatus().version, 1);
  sync.dispose();
});
