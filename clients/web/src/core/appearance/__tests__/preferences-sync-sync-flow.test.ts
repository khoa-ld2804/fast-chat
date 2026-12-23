/* Tests for remote pull/adopt behavior, push response normalization,
 * legacy payload migration, invalid payload handling, pull-less transports,
 * and debounced auto-flush coalescing. */
import assert from "node:assert/strict";
import test from "node:test";
import { type AppearancePreferences } from "../preferences.ts";
import {
  createPreferencesSync,
  type PreferencesEnvelope,
  type PreferencesPushResult,
} from "../../../data/appearance/preferences-sync.ts";
import { conflictError, envelope, memoryStorage, prefs } from "./preferences-sync-helpers.ts";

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
