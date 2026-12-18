/* Sync-engine tests over an in-memory transport (Node --test). */
import assert from "node:assert/strict";
import test from "node:test";
import type { Document, Message } from "../../api/types.ts";
import {
  createPublication,
  RealtimeClient,
  roomChannel,
  userChannel,
  type RealtimeCursor,
  type RealtimeEvent,
  type RealtimePublication,
  type RealtimeTimerScheduler,
  type RealtimeTransport,
  type RealtimeTransportHandlers,
} from "../index.ts";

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

function docUpdated(roomId: string, seq: number, revision: number): RealtimeEvent {
  const document: Document = {
    roomId,
    title: "Doc",
    bodyMarkdown: `rev ${revision}`,
    revision,
    updatedBy: "u2",
    updatedAt: "2026-12-19T00:00:00.000Z",
    createdAt: "2026-12-19T00:00:00.000Z",
  };
  return { kind: "document.updated", roomId, roomSeq: seq, atMs: seq, document };
}

function typing(roomId: string, userId: string, isTyping: boolean, atMs = 1): RealtimeEvent {
  return { kind: "typing.updated", roomId, userId, typing: isTyping, sentAtMs: atMs };
}

function presence(roomId: string, userIds: string[]): RealtimeEvent {
  return { kind: "presence.updated", roomId, userIds, updatedAtMs: 1 };
}

function readState(userId: string, lastReadSeq: number): RealtimeEvent {
  return {
    kind: "read_state.updated",
    userId,
    roomId: "r1",
    lastReadSeq,
    updatedAt: "2026-12-19T00:00:00.000Z",
    atMs: 10,
  };
}

class FakeTransport implements RealtimeTransport {
  handlers: RealtimeTransportHandlers | null = null;
  channels: string[] = [];
  connects = 0;
  disconnects = 0;
  online = false;
  history = new Map<string, RealtimePublication[]>();
  historyGate: Promise<void> | null = null;
  historyCalls: Array<{ channel: string; after?: RealtimeCursor }> = [];

  connect(handlers: RealtimeTransportHandlers): void {
    this.handlers = handlers;
    this.connects += 1;
  }

  setChannels(channels: readonly string[]): void {
    this.channels = [...channels];
  }

  disconnect(): void {
    this.disconnects += 1;
    this.online = false;
  }

  async fetchHistory(
    channel: string,
    after?: RealtimeCursor,
  ): Promise<readonly RealtimePublication[]> {
    this.historyCalls.push({ channel, ...(after ? { after } : {}) });
    if (this.historyGate) await this.historyGate;
    return this.history.get(channel) ?? [];
  }

  goOnline(): void {
    this.online = true;
    this.handlers?.onConnectionChange(true);
  }

  goOffline(): void {
    this.online = false;
    this.handlers?.onConnectionChange(false);
  }

  deliver(event: RealtimeEvent): void {
    if (!this.online) return;
    this.handlers?.onPublication(createPublication(event));
  }

  deliverRaw(publication: unknown): void {
    if (!this.online) return;
    this.handlers?.onPublication(publication as RealtimePublication);
  }

