/* Single-flight workspace directory store + room cache tests.
 * Spy ChatApi counts exact RPC fan-out for hydration, workspace switches and
 * directory mutations. */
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
const { hydrateChatFromRemote } = await import("../../chat/remote-bridge.ts");
const { createWorkspaceDirectoryStore, getWorkspaceDirectory } = await import(
  "../directory-store.ts"
);
const { createWorkspaceController } = await import("../controller.ts");

interface SpyCall {
  method: string;
  input: unknown;
}

interface Room {
  id: string;
  kind: string;
  name: string;
  topic: string;
  ownerId: string;
  lastSeq: number;
  lastActivityAtMs: number;
  createdAt: string;
}

interface Workspace {
  id: string;
  name: string;
  initials: string;
  tone: string;
  domain: string;
  inviteCode: string;
  ownerId: string;
  createdAt: string;
}

function makeRoom(id: string, name: string): Room {
  return {
    id,
    kind: "group",
    name,
    topic: "",
    ownerId: "alex",
    lastSeq: 1,
    lastActivityAtMs: 1_760_000_000_000,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function workspace(id: string, name: string): Workspace {
  return {
    id,
    name,
    initials: name.slice(0, 1).toUpperCase(),
    tone: "accent",
    domain: id,
    inviteCode: `CODE-${id.toUpperCase()}`,
    ownerId: "alex",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

function makeRooms(workspaceId: string, count: number): Room[] {
  const rooms: Room[] = [];
  for (let i = 0; i < count; i += 1) {
    const name = i === 0 ? "general" : `${workspaceId}-room-${String(i).padStart(4, "0")}`;
    rooms.push(makeRoom(`${workspaceId}-${i === 0 ? "general" : `room-${i}`}`, name));
  }
  return rooms;
}

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function createSpyApi(options: { roomCounts?: Record<string, number> } = {}) {
  const calls: SpyCall[] = [];
  const record = <T>(method: string, fn: (input: any) => Promise<T>) =>
    (input?: any): Promise<T> => {
      calls.push({ method, input });
      return fn(input ?? {});
    };

  const workspaces: Workspace[] = [
    workspace("chat", "Chat Studio"),
    workspace("atlas", "Atlas"),
    workspace("garden", "Garden"),
  ];
  let activeWorkspaceId = "chat";
  let nextId = 1;
  const counts = options.roomCounts ?? { chat: 445, atlas: 2, garden: 0 };
  const roomsByWorkspace: Record<string, Room[]> = {};
  for (const [id, count] of Object.entries(counts)) roomsByWorkspace[id] = makeRooms(id, count);

  const view = (
    extra: Record<string, unknown> = {},
  ): {
    workspaces: Workspace[];
    activeWorkspaceId: string;
    channels: never[];
  } => ({
    workspaces: workspaces.map((item) => ({ ...item })),
    activeWorkspaceId,
    channels: [],
    ...extra,
  });

  const api = {
    session: {
      getMe: record("session.getMe", async () => ({
        id: "alex",
        handle: "alex",
        displayName: "Alex Kim",
        emailVerified: true,
        createdAt: "2026-01-01T00:00:00.000Z",
      })),
    },
    rooms: {
      listRooms: record("rooms.listRooms", async (req) => {
        const workspaceId = req.workspaceId ?? "";
        const all = roomsByWorkspace[workspaceId] ?? [];
        const offset = req.cursor ? Number.parseInt(req.cursor, 10) || 0 : 0;
        const limit = Math.min(200, Math.max(1, req.pageSize ?? 50));
        const page = all.slice(offset, offset + limit).map((room) => ({ ...room }));
        const nextCursor =
          offset + page.length < all.length ? String(offset + page.length) : undefined;
        return {
          rooms: page,
          readStates: [],
          ...(nextCursor ? { nextCursor } : {}),
        };
      }),
    },
    messages: {
      getHistory: record("messages.getHistory", async (req) => ({
        messages: [
          {
            id: `m-${req.roomId}`,
            roomId: req.roomId,
            roomSeq: 1,
            senderId: "maya",
            clientMessageId: "c-1",
            kind: "text",
            text: "hello",
            attachments: [],
            createdAt: "2026-12-19T11:00:00.000Z",
          },
        ],
        hasMore: false,
      })),
      markRead: record("messages.markRead", async () => ({})),
    },
    realtime: {
      getPresence: record("realtime.getPresence", async () => ({ userIds: [] })),
    },
    workspaces: {
      list: record("workspaces.list", async () => view()),
      select: record("workspaces.select", async (req) => {
        activeWorkspaceId = req.workspaceId;
        return view({
          workspace: { ...workspaces.find((item) => item.id === req.workspaceId)! },
        });
      }),
      create: record("workspaces.create", async (req) => {
        const created = workspace(`new-${nextId}`, req.name);
        nextId += 1;
        workspaces.push(created);
        activeWorkspaceId = created.id;
        const channel = {
          id: `${created.id}-general`,
          workspaceId: created.id,
          name: "general",
          kind: "text",
          topic: "",
          category: "Channels",
          memberIds: [],
          createdBy: "alex",
          createdAt: created.createdAt,
        };
        roomsByWorkspace[created.id] = [makeRoom(channel.id, "general")];
        return view({ workspace: { ...created }, channel, created: true, channels: [channel] });
      }),
      updateGeneral: record("workspaces.updateGeneral", async (req) => {
        const target = workspaces.find((item) => item.id === req.workspaceId)!;
        target.name = req.name;
        target.initials = req.icon;
        target.domain = req.domain;
        target.inviteCode = req.inviteCode;
        return view({ workspace: { ...target } });
      }),
      rename: record("workspaces.rename", async (req) => {
        const target = workspaces.find((item) => item.id === req.workspaceId)!;
        target.name = req.name;
        return view({ workspace: { ...target } });
      }),
      deleteWorkspace: record("workspaces.deleteWorkspace", async (req) => {
        const index = workspaces.findIndex((item) => item.id === req.workspaceId);
        if (index >= 0) workspaces.splice(index, 1);
        if (activeWorkspaceId === req.workspaceId) activeWorkspaceId = workspaces[0]!.id;
        return view();
      }),
      createChannel: record("workspaces.createChannel", async (req) => {
        const id = `${req.workspaceId}-${req.name}`;
        const room = makeRoom(id, req.name);
        (roomsByWorkspace[req.workspaceId] ??= []).push(room);
        const channel = {
          id,
          workspaceId: req.workspaceId,
          name: req.name,
          kind: "text",
          topic: "",
          category: "Channels",
          memberIds: [],
          createdBy: "alex",
          createdAt: room.createdAt,
        };
        return view({ channel, created: true, channels: [channel] });
      }),
      openDirectMessage: record("workspaces.openDirectMessage", async (req) => {
        const id = `${req.workspaceId}-dm-${req.userId}`;
        const room = makeRoom(id, req.userName ?? req.userId);
        (roomsByWorkspace[req.workspaceId] ??= []).push(room);
        const channel = {
          id,
          workspaceId: req.workspaceId,
          name: room.name,
          kind: "dm",
          topic: "",
          category: "Direct messages",
          memberIds: [],
          createdBy: "alex",
          createdAt: room.createdAt,
        };
        return view({ channel, created: true, channels: [channel] });
      }),
      getAccess: record("workspaces.getAccess", async () => ({
        workspaceId: "chat",
        state: {},
      })),
      updateAccess: record("workspaces.updateAccess", async () => ({
        workspaceId: "chat",
        state: {},
      })),
      reset: record("workspaces.reset", async () => view()),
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
    resetCalls() {
      calls.length = 0;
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

test("shared directory store is reused when the API already wraps it", () => {
  const inner = createWorkspaceDirectoryStore({} as never);
  const api = { workspaces: inner } as never;
  assert.equal(getWorkspaceDirectory(api), inner);
});

test("directory hydration is single-flight across chat hydration + WorkspaceController", async () => {
  const spy = createSpyApi();
  const store = createTestStore();
  const directory = getWorkspaceDirectory(spy.api as never);
  const controller = createWorkspaceController({
    api: directory,
    storage: memoryStorage(),
    now: () => "2026-12-19T12:00:00.000Z",
  });

  const [view, , hydrated] = await Promise.all([
    directory.list(),
    controller.hydrate(),
    hydrateChatFromRemote(store, spy.api as never, () => false),
  ]);
  assert.ok(hydrated);
  assert.equal(spy.count("workspaces.list"), 1);
  assert.equal(spy.count("rooms.listRooms"), 3);
  assert.equal(spy.inputs("rooms.listRooms").every((input: any) => input.workspaceId === "chat" && input.pageSize === 200), true);
  assert.equal(view.workspaces.length, 3);
  assert.equal(view.activeWorkspaceId, "chat");
  assert.equal(view.channels.length, 445);
  assert.ok(view.channels.every((channel) => channel.workspaceId === "chat"));
  assert.equal(controller.getSnapshot().activeWorkspaceId, "chat");
  assert.equal(controller.getSnapshot().channels.length, 445);
  // Second list is cache-only.
  await directory.list();
  assert.equal(spy.count("workspaces.list"), 1);
  assert.equal(spy.count("rooms.listRooms"), 3);
  store.dispose();
});

test("workspace switch lists only the newly active workspace's channels", async () => {
  const spy = createSpyApi();
  const directory = getWorkspaceDirectory(spy.api as never);
  await directory.list();
  assert.equal(spy.count("workspaces.list"), 1);
  assert.equal(spy.count("rooms.listRooms"), 3);
  spy.resetCalls();

  const atlas = await directory.select({ workspaceId: "atlas" });
  assert.equal(atlas.activeWorkspaceId, "atlas");
  assert.equal(atlas.channels.length, 2);
  assert.ok(atlas.channels.every((channel) => channel.workspaceId === "atlas"));
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("workspaces.select"), 1);
  assert.equal(spy.count("rooms.listRooms"), 1);
  assert.deepEqual(spy.inputs("rooms.listRooms"), [
    { pageSize: 200, workspaceId: "atlas" },
  ]);

  // Returning to a cached workspace needs no second directory walk.
  spy.resetCalls();
  const chat = await directory.select({ workspaceId: "chat" });
  assert.equal(chat.activeWorkspaceId, "chat");
  assert.equal(chat.channels.length, 445);
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("workspaces.select"), 1);
  assert.equal(spy.count("rooms.listRooms"), 0);
});

test("directory mutations update/invalidate caches without redundant list RPCs", async () => {
  const spy = createSpyApi();
  const directory = getWorkspaceDirectory(spy.api as never);
  await directory.list();
  spy.resetCalls();

  const renamed = await directory.rename({ workspaceId: "chat", name: "Chat Co" });
  assert.equal(renamed.workspaces.find((item) => item.id === "chat")?.name, "Chat Co");
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("rooms.listRooms"), 0);

  const general = await directory.updateGeneral({
    workspaceId: "chat",
    name: "Chat Co",
    icon: "CC",
    domain: "chat-co",
    inviteCode: "NEW-CODE",
  });
  assert.equal(general.workspace?.name, "Chat Co");
  assert.equal(general.channels.length, 445);
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("rooms.listRooms"), 0);

  const created = await directory.create({ name: "New Team", initials: "NT" });
  assert.equal(created.activeWorkspaceId, "new-1");
  assert.equal(created.workspaces.length, 4);
  assert.equal(created.channels.length, 1);
  assert.equal(created.channels[0]!.workspaceId, "new-1");
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("rooms.listRooms"), 0);

  spy.resetCalls();
  const deleted = await directory.deleteWorkspace({ workspaceId: "new-1" });
  assert.equal(deleted.activeWorkspaceId, "chat");
  assert.equal(deleted.workspaces.length, 3);
  assert.equal(deleted.channels.length, 445);
  assert.equal(spy.count("workspaces.list"), 0);
  assert.equal(spy.count("rooms.listRooms"), 0);

  // Adding a channel invalidates that workspace's room cache; the mutation
  // response carries the updated channel list, and the next list re-walks.
  spy.resetCalls();
  const channel = await directory.createChannel({
    workspaceId: "chat",
    name: "ops",
    kind: "text",
  });
  assert.equal(channel.channel?.id, "chat-ops");
  assert.equal(spy.count("rooms.listRooms"), 0);
  const rooms = await directory.listRooms("chat");
  assert.equal(rooms.length, 446);
  assert.equal(spy.count("rooms.listRooms"), 3);
  assert.equal(spy.count("workspaces.list"), 0);

  // Reset drops metadata + rooms and reloads once.
  spy.resetCalls();
  const reset = await directory.reset();
  assert.equal(reset.activeWorkspaceId, "chat");
  assert.equal(spy.count("workspaces.reset"), 1);
  assert.equal(spy.count("workspaces.list"), 1);
  assert.equal(spy.count("rooms.listRooms"), 3);
});
