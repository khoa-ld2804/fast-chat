/* Lazy remote room-history loading + active-only presence tests.
 * Uses a spy ChatApi; generated TS (enums) is transpiled via TypeScript hook. */

import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    if (specifier.startsWith("~/")) {
      const base = path.join(ROOT, specifier.slice(2));
      for (const candidate of path.extname(base)
        ? [base]
        : [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.includes("/src/gen/") && url.endsWith(".ts")) {
      const source = fs.readFileSync(fileURLToPath(url), "utf8");
      return {
        format: "module",
        source: ts.transpileModule(source, {
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
          },
        }).outputText,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const { createChatStore } = await import("../../../core/chat/store.ts");
const {
  attachRemoteBridge,
  hydrateChatFromRemote,
  hydrateWorkspaceRooms,
} = await import("../remote-bridge.ts");

interface SpyCall {
  method: string;
  input: unknown;
}
interface ApiRoom {
  id: string;
  kind: string;
  name: string;
  topic: string;
  ownerId: string;
  lastSeq: number;
  lastActivityAtMs: number;
  createdAt: string;
}
interface ApiMessage {
  id: string;
  roomId: string;
  roomSeq: number;
  senderId: string;
  clientMessageId: string;
  kind: string;
  text: string;
  attachments: never[];
  createdAt: string;
}

const ROOMS_BY_WORKSPACE: Record<string, ApiRoom[]> = {
  chat: [
    room("general", "general", 10),
    room("design", "design", 7),
    room("engineering", "engineering", 4),
  ],
  atlas: [
    room("atlas-general", "general", 20),
    room("atlas-design", "design", 21),
  ],
};

function room(id: string, name: string, lastSeq: number): ApiRoom {
  return {
    id,
    kind: "group",
    name,
    topic: "",
    ownerId: "alex",
    lastSeq,
    lastActivityAtMs: 1_760_000_000_000,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function message(roomId: string, seq: number, text = `msg ${roomId} ${seq}`): ApiMessage {
  return {
    id: `${roomId}-m${seq}`,
    roomId,
    roomSeq: seq,
    senderId: "maya",
    clientMessageId: `c-${roomId}-${seq}`,
    kind: "text",
    text,
    attachments: [],
    createdAt: "2026-12-19T11:00:00.000Z",
  };
}

function createSpyApi(options: {
  roomsByWorkspace?: Record<string, ApiRoom[]>;
  getHistory?: (input: { roomId: string; limit?: number; beforeSeq?: number }) => Promise<{
    messages: ApiMessage[];
    hasMore: boolean;
    firstSeq: number;
    lastSeq: number;
  }>;
} = {}) {
  const calls: SpyCall[] = [];
  const roomsByWorkspace = options.roomsByWorkspace ?? ROOMS_BY_WORKSPACE;
  const record = <T>(method: string, fn: (input: never) => Promise<T>) =>
    (input?: unknown): Promise<T> => {
      calls.push({ method, input });
      return fn(input as never);
    };

  const defaultHistory = async (input: { roomId: string }) => {
    const listed = Object.values(roomsByWorkspace)
      .flat()
      .find((r) => r.id === input.roomId);
    const messages = [message(input.roomId, 1), message(input.roomId, Math.max(1, listed?.lastSeq ?? 1))];
    return {
      messages,
      hasMore: false,
      firstSeq: messages[0]!.roomSeq,
      lastSeq: messages[messages.length - 1]!.roomSeq,
    };
  };

  const api = {
    auth: {},
    session: {
      getMe: record("session.getMe", async () => ({
        id: "alex",
        handle: "alex",
        displayName: "Alex Kim",
        team: "Design",
        emailVerified: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      })),
    },
    rooms: {
      listRooms: record(
        "rooms.listRooms",
        async (input?: { workspaceId?: string }) => ({
          rooms: (roomsByWorkspace[input?.workspaceId ?? "chat"] ?? []).map((r) => ({
            ...r,
            memberIds: ["alex"],
          })),
          readStates: [],
        }),
      ),
      markRead: record("rooms.markRead", async () => ({})),
    },
    messages: {
      getHistory: record("messages.getHistory", options.getHistory ?? defaultHistory),
    },
    realtime: {
      getPresence: record("realtime.getPresence", async () => ({
        roomId: "general",
        userIds: ["maya"],
        updatedAtMs: 1,
      })),
      sendTyping: async () => ({}),
    },
    workspaces: {
      list: record("workspaces.list", async () => ({
        workspaces: [
          {
            id: "chat",
            name: "Chat Studio",
            initials: "C",
            tone: "accent",
            domain: "chat",
            inviteCode: "CODE",
            ownerId: "alex",
            createdAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        activeWorkspaceId: "chat",
        channels: [],
      })),
    },
  };

  return {
    api,
    calls,
    count(method: string) {
      return calls.filter((call) => call.method === method).length;
    },
    inputs(method: string) {
      return calls.filter((call) => call.method === method).map((call) => call.input);
    },
  };
}

function createTestStore() {
  return createChatStore({
    ports: {
      scheduler: {
        setTimeout: () => 1,
        clearTimeout: () => {},
      },
    },
  });
}

function createFakeRealtime() {
  const setRoomsCalls: string[][] = [];
  let disconnected = false;
  return {
    handle: {
      setRooms(ids: readonly string[]) {
        setRoomsCalls.push([...ids]);
      },
      async refreshTokens() {},
      disconnect() {
        disconnected = true;
      },
    },
    setRoomsCalls,
    isDisconnected: () => disconnected,
  };
}

async function flush() {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
}

test("hydrateWorkspaceRooms: ListRooms + only the active room's latest 200 history", async () => {
  const spy = createSpyApi();
  const store = createTestStore();
  const res = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "chat",
    resetSession: true,
  });
  assert.ok(res);
  assert.deepEqual(res.roomIds, ["general", "design", "engineering"]);
  assert.equal(res.activeRoomId, "general");
  assert.equal(spy.count("rooms.listRooms"), 1);
  assert.equal(spy.count("messages.getHistory"), 1);
  assert.deepEqual(spy.inputs("messages.getHistory"), [
    { roomId: "general", limit: 200, beforeSeq: 11 },
  ]);
  const ctx = store.getContext();
  assert.equal(ctx.activeRoomId, "general");
  assert.ok(ctx.messagesByRoom.general && ctx.messagesByRoom.general.length > 0);
  assert.equal(ctx.messagesByRoom.design, undefined);
  assert.equal(ctx.messagesByRoom.engineering, undefined);
  store.dispose();
});

test("hydrateWorkspaceRooms: picks usable general/design by metadata and preserves active on refresh", async () => {
  const rooms = [
    room("general", "general", 0),
    room("design", "design", 5),
    room("engineering", "engineering", 0),
  ];
  const spy = createSpyApi({ roomsByWorkspace: { chat: rooms } });
  const store = createTestStore();
  const first = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "chat",
    resetSession: true,
  });
  assert.equal(first?.activeRoomId, "design");
  assert.deepEqual(spy.inputs("messages.getHistory"), [
    { roomId: "design", limit: 200, beforeSeq: 6 },
  ]);

  // Non-reset refresh preserves valid previous active room (engineering) and
  // lazily fetches it once without refetching design.
  store.dispatch({ type: "room/loadCommit", roomId: "engineering" });
  const refreshed = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "chat",
    resetSession: false,
  });
  assert.equal(refreshed?.activeRoomId, "engineering");
  const histories = spy.inputs("messages.getHistory") as Array<{ roomId: string }>;
  assert.deepEqual(histories.map((item) => item.roomId), ["design", "engineering"]);
  store.dispose();

  // Forum/document rooms use their own loaders; never call GetHistory on them.
  const forumSpy = createSpyApi({
    roomsByWorkspace: { chat: [{ ...room("load-forum-01", "load-forum-01", 9), kind: "forum" }] },
  });
  const forumStore = createTestStore();
  const forum = await hydrateWorkspaceRooms(forumStore, forumSpy.api as never, {
    workspaceId: "chat",
    resetSession: true,
  });
  assert.equal(forum?.activeRoomId, "load-forum-01");
  assert.equal(forumSpy.count("messages.getHistory"), 0);
  forumStore.dispose();
});

test("hydrateChatFromRemote initial load fetches one room history", async () => {
  const spy = createSpyApi();
  const store = createTestStore();
  const res = await hydrateChatFromRemote(store, spy.api as never, () => false);
  assert.ok(res);
  assert.equal(res.userId, "alex");
  assert.equal(spy.count("rooms.listRooms"), 1);
  assert.equal(spy.count("messages.getHistory"), 1);
  assert.equal((spy.inputs("messages.getHistory")[0] as { roomId: string }).roomId, "general");
  store.dispose();
});

test("bridge selectRoom lazily loads A once, dedupes reselect/parallel, workspace reset clears cache", async () => {
  const gate: { release: (() => void) | null } = { release: null };
  const spy = createSpyApi({
    getHistory: async (input) => {
      if (input.roomId === "engineering") {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
      const listed = Object.values(ROOMS_BY_WORKSPACE)
        .flat()
        .find((r) => r.id === input.roomId);
      return {
        messages: [message(input.roomId, 1), message(input.roomId, listed?.lastSeq ?? 2)],
        hasMore: false,
        firstSeq: 1,
        lastSeq: listed?.lastSeq ?? 2,
      };
    },
  });
  const store = createTestStore();
  const initial = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "chat",
    resetSession: true,
  });
  assert.ok(initial);
  assert.equal(spy.count("messages.getHistory"), 1);
  assert.equal(spy.count("rooms.listRooms"), 1);

  let realtimeOptions: {
    callbacks: { onPresenceInvalidated?: (roomId: string) => void };
  } | null = null;
  const fakeRealtime = createFakeRealtime();
  const bridge = attachRemoteBridge({
    store,
    api: spy.api as never,
    userId: "alex",
    roomIds: initial.roomIds,
    realtimeFactory: ((opts: typeof realtimeOptions) => {
      realtimeOptions = opts;
      return fakeRealtime.handle;
    }) as never,
  });

  // Selecting room A loads its history exactly once.
  store.actions.selectRoom("design");
  bridge.selectRoom("design");
  await flush();
  let historyRooms = (spy.inputs("messages.getHistory") as Array<{ roomId: string }>).map(
    (input) => input.roomId,
  );
  assert.deepEqual(historyRooms, ["general", "design"]);
  assert.ok(store.getContext().messagesByRoom.design?.length);
  assert.equal(spy.count("rooms.markRead"), 1);
  assert.equal((spy.inputs("realtime.getPresence")[0] as { roomId: string }).roomId, "design");

  // Reselecting the loaded room and issuing parallel selects do not refetch.
  store.dispatch({ type: "room/loadCommit", roomId: "design" });
  store.actions.selectRoom("design");
  bridge.selectRoom("design");
  await flush();
  store.actions.selectRoom("engineering");
  bridge.selectRoom("engineering");
  bridge.selectRoom("engineering");
  await flush();
  historyRooms = (spy.inputs("messages.getHistory") as Array<{ roomId: string }>).map(
    (input) => input.roomId,
  );
  assert.equal(historyRooms.filter((id) => id === "design").length, 1);
  assert.equal(historyRooms.filter((id) => id === "engineering").length, 1);
  gate.release?.();
  gate.release = null;
  await flush();
  assert.ok(store.getContext().messagesByRoom.engineering?.length);

  // Presence invalidation for an inactive room is ignored; active is queried.
  const presenceBefore = spy.count("realtime.getPresence");
  assert.ok(realtimeOptions);
  const callbacks = (realtimeOptions as { callbacks: { onPresenceInvalidated?: (roomId: string) => void } }).callbacks;
  store.dispatch({ type: "room/loadCommit", roomId: "design" });
  callbacks.onPresenceInvalidated?.("general");
  await bridge.refreshPresence("general");
  await new Promise((resolve) => setTimeout(resolve, 280));
  assert.equal(spy.count("realtime.getPresence"), presenceBefore);
  callbacks.onPresenceInvalidated?.("design");
  await new Promise((resolve) => setTimeout(resolve, 280));
  const presenceCalls = spy.inputs("realtime.getPresence") as Array<{ roomId: string }>;
  assert.equal(spy.count("realtime.getPresence"), presenceBefore + 1);
  assert.equal(presenceCalls[presenceCalls.length - 1]?.roomId, "design");

  // Workspace switch resets loaded-room cache and only loads the new active room.
  store.actions.selectWorkspace("atlas");
  const atlas = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "atlas",
    resetSession: true,
  });
  assert.equal(atlas?.activeRoomId, "atlas-general");
  historyRooms = (spy.inputs("messages.getHistory") as Array<{ roomId: string }>).map(
    (input) => input.roomId,
  );
  assert.equal(historyRooms.filter((id) => id === "atlas-general").length, 1);
  assert.equal(historyRooms.filter((id) => id === "atlas-design").length, 0);
  assert.equal(store.getContext().messagesByRoom["atlas-general"]?.length, 2);
  assert.equal(store.getContext().messagesByRoom.design, undefined);

  // Switching back clears the loaded set, so chat's active room refetches once.
  store.actions.selectWorkspace("chat");
  const chat = await hydrateWorkspaceRooms(store, spy.api as never, {
    workspaceId: "chat",
    resetSession: true,
  });
  assert.equal(chat?.activeRoomId, "general");
  historyRooms = (spy.inputs("messages.getHistory") as Array<{ roomId: string }>).map(
    (input) => input.roomId,
  );
  assert.equal(historyRooms.filter((id) => id === "general").length, 2);
  assert.equal(historyRooms.filter((id) => id === "design").length, 1);

  bridge.dispose();
  store.dispose();
});