  seed(event: RealtimeEvent): RealtimePublication {
    const publication = createPublication(event);
    const list = this.history.get(publication.channel) ?? [];
    list.push(publication);
    this.history.set(publication.channel, list);
    return publication;
  }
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

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

function setup(
  options: {
    rooms?: string[];
    maxLog?: number;
    typingTtlMs?: number;
    transport?: FakeTransport;
  } = {},
) {
  const transport = options.transport ?? new FakeTransport();
  const scheduler = new ManualScheduler();
  const client = new RealtimeClient({
    transport,
    userId: "u1",
    rooms: options.rooms ?? ["r1"],
    ...(options.maxLog !== undefined ? { maxLog: options.maxLog } : {}),
    ...(options.typingTtlMs !== undefined ? { typingTtlMs: options.typingTtlMs } : {}),
    now: () => scheduler.now,
    scheduler,
  });
  return { transport, scheduler, client };
}

async function connectOnline(client: RealtimeClient, transport: FakeTransport): Promise<void> {
  client.connect();
  transport.goOnline();
  await flush();
}

test("lifecycle: connect, subscribe/unsubscribe channels, snapshots, cleanup", async () => {
  const { client, transport, scheduler } = setup({ rooms: ["r1"] });
  assert.equal(client.getSnapshot().status, "idle");
  const statuses: string[] = [];
  const stopSnapshots = client.onSnapshot((snapshot) => statuses.push(snapshot.status));

  client.connect();
  assert.equal(client.getSnapshot().status, "connecting");
  transport.goOnline();
  await flush();
  assert.equal(client.getSnapshot().status, "connected");
  assert.deepEqual(transport.channels, [userChannel("u1"), roomChannel("r1")]);
  assert.deepEqual(client.getSnapshot().subscriptions, ["user:u1", "room:r1"]);

  // Subscribe a second room; new room gets catch-up, existing channel state stays.
  const events: RealtimeEvent[] = [];
  client.onEvent((event) => events.push(event));
  transport.deliver(created("r1", 1));
  client.setRooms(["r1", "r2"]);
  await flush();
  assert.deepEqual(transport.channels, ["user:u1", "room:r1", "room:r2"]);
  assert.deepEqual(events.map((event) => event.kind), ["message.created"]);

  // Unsubscribe r1: subsequent r1 publications are ignored, typing/presence cleared.
  transport.deliver(typing("r1", "u2", true));
  transport.deliver(presence("r1", ["u1", "u2"]));
  assert.deepEqual(client.getSnapshot().typing.r1, ["u2"]);
  assert.deepEqual(client.getSnapshot().presence.r1?.userIds, ["u1", "u2"]);
  client.setRooms(["r2"]);
  assert.equal(client.getSnapshot().typing.r1, undefined);
  assert.equal(client.getSnapshot().presence.r1, undefined);
  transport.deliver(created("r1", 2));
  await flush();
  assert.equal(client.getSnapshot().log.filter((entry) => entry.channel === "room:r1").length, 1);
  assert.equal(client.pendingTimerCount(), 0);

  // Close: disconnects transport, clears timers/subscriptions/listeners, idempotent.
  transport.deliver(typing("r2", "u2", true));
  assert.equal(client.pendingTimerCount(), 1);
  client.close();
  assert.equal(transport.disconnects, 1);
  assert.equal(client.getSnapshot().status, "closed");
  assert.deepEqual(client.getSnapshot().subscriptions, []);
  assert.equal(client.pendingTimerCount(), 0);
  assert.equal(scheduler.timers.size, 0);
  const before = statuses.length;
  client.close();
  assert.equal(transport.disconnects, 1);
  assert.equal(statuses.length, before);
  assert.throws(() => client.setRooms(["r1"]));
  assert.throws(() => client.connect());
  assert.ok(statuses.includes("connecting"));
  assert.ok(statuses.includes("connected"));
  stopSnapshots();
});

test("ordering: contiguous roomSeq, duplicate suppression, gap blocks + catch-up settles", async () => {
  const { client, transport } = setup({ maxLog: 10 });
  await connectOnline(client, transport);
  const events: number[] = [];
  client.onEvent((event) => {
    if (event.kind === "message.created") events.push(event.roomSeq);
  });

  transport.deliver(created("r1", 1));
  transport.deliver(created("r1", 2));
  transport.deliver(created("r1", 2)); // duplicate
  transport.deliver(created("r1", 4)); // gap: seq 3 missing
  assert.deepEqual(events, [1, 2]);
  assert.equal(client.getSnapshot().gaps["room:r1"], 1);
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 2);

  // History has 3, 4, 5; catch-up applies them in order and clears the gap.
  transport.seed(created("r1", 3));
  transport.seed(created("r1", 4));
  transport.seed(created("r1", 5));
  await flush();
  assert.deepEqual(events, [1, 2, 3, 4, 5]);
  assert.equal(client.getSnapshot().gaps["room:r1"], undefined);
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 5);
  assert.equal(client.getSnapshot().catchUpCount, 3);
  assert.deepEqual(
    client.getSnapshot().log.map((entry) => entry.seq),
    [1, 2, 3, 4, 5],
  );
  assert.ok(transport.historyCalls.some((call) => call.channel === "room:r1"));

  // Subsequent live events continue normally.
  transport.deliver(created("r1", 6));
  transport.deliver(created("r1", 1)); // stale duplicate
  assert.deepEqual(events, [1, 2, 3, 4, 5, 6]);
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 6);
});

test("first live event with seq > 1 triggers recovery when history exists", async () => {
  const { client, transport } = setup();
  await connectOnline(client, transport);
  transport.seed(created("r1", 1));
  transport.seed(created("r1", 2));
  transport.deliver(created("r1", 2));
  assert.equal(client.getSnapshot().log.length, 0);
  await flush();
  assert.deepEqual(
    client.getSnapshot().log.map((entry) => entry.seq),
    [1, 2],
  );
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 2);
});

