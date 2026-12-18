/* Browser-realtime transport tests over faked BroadcastChannel + shared
 * storage (no real network, no DOM): cross-tab delivery, self-echo, catch-up,
 * offline/online, bounded history, storage fallback, cleanup. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createSimulatedRealtimeClient,
  createMemoryStorage,
  SimulatedRealtimeHub,
  type RealtimeBroadcastPort,
  type RealtimeChannelPort,
  type RealtimeNetworkPort,
  type RealtimeStorageEventsPort,
  type RealtimeStoragePort,
  type SimulatedRealtimeClientHandle,
} from "../simulated.ts";
import type { Message } from "../../../core/api/types.ts";
import {
  createPublication,
  type RealtimeEvent,
  type RealtimePublication,
  type RealtimeSnapshot,
  type RealtimeTimerScheduler,
} from "../../../core/realtime/index.ts";

const NS = "test.realtime";

function message(roomId: string, id: string, roomSeq: number): Message {
  return {
    id,
    roomId,
    roomSeq,
    senderId: "u2",
    clientMessageId: `c-${id}`,
    kind: "text",
    text: id,
    attachments: [],
    createdAt: "2026-12-19T00:00:00.000Z",
  };
}

function created(roomId: string, seq: number): RealtimeEvent {
  return {
    kind: "message.created",
    roomId,
    roomSeq: seq,
    atMs: seq,
    message: message(roomId, `${roomId}-m${seq}`, seq),
  };
}

function typing(roomId: string, userId: string, on: boolean): RealtimeEvent {
  return { kind: "typing.updated", roomId, userId, typing: on, sentAtMs: 1 };
}

function presence(roomId: string, userIds: string[]): RealtimeEvent {
  return { kind: "presence.updated", roomId, userIds, updatedAtMs: 1 };
}

function readState(userId: string, seq: number): RealtimeEvent {
  return {
    kind: "read_state.updated",
    userId,
    roomId: "r1",
    lastReadSeq: seq,
    updatedAt: "2026-12-19T00:00:00.000Z",
    atMs: 5,
  };
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

class ManualScheduler implements RealtimeTimerScheduler {
  now = 1000;
  timers = new Map<number, { at: number; run: () => void }>();
  private nextId = 1;

  setTimeout(run: () => void, ms: number): unknown {
    const id = this.nextId++;
    this.timers.set(id, { at: this.now + ms, run });
    return id;
  }

  clearTimeout(handle: unknown): void {
    this.timers.delete(handle as number);
  }

  advance(ms: number): void {
    this.now += ms;
    for (const [id, timer] of [...this.timers]) {
      if (timer.at <= this.now) {
        this.timers.delete(id);
        timer.run();
      }
    }
  }
}

class FakePort implements RealtimeChannelPort {
  listeners = new Set<(event: { data: unknown }) => void>();
  closed = false;

  private readonly bus: FakeBroadcastBus;
  private readonly name: string;

  constructor(bus: FakeBroadcastBus, name: string) {
    this.bus = bus;
    this.name = name;
  }

  postMessage(message: unknown): void {
    this.bus.post(this.name, this, message);
  }

  addEventListener(_type: "message", listener: (event: { data: unknown }) => void): void {
    this.listeners.add(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.bus.close(this.name, this);
  }
}

class FakeBroadcastBus implements RealtimeBroadcastPort {
  readonly names = new Map<string, Set<FakePort>>();
  opened = 0;
  posted = 0;

  open(name: string): RealtimeChannelPort {
    this.opened += 1;
    const port = new FakePort(this, name);
    const set = this.names.get(name) ?? new Set<FakePort>();
    set.add(port);
    this.names.set(name, set);
    return port;
  }

  close(name: string, port: FakePort): void {
    this.names.get(name)?.delete(port);
  }

  post(name: string, sender: FakePort, payload: unknown): void {
    this.posted += 1;
    const cloned = structuredClone(payload);
    queueMicrotask(() => {
      for (const port of [...(this.names.get(name) ?? [])]) {
        if (port === sender || port.closed) continue;
        for (const listener of [...port.listeners]) {
          listener({ data: structuredClone(cloned) });
        }
      }
    });
  }

  openPorts(name = NS): number {
    return this.names.get(name)?.size ?? 0;
  }

  openListeners(name = NS): number {
    let count = 0;
    for (const port of this.names.get(name) ?? []) count += port.listeners.size;
    return count;
  }
}

class FakeNetwork implements RealtimeNetworkPort {
  online = true;
  listeners = new Set<(online: boolean) => void>();

  isOnline(): boolean {
    return this.online;
  }

  subscribe(listener: (online: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setOnline(online: boolean): void {
    if (this.online === online) return;
    this.online = online;
    for (const listener of [...this.listeners]) listener(online);
  }
}

class FakeStorageEvents implements RealtimeStorageEventsPort {
  listeners = new Set<(key: string | null, newValue: string | null) => void>();

  subscribe(listener: (key: string | null, newValue: string | null) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(key: string | null, newValue: string | null): void {
    for (const listener of [...this.listeners]) listener(key, newValue);
  }
}

class NoBroadcast implements RealtimeBroadcastPort {
  open(): RealtimeChannelPort | null {
    return null;
  }
}

interface Tab {
  hub: SimulatedRealtimeHub;
  handle: SimulatedRealtimeClientHandle;
  scheduler: ManualScheduler;
  snapshot: () => RealtimeSnapshot;
  dispose: () => void;
}

function openTab(
  env: {
    storage: RealtimeStoragePort;
    broadcast: RealtimeBroadcastPort;
    storageEvents: RealtimeStorageEventsPort;
    network: RealtimeNetworkPort;
  },
  options: {
    clientId: string;
    userId?: string;
    rooms?: string[];
    historyLimit?: number;
    maxLog?: number;
    typingTtlMs?: number;
  },
): Tab {
  const scheduler = new ManualScheduler();
  const hub = new SimulatedRealtimeHub({
    namespace: NS,
    storage: env.storage,
    broadcast: env.broadcast,
    storageEvents: env.storageEvents,
    network: env.network,
    ...(options.historyLimit !== undefined ? { historyLimit: options.historyLimit } : {}),
  });
  const handle = createSimulatedRealtimeClient({
    hub,
    clientId: options.clientId,
    userId: options.userId ?? options.clientId,
    rooms: options.rooms ?? ["r1"],
    now: () => scheduler.now,
    scheduler,
    ...(options.maxLog !== undefined ? { maxLog: options.maxLog } : {}),
    ...(options.typingTtlMs !== undefined ? { typingTtlMs: options.typingTtlMs } : {}),
  });
  return {
    hub,
    handle,
    scheduler,
    snapshot: () => handle.client.getSnapshot(),
    dispose: () => {
      handle.dispose();
      hub.dispose();
    },
  };
}

function makeEnv() {
  return {
    storage: createMemoryStorage(),
    broadcast: new FakeBroadcastBus(),
    storageEvents: new FakeStorageEvents(),
    network: new FakeNetwork(),
  };
}

test("cross-tab live delivery, self-echo ignored, unsubscribe stops, presence/typing update", async () => {
  const env = makeEnv();
  const A = openTab(env, { clientId: "tab-a", userId: "u1", rooms: ["r1"] });
  const B = openTab(env, { clientId: "tab-b", userId: "u2", rooms: ["r1"], maxLog: 10 });
  const seenA: string[] = [];
  const seenB: string[] = [];
  const statusesB: string[] = [];
  A.handle.client.onEvent((event) => seenA.push(event.kind));
  B.handle.client.onEvent((event) => seenB.push(event.kind));
  B.handle.client.onSnapshot((snapshot) => statusesB.push(snapshot.status));

  A.handle.client.connect();
  B.handle.client.connect();
  assert.equal(A.snapshot().status, "connecting");
  await flush();
  assert.equal(A.snapshot().status, "connected");
  assert.equal(B.snapshot().status, "connected");
  assert.deepEqual(B.snapshot().subscriptions, ["user:u2", "room:r1"]);
  assert.equal(env.broadcast.openPorts(), 2);

  // A publishes with self-origin: its own tab ignores the echo; B applies live.
  const published = A.handle.publish(created("r1", 1));
  assert.equal(published.seq, 1);
  await flush();
  assert.deepEqual(seenA, []);
  assert.deepEqual(seenB, ["message.created"]);
  assert.equal(A.snapshot().log.length, 0);
  assert.deepEqual(B.snapshot().log.map((entry) => entry.seq), [1]);
  assert.equal(B.snapshot().cursors["room:r1"]?.seq, 1);
  assert.equal(env.broadcast.posted, 1);

  // Server-originated publication reaches both tabs exactly once.
  A.hub.publish(created("r1", 2), { origin: "server" });
  await flush();
  assert.deepEqual(seenA, ["message.created"]);
  assert.deepEqual(seenB, ["message.created", "message.created"]);
  assert.equal(B.snapshot().log.length, 2);
  assert.equal(A.snapshot().cursors["room:r1"]?.seq, 2);
  assert.equal(A.snapshot().log.length, 1); // own seq 1 advanced the cursor, never rendered

  // Presence + typing from another user; self-echo typing is filtered per client.
  A.hub.publish(presence("r1", ["u2", "u1"]), { origin: "server" });
  A.hub.publish(typing("r1", "u1", true), { origin: "server" });
  A.hub.publish(typing("r1", "u2", true), { origin: "server" });
  await flush();
  assert.deepEqual(B.snapshot().presence.r1?.userIds, ["u1", "u2"]);
  assert.deepEqual(B.snapshot().typing.r1, ["u1"]); // own user (u2) typing filtered everywhere
  assert.deepEqual(A.snapshot().typing.r1, ["u2"]); // own user (u1) typing filtered in tab A
  assert.equal(B.handle.client.pendingTimerCount(), 1);

  B.scheduler.advance(4999);
  assert.deepEqual(B.snapshot().typing.r1, ["u1"]);
  B.scheduler.advance(1);
  assert.equal(B.snapshot().typing.r1, undefined);
  assert.equal(B.handle.client.pendingTimerCount(), 0);
  assert.deepEqual(A.snapshot().typing.r1, ["u2"]); // A's own tab clock starts independently
  A.scheduler.advance(5000);
  assert.equal(A.snapshot().typing.r1, undefined);
  A.hub.publish(typing("r1", "u2", false), { origin: "server" });

  // Unsubscribe B from r1: later room publications stop arriving there.
  B.handle.client.setRooms([]);
  const logBefore = B.snapshot().log.length;
  A.hub.publish(created("r1", 3), { origin: "server" });
  await flush();
  assert.equal(B.snapshot().log.length, logBefore);
  assert.equal(A.snapshot().cursors["room:r1"]?.seq, 3);
  assert.deepEqual(B.snapshot().subscriptions, ["user:u2"]);

  // Re-subscribing catches up the missed seq 3 from shared channel history.
  B.handle.client.setRooms(["r1"]);
  await flush();
  assert.deepEqual(B.snapshot().log.map((entry) => entry.seq), [1, 2, 3]);
  assert.equal(B.snapshot().catchUpCount, 1);

  // Own-device user channel: only that user's tab receives it.
  A.hub.publish(readState("u2", 7), { origin: "server" });
  await flush();
  assert.deepEqual(seenB.at(-1), "read_state.updated");
  assert.deepEqual(seenA, ["message.created", "message.created"]);
  assert.equal(B.snapshot().cursors["user:u2"], undefined);

  // Cleanup: no channels, sockets, timers or snapshot subscriptions remain.
  statusesB.length = 0;
  A.dispose();
  B.dispose();
  assert.equal(env.broadcast.openPorts(), 0);
  assert.equal(env.broadcast.openListeners(), 0);
  assert.equal(env.network.listeners.size, 0);
  assert.equal(A.handle.client.pendingTimerCount(), 0);
  assert.equal(B.handle.client.pendingTimerCount(), 0);
  assert.equal(A.snapshot().status, "closed");
  assert.equal(B.snapshot().status, "closed");
  // Late publication attempts throw on disposed hubs; client is inert.
  assert.throws(() => A.handle.publish(created("r1", 4)));
  assert.equal(B.snapshot().log.length, 4); // seq 1..3 + read_state.updated
});

test("offline/online: subscriptions drop while offline, reconnect catches up missed events", async () => {
  const env = makeEnv();
  const A = openTab(env, { clientId: "tab-a", userId: "u1", rooms: ["r1"] });
  const B = openTab(env, { clientId: "tab-b", userId: "u2", rooms: ["r1"] });
  const server = openTab(env, { clientId: "server-tab", userId: "server", rooms: [] });
  const statuses: string[] = [];
  const eventsB: number[] = [];
  B.handle.client.onSnapshot((snapshot) => {
    const last = statuses.at(-1);
    if (last === snapshot.status) return;
    if (last === "connecting" && snapshot.status === "connected") {
      statuses[statuses.length - 1] = "connected";
      return;
    }
    statuses.push(snapshot.status);
  });
  B.handle.client.onEvent((event) => {
    if (event.kind === "message.created") eventsB.push(event.roomSeq);
  });
  A.handle.client.connect();
  B.handle.client.connect();
  await flush();
  assert.equal(B.snapshot().status, "connected");

  env.network.setOnline(false);
  assert.equal(A.snapshot().status, "offline");
  assert.equal(B.snapshot().status, "offline");
  assert.deepEqual(B.snapshot().subscriptions, []);

  // Server keeps committing while clients are offline; memory history retains.
  server.handle.publish(created("r1", 1), { origin: "server" });
  server.handle.publish(created("r1", 2), { origin: "server" });
  await flush();
  assert.deepEqual(eventsB, []);
  assert.equal(B.snapshot().log.length, 0);

  env.network.setOnline(true);
  await flush();
  assert.equal(B.snapshot().status, "connected");
  assert.equal(B.snapshot().reconnectCount, 1);
  assert.deepEqual(B.snapshot().subscriptions, ["user:u2", "room:r1"]);
  assert.deepEqual(eventsB, [1, 2]);
  assert.equal(B.snapshot().catchUpCount, 2);
  assert.deepEqual(statuses, ["connected", "offline", "reconnecting", "connected"]);

  // A live event after reconnect is not double-applied by catch-up.
  server.handle.publish(created("r1", 3), { origin: "server" });
  await flush();
  assert.deepEqual(eventsB, [1, 2, 3]);
  await B.handle.client.recoverNow();
  assert.deepEqual(eventsB, [1, 2, 3]);
  assert.equal(B.snapshot().catchUpCount, 2);

  A.dispose();
  B.dispose();
  server.dispose();
  assert.equal(env.broadcast.openPorts(), 0);
  assert.equal(env.network.listeners.size, 0);
});

test("bounded channel history caps retention; fresh client catches up latest window", async () => {
  const env = makeEnv();
  const server = openTab(env, { clientId: "server", historyLimit: 3 });
  for (let seq = 1; seq <= 5; seq += 1) {
    server.handle.publish(created("r1", seq), { origin: "server" });
  }
  const stored = server.hub.readHistory("room:r1");
  assert.deepEqual(stored.map((entry) => entry.seq), [3, 4, 5]);

  const late = openTab(env, { clientId: "late", rooms: ["r1"], historyLimit: 3 });
  late.handle.client.connect();
  await flush();
  assert.equal(late.snapshot().status, "connected");
  assert.deepEqual(late.snapshot().log.map((entry) => entry.seq), [3, 4, 5]);
  assert.equal(late.snapshot().catchUpCount, 3);

  // Next live event (seq 6) continues seamlessly after the recovered window.
  server.handle.publish(created("r1", 6), { origin: "server" });
  await flush();
  assert.deepEqual(late.snapshot().log.map((entry) => entry.seq), [3, 4, 5, 6]);

  server.dispose();
  late.dispose();
});

test("storage-event fallback works without BroadcastChannel and cleans its listener", async () => {
  const env = makeEnv();
  const noBroadcast = new NoBroadcast();
  const broadcastEnv = { ...env, broadcast: noBroadcast };
  const A = openTab(broadcastEnv, { clientId: "tab-a", rooms: ["r1"] });
  const B = openTab(broadcastEnv, { clientId: "tab-b", rooms: ["r1"] });
  A.handle.client.connect();
  B.handle.client.connect();
  await flush();
  assert.equal(env.storageEvents.listeners.size, 2);
  assert.equal(env.broadcast.openPorts(), 0);

  A.handle.publish(created("r1", 1));
  // The publisher writes the last frame; a browser would deliver a storage
  // event to the *other* tab only.
  const key = A.hub.lastFrameKey;
  const raw = env.storage.getItem(key);
  assert.ok(raw);
  env.storageEvents.emit(key, raw);
  await flush();
  assert.deepEqual(B.snapshot().log.map((entry) => entry.seq), [1]);
  assert.equal(A.snapshot().log.length, 0);

  // Unrelated keys and malformed payloads are ignored.
  env.storageEvents.emit("other-key", raw);
  env.storageEvents.emit(key, "{not-json");
  env.storageEvents.emit(key, JSON.stringify({ v: 1, id: "x", origin: "y", publication: { bad: 1 } }));
  await flush();
  assert.equal(B.snapshot().log.length, 1);

  A.dispose();
  B.dispose();
  assert.equal(env.storageEvents.listeners.size, 0);
});

test("history validation rejects corrupt, wrong-channel, or malformed stored entries", async () => {
  const env = makeEnv();
  const hub = new SimulatedRealtimeHub({
    namespace: NS,
    storage: env.storage,
    broadcast: env.broadcast,
    storageEvents: env.storageEvents,
    network: env.network,
  });
  const p1: RealtimePublication = createPublication(created("r1", 1));
  const wrongChannel: RealtimePublication = { ...p1, channel: "room:r2" };
  const malformed = { ...p1, seq: 99 };
  env.storage.setItem(
    `${NS}:history:room:r1`,
    "{broken",
  );
  assert.deepEqual(hub.readHistory("room:r1"), []);
  env.storage.setItem(
    `${NS}:history:room:r1`,
    JSON.stringify([p1, wrongChannel, malformed, null, { junk: true }]),
  );
  assert.deepEqual(hub.readHistory("room:r1"), [p1]);
  assert.deepEqual(hub.readHistory("not-a-channel"), []);
  env.storage.setItem(`${NS}:history:room:r1`, JSON.stringify({ not: "array" }));
  assert.deepEqual(hub.readHistory("room:r1"), []);
  hub.dispose();
});

test("factory ownership: owned hub disposed on dispose, shared hub kept; publish defaults to self-origin", async () => {
  const env = makeEnv();
  const bus = env.broadcast;

  const solo = createSimulatedRealtimeClient({
    clientId: "solo",
    userId: "u1",
    rooms: ["r1"],
    hubOptions: {
      namespace: NS,
      storage: env.storage,
      broadcast: bus,
      storageEvents: env.storageEvents,
      network: env.network,
    },
  });
  solo.client.connect();
  await flush();
  solo.publish(created("r1", 1));
  await flush();
  assert.equal(solo.client.getSnapshot().log.length, 0); // self-echo ignored
  assert.equal(bus.openPorts(), 1);
  solo.dispose();
  assert.equal(bus.openPorts(), 0);
  assert.equal(solo.hub.readHistory("room:r1").length, 1); // history persisted before disposal

  // Shared hub: disposing a handle leaves the hub usable for other clients.
  const sharedEnv = makeEnv();
  const sharedHub = new SimulatedRealtimeHub({
    namespace: NS,
    storage: sharedEnv.storage,
    broadcast: sharedEnv.broadcast,
    storageEvents: sharedEnv.storageEvents,
    network: sharedEnv.network,
  });
  const sender = createSimulatedRealtimeClient({
    hub: sharedHub,
    clientId: "sender",
    userId: "u1",
    rooms: ["r1"],
  });
  const receiver = createSimulatedRealtimeClient({
    hub: sharedHub,
    clientId: "receiver",
    userId: "u2",
    rooms: ["r1"],
  });
  sender.client.connect();
  receiver.client.connect();
  await flush();
  sender.publish(created("r1", 1));
  await flush();
  // Same hub = same connection region: local delivery happens before BroadcastChannel.
  assert.equal(receiver.client.getSnapshot().log.length, 1);
  assert.equal(sender.client.getSnapshot().log.length, 0);
  receiver.dispose();
  assert.equal(sharedHub.readHistory("room:r1").length, 1);
  sender.publish(created("r1", 2));
  await flush();
  assert.equal(sharedHub.readHistory("room:r1").length, 2);
  sender.dispose();
  sharedHub.dispose();
  assert.equal(sharedEnv.broadcast.openPorts(), 0);
  assert.equal(bus.openPorts(), 0);
});
