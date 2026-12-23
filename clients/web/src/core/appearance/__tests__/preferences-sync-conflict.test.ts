/* Tests for version-conflict handling: pending preservation, conflict status,
 * pull-based rebase retries, conflict-without-pull rebasing, and non-conflict
 * error retry behavior. */
import assert from "node:assert/strict";
import test from "node:test";
import { type AppearancePreferences } from "../preferences.ts";
import {
  PENDING_PREFERENCES_KEY,
  createPreferencesSync,
  type PreferencesConflictInfo,
  type UpdatePreferencesMeta,
} from "../../../data/appearance/preferences-sync.ts";
import { conflictError, envelope, memoryStorage, prefs } from "./preferences-sync-helpers.ts";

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