test("without a history source, first live seq baselines and later gaps wait for ordering", async () => {
  const handlers: { current: RealtimeTransportHandlers | null } = { current: null };
  let channels: string[] = [];
  const transport: RealtimeTransport = {
    connect: (next) => {
      handlers.current = next;
    },
    setChannels: (next) => {
      channels = [...next];
    },
    disconnect: () => {},
  };
  const client = new RealtimeClient({ transport, userId: "u1", rooms: ["r1"] });
  client.connect();
  handlers.current!.onConnectionChange(true);
  await flush();
  assert.deepEqual(channels, ["user:u1", "room:r1"]);
  assert.equal(client.getSnapshot().status, "connected");

  handlers.current!.onPublication(createPublication(created("r1", 5)));
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 5);
  handlers.current!.onPublication(createPublication(created("r1", 8)));
  assert.equal(client.getSnapshot().gaps["room:r1"], 1);
  assert.equal(client.getSnapshot().log.length, 1);
  handlers.current!.onPublication(createPublication(created("r1", 6)));
  handlers.current!.onPublication(createPublication(created("r1", 7)));
  assert.deepEqual(
    client.getSnapshot().log.map((entry) => entry.seq),
    [5, 6, 7],
  );
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 7);
  assert.equal(client.getSnapshot().gaps["room:r1"], 1);
  handlers.current!.onPublication(createPublication(created("r1", 8)));
  assert.equal(client.getSnapshot().cursors["room:r1"]?.seq, 8);
  assert.equal(client.getSnapshot().gaps["room:r1"], undefined);
});

test("reconnect: offline clears subscriptions, reconnecting replays missed events once", async () => {
  const { client, transport } = setup({ maxLog: 20 });
  await connectOnline(client, transport);
  transport.deliver(created("r1", 1));
  transport.seed(created("r1", 2));
  transport.seed(created("r1", 3));
  const statuses: string[] = [];
  client.onSnapshot((snapshot) => statuses.push(snapshot.status));

  transport.goOffline();
  assert.equal(client.getSnapshot().status, "offline");
  assert.deepEqual(client.getSnapshot().subscriptions, []);
  transport.deliver(created("r1", 2)); // ignored while offline
  assert.equal(transport.channels.length > 0, true);

  transport.goOnline();
  assert.equal(client.getSnapshot().status, "reconnecting");
  await flush();
  assert.equal(client.getSnapshot().status, "connected");
  assert.equal(client.getSnapshot().reconnectCount, 1);
  assert.equal(client.getSnapshot().catchUpCount, 2);
  assert.deepEqual(
    client.getSnapshot().log.map((entry) => entry.seq),
    [1, 2, 3],
  );
  assert.equal(statuses[0], "offline");
  assert.ok(statuses.includes("reconnecting"));
  assert.equal(statuses.at(-1), "connected");
  assert.equal(statuses.filter((status) => status === "offline").length, 1);
  const callCount = transport.historyCalls.length;
  await client.recoverNow();
  assert.equal(transport.historyCalls.length, callCount + 2);
  assert.equal(client.getSnapshot().log.length, 3);
});

test("ephemeral typing: self ignored, 5s expiry, explicit stop, presence sorted/deduped", async () => {
  const { client, transport, scheduler } = setup({ typingTtlMs: 5000 });
  await connectOnline(client, transport);
  const applied: RealtimeEvent[] = [];
  client.onEvent((event) => applied.push(event));

  // Own typing is ignored and schedules no timer.
  transport.deliver(typing("r1", "u1", true));
  assert.equal(client.getSnapshot().typing.r1, undefined);
  assert.equal(client.pendingTimerCount(), 0);

  transport.deliver(typing("r1", "u2", true));
  transport.deliver(typing("r1", "u3", true));
  assert.deepEqual(client.getSnapshot().typing.r1, ["u2", "u3"]);
  assert.equal(client.pendingTimerCount(), 1);
  assert.equal(applied.length, 0);
  assert.equal(client.getSnapshot().log.length, 0);

  scheduler.advance(3000);
  transport.deliver(typing("r1", "u3", false));
  assert.deepEqual(client.getSnapshot().typing.r1, ["u2"]);
  scheduler.advance(1999);
  assert.deepEqual(client.getSnapshot().typing.r1, ["u2"]);
  scheduler.advance(1);
  assert.equal(client.getSnapshot().typing.r1, undefined);
  assert.equal(client.pendingTimerCount(), 0);

  // Refreshing typing extends expiry.
  scheduler.now = 2000;
  transport.deliver(typing("r1", "u2", true));
  scheduler.advance(4000);
  transport.deliver(typing("r1", "u2", true));
  scheduler.advance(4000);
  assert.deepEqual(client.getSnapshot().typing.r1, ["u2"]);
  scheduler.advance(1000);
  assert.equal(client.getSnapshot().typing.r1, undefined);

  transport.deliver(presence("r1", ["u3", "u1", "u3", "u2"]));
  assert.deepEqual(client.getSnapshot().presence.r1, {
    roomId: "r1",
    userIds: ["u1", "u2", "u3"],
    updatedAtMs: 1,
  });
});

