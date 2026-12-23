/* Tests for local pending-queue persistence, idempotency keys, version
 * consumption on push, retry stability, and in-flight edit rebasing. */
import assert from "node:assert/strict";
import test from "node:test";
import { type AppearancePreferences } from "../preferences.ts";
import {
  PENDING_PREFERENCES_KEY,
  createPreferencesSync,
  type PreferencesPushResult,
  type UpdatePreferencesMeta,
} from "../../../data/appearance/preferences-sync.ts";
import { deferred, envelope, memoryStorage, prefs } from "./preferences-sync-helpers.ts";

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