test("user channel events reach listeners/log; wrong channel or malformed frames are dropped", async () => {
  const { client, transport } = setup({ rooms: ["r1"], maxLog: 10 });
  await connectOnline(client, transport);
  const applied: string[] = [];
  client.onEvent((event) => applied.push(event.kind));

  transport.deliver(readState("u1", 3));
  assert.deepEqual(applied, ["read_state.updated"]);
  assert.equal(client.getSnapshot().log[0]?.channel, "user:u1");
  assert.equal(client.getSnapshot().log[0]?.seq, undefined);

  transport.deliverRaw({ channel: "user:u1", data: { kind: "nope" } });
  transport.deliverRaw({ channel: "room:r2", data: created("r2", 1) });
  transport.deliverRaw({ channel: "room:r1", seq: 99, data: created("r1", 1) });
  transport.deliverRaw({
    channel: "user:u1",
    data: { kind: "read_state.updated", userId: "u1" },
  });
  assert.deepEqual(applied, ["read_state.updated"]);
  assert.equal(client.getSnapshot().log.length, 1);
  assert.deepEqual(client.getSnapshot().gaps, {});
});

test("bounded log keeps newest entries and enforced maxLog=0", async () => {
  const { client, transport } = setup({ rooms: ["r1"], maxLog: 3 });
  await connectOnline(client, transport);
  for (let seq = 1; seq <= 6; seq += 1) transport.deliver(created("r1", seq));
  const snapshot = client.getSnapshot();
  assert.deepEqual(snapshot.log.map((entry) => entry.seq), [4, 5, 6]);
  assert.deepEqual(snapshot.log.map((entry) => entry.id), [4, 5, 6]);
  const frozen = snapshot.log.map((entry) => entry.seq);
  transport.deliver(created("r1", 7));
  assert.deepEqual(frozen, [4, 5, 6]); // previous snapshot untouched
  assert.deepEqual(client.getSnapshot().log.map((entry) => entry.seq), [5, 6, 7]);

  const zero = setup({ rooms: ["r1"], maxLog: 0 });
  await connectOnline(zero.client, zero.transport);
  zero.transport.deliver(created("r1", 1));
  assert.equal(zero.client.getSnapshot().log.length, 0);
  assert.equal(zero.client.getSnapshot().cursors["room:r1"]?.seq, 1);
});

test("document revisions: envelope revision matches snapshot, stale deferred until seq catches up", async () => {
  const { client, transport } = setup({ rooms: ["d1"] });
  await connectOnline(client, transport);
  const revisions: number[] = [];
  client.onEvent((event) => {
    if (event.kind === "document.updated") revisions.push(event.document.revision);
  });
  transport.deliver(docUpdated("d1", 1, 1));
  transport.deliver(docUpdated("d1", 2, 2));
  transport.deliver(docUpdated("d1", 2, 2)); // duplicate seq+revision
  assert.deepEqual(revisions, [1, 2]);
  assert.deepEqual(client.getSnapshot().cursors["room:d1"], { seq: 2, revision: 2 });
  assert.equal(client.getSnapshot().log[1]?.revision, 2);

  transport.seed(docUpdated("d1", 3, 3));
  transport.deliver(docUpdated("d1", 3, 3));
  await flush();
  assert.deepEqual(revisions, [1, 2, 3]);
  assert.deepEqual(client.getSnapshot().cursors["room:d1"], { seq: 3, revision: 3 });
});

test("recoverNow mid-flight and close during catch-up never apply stale results", async () => {
  const { client, transport } = setup({ rooms: ["r1"] });
  await connectOnline(client, transport);
  transport.seed(created("r1", 1));

  let release!: () => void;
  transport.historyGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const recovery = client.recoverNow("room:r1");
  const recoveryAgain = client.recoverNow("room:r1");
  assert.equal(await recoveryAgain, 0); // already pending
  client.close();
  release();
  await recovery;
  assert.equal(client.getSnapshot().log.length, 0);
  assert.equal(client.getSnapshot().status, "closed");
  await flush();
  assert.equal(client.getSnapshot().log.length, 0);
});

test("setRooms validation and ordering; no-op when unchanged", async () => {
  const { client, transport } = setup({ rooms: ["r1", "r2"] });
  await connectOnline(client, transport);
  const callsBefore = transport.historyCalls.length;
  client.setRooms(["r1", "r1", "r2"]);
  assert.equal(transport.historyCalls.length, callsBefore);
  assert.deepEqual(client.getSnapshot().rooms, ["r1", "r2"]);
  assert.throws(() => client.setRooms(["r1", "bad room"]));
  client.setRooms([]);
  assert.deepEqual(client.getSnapshot().rooms, []);
  assert.deepEqual(client.getSnapshot().subscriptions, ["user:u1"]);
  assert.deepEqual(transport.channels, ["user:u1"]);
});
