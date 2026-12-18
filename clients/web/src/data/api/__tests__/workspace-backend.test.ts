/* Mock backend workspace/company API tests: auth gate, persistence, validation. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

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
    return nextResolve(specifier, context);
  },
});

const { createTransportClient } = await import("../../../core/api/client.ts");
const {
  createMockBackend,
  createMockTransport,
  DEMO_EMAIL,
  DEMO_PASSWORD,
} = await import("../mock-backend.ts");

function memoryStorage() {
  const raw = new Map<string, string>();
  return {
    raw,
    getItem(key: string) {
      return raw.has(key) ? raw.get(key)! : null;
    },
    setItem(key: string, value: string) {
      raw.set(key, value);
    },
    removeItem(key: string) {
      raw.delete(key);
    },
  };
}

const NOW = () => 1_760_000_000_000;

async function login(backend: {
  auth: {
    loginEmail(req: { email: string; password: string; deviceId: string }): Promise<unknown>;
  };
}) {
  await backend.auth.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "workspace-test",
  });
}

async function makeBackend(storage = memoryStorage()) {
  const backend = createMockBackend({ latencyMs: 0, storage, now: NOW });
  await login(backend);
  return { backend, storage };
}

function expectReason(
  reason: string,
  check?: (error: { field?: string; message: string }) => void,
) {
  return (error: unknown) => {
    assert.equal((error as { reason?: string }).reason, reason);
    check?.(error as { field?: string; message: string });
    return true;
  };
}

test("workspace API requires an authenticated session", async () => {
  const backend = createMockBackend({ latencyMs: 0, storage: memoryStorage(), now: NOW });
  await assert.rejects(() => backend.workspaces.list(), expectReason("unauthenticated"));
  await assert.rejects(
    () => backend.workspaces.select({ workspaceId: "atlas" }),
    expectReason("unauthenticated"),
  );
  await assert.rejects(
    () => backend.workspaces.create({ name: "Nope" }),
    expectReason("unauthenticated"),
  );
});

test("list returns the seeded directory; switching persists across reload", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  const listed = await backend.workspaces.list();
  assert.deepEqual(
    listed.workspaces.map((workspace) => workspace.id),
    ["chat", "atlas", "northstar", "garden"],
  );
  assert.equal(listed.activeWorkspaceId, "chat");
  assert.equal(listed.workspaces[0]!.name, "Chat Studio");
  assert.ok(listed.channels.some((channel) => channel.workspaceId === "chat" && channel.id === "design"));
  assert.ok(listed.channels.some((channel) => channel.workspaceId === "atlas" && channel.id === "atlas-general"));

  const selected = await backend.workspaces.select({ workspaceId: "atlas" });
  assert.equal(selected.activeWorkspaceId, "atlas");
  const again = await backend.workspaces.select({ workspaceId: "atlas" });
  assert.equal(again.activeWorkspaceId, "atlas");
  await assert.rejects(
    () => backend.workspaces.select({ workspaceId: "ghost" }),
    expectReason("not_found"),
  );

  const reloaded = createMockBackend({ latencyMs: 0, storage, now: NOW });
  assert.equal((await reloaded.workspaces.list()).activeWorkspaceId, "atlas");
  const reloadedApi = createTransportClient(createMockTransport(reloaded));
  assert.equal((await reloadedApi.workspaces.list()).activeWorkspaceId, "atlas");
});

test("updateGeneral and rename persist company identity and validate conflicts", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  const updated = await backend.workspaces.updateGeneral({
    workspaceId: "chat",
    name: "Chat Company",
    icon: "CC",
    domain: "chat-co",
    inviteCode: "NEW-CODE-42",
  });
  assert.equal(updated.workspace?.name, "Chat Company");
  assert.equal(updated.workspace?.initials, "CC");
  assert.equal(updated.workspace?.domain, "chat-co");
  assert.equal(updated.workspace?.inviteCode, "NEW-CODE-42");
  assert.equal(
    updated.workspaces.find((workspace) => workspace.id === "chat")?.name,
    "Chat Company",
  );

  await assert.rejects(
    () =>
      backend.workspaces.updateGeneral({
        workspaceId: "chat",
        name: "Atlas",
        icon: "C",
        domain: "chat-co",
        inviteCode: "NEW-CODE-42",
      }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );
  await assert.rejects(
    () =>
      backend.workspaces.updateGeneral({
        workspaceId: "chat",
        name: "Chat Company",
        icon: "C",
        domain: "atlas",
        inviteCode: "NEW-CODE-42",
      }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "domain")),
  );
  await assert.rejects(
    () =>
      backend.workspaces.updateGeneral({
        workspaceId: "ghost",
        name: "Ghost",
        icon: "G",
        domain: "ghost-co",
        inviteCode: "GHOST-123",
      }),
    expectReason("not_found"),
  );

  const renamed = await backend.workspaces.rename({ workspaceId: "atlas", name: "Atlas Labs" });
  assert.equal(renamed.workspace?.name, "Atlas Labs");
  await assert.rejects(
    () => backend.workspaces.rename({ workspaceId: "atlas", name: "Chat Company" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );

  const restored = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const listed = await restored.workspaces.list();
  assert.equal(listed.workspaces.find((workspace) => workspace.id === "chat")?.name, "Chat Company");
  assert.equal(listed.workspaces.find((workspace) => workspace.id === "atlas")?.name, "Atlas Labs");
  assert.equal(
    listed.workspaces.find((workspace) => workspace.id === "chat")?.inviteCode,
    "NEW-CODE-42",
  );
});

test("create workspace seeds channels, switches active and survives reload", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  const api = createTransportClient(createMockTransport(backend));

  await assert.rejects(
    () => api.workspaces.create({ name: "Atlas" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );
  await assert.rejects(
    () => api.workspaces.create({ name: "X" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );

  const created = await api.workspaces.create({ name: "Product Ops" });
  assert.equal(created.workspace?.id, "product-ops");
  assert.equal(created.workspace?.name, "Product Ops");
  assert.equal(created.workspace?.ownerId, "alex");
  assert.equal(created.activeWorkspaceId, "product-ops");
  assert.equal(created.created, true);
  const general = created.channels.filter((channel) => channel.workspaceId === "product-ops");
  assert.equal(general.length, 1);
  assert.equal(general[0]!.id, "product-ops-general");
  assert.equal(general[0]!.name, "general");

  const reloaded = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const listed = await reloaded.workspaces.list();
  assert.equal(listed.activeWorkspaceId, "product-ops");
  assert.ok(listed.workspaces.some((workspace) => workspace.id === "product-ops"));
});

test("workspace channels and DMs validate, dedupe, add rooms and persist", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  const api = createTransportClient(createMockTransport(backend));

  const channel = await api.workspaces.createChannel({
    workspaceId: "atlas",
    name: "Release Notes",
    kind: "text",
    topic: "Weekly ship log",
  });
  assert.equal(channel.channel?.id, "release-notes");
  assert.equal(channel.channel?.workspaceId, "atlas");
  assert.equal(channel.channel?.name, "release-notes");
  assert.equal(channel.channel?.topic, "Weekly ship log");
  assert.equal(channel.channel?.category, "Channels");
  assert.equal(channel.created, true);
  const room = await api.rooms.getRoom({ roomId: "release-notes" });
  assert.equal(room.name, "release-notes");
  assert.equal(room.kind, "group");
  assert.ok(room.memberIds?.includes("alex"));

  await assert.rejects(
    () => api.workspaces.createChannel({ workspaceId: "atlas", name: "release-notes" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );
  await assert.rejects(
    () => api.workspaces.createChannel({ workspaceId: "atlas", name: "x" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "name")),
  );
  await assert.rejects(
    () =>
      api.workspaces.createChannel({
        workspaceId: "atlas",
        name: "long-topic",
        topic: "t".repeat(161),
      }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "topic")),
  );
  await assert.rejects(
    () => api.workspaces.createChannel({ workspaceId: "ghost", name: "general" }),
    expectReason("not_found"),
  );

  const existingDm = await api.workspaces.openDirectMessage({ workspaceId: "chat", userId: "maya" });
  assert.equal(existingDm.channel?.id, "dm-maya");
  assert.equal(existingDm.created, false);
  const freshDm = await api.workspaces.openDirectMessage({ workspaceId: "chat", userId: "daniel" });
  assert.equal(freshDm.channel?.id, "dm-daniel");
  assert.equal(freshDm.created, true);
  assert.equal(freshDm.channel?.kind, "dm");
  assert.equal(freshDm.channel?.name, "Daniel Okafor");
  const dmRoom = await api.rooms.getRoom({ roomId: "dm-daniel" });
  assert.equal(dmRoom.kind, "direct");
  const repeatDm = await api.workspaces.openDirectMessage({ workspaceId: "chat", userId: "daniel" });
  assert.equal(repeatDm.created, false);
  await assert.rejects(
    () => api.workspaces.openDirectMessage({ workspaceId: "chat", userId: "alex" }),
    expectReason("invalid_argument", (error) => assert.equal(error.field, "userId")),
  );

  const reloaded = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const listed = await reloaded.workspaces.list();
  assert.ok(listed.channels.some((item) => item.id === "release-notes"));
  assert.ok(listed.channels.some((item) => item.id === "dm-daniel" && item.kind === "dm"));
});

test("deleteWorkspace removes channels/rooms and never deletes the last workspace", async () => {
  const { backend } = await makeBackend();
  const created = await backend.workspaces.create({ name: "Temp Co" });
  const channel = await backend.workspaces.createChannel({ workspaceId: "temp-co", name: "scratch" });
  const roomId = channel.channel!.id;
  assert.equal((await backend.rooms.getRoom({ roomId })).id, roomId);

  const deleted = await backend.workspaces.deleteWorkspace({ workspaceId: "temp-co" });
  assert.equal(deleted.workspace?.id, "temp-co");
  assert.equal(deleted.activeWorkspaceId, "chat");
  assert.equal(deleted.workspaces.some((workspace) => workspace.id === "temp-co"), false);
  assert.equal(deleted.channels.some((channel) => channel.workspaceId === "temp-co"), false);
  await assert.rejects(() => backend.rooms.getRoom({ roomId }), expectReason("not_found"));
  await assert.rejects(
    () => backend.workspaces.deleteWorkspace({ workspaceId: "ghost" }),
    expectReason("not_found"),
  );
  assert.ok(created.workspace);

  await backend.workspaces.deleteWorkspace({ workspaceId: "atlas" });
  await backend.workspaces.deleteWorkspace({ workspaceId: "northstar" });
  await backend.workspaces.deleteWorkspace({ workspaceId: "garden" });
  await assert.rejects(
    () => backend.workspaces.deleteWorkspace({ workspaceId: "chat" }),
    expectReason("invalid_argument"),
  );
  const remaining = await backend.workspaces.list();
  assert.deepEqual(remaining.workspaces.map((workspace) => workspace.id), ["chat"]);
});

test("legacy stored state without workspaces migrates to seeded directory", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  await backend.workspaces.select({ workspaceId: "garden" });
  const parsed = JSON.parse(storage.getItem("chat.mock.api.v1")!) as Record<string, unknown>;
  delete parsed.workspaces;
  delete parsed.activeWorkspaceId;
  delete parsed.channels;
  storage.setItem("chat.mock.api.v1", JSON.stringify(parsed));

  const migrated = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const listed = await migrated.workspaces.list();
  assert.equal(listed.activeWorkspaceId, "chat");
  assert.equal(listed.workspaces.length, 4);
  assert.ok(listed.channels.length > 10);
  assert.ok(listed.channels.some((channel) => channel.workspaceId === "chat" && channel.id === "design"));

  // Corrupt workspace entries are normalized rather than crashing.
  const corrupt = JSON.parse(storage.getItem("chat.mock.api.v1")!) as Record<string, unknown>;
  corrupt.workspaces = [{ id: "solo", name: "Solo" }, "junk"];
  corrupt.channels = [{ id: "solo-general", workspaceId: "solo", name: "general", kind: "text" }];
  corrupt.activeWorkspaceId = "missing";
  storage.setItem("chat.mock.api.v1", JSON.stringify(corrupt));
  const recovered = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const recoveredList = await recovered.workspaces.list();
  assert.deepEqual(recoveredList.workspaces.map((workspace) => workspace.id), ["solo"]);
  assert.equal(recoveredList.activeWorkspaceId, "solo");
  assert.equal(recoveredList.channels.length, 1);
});

test("workspace access state persists per workspace through the backend", async () => {
  const storage = memoryStorage();
  const { backend } = await makeBackend(storage);
  const listed = await backend.workspaces.list();
  assert.ok(listed.access);
  assert.equal(listed.access!.chat.members.find((member) => member.id === "priya")?.role, "member");

  const state = listed.access!.chat;
  state.members = state.members.map((member) =>
    member.id === "priya" ? { ...member, role: "admin" as const } : member,
  );
  const saved = await backend.workspaces.updateAccess({ workspaceId: "chat", state });
  assert.equal(saved.workspaceId, "chat");
  assert.equal(saved.state.members.find((member) => member.id === "priya")?.role, "admin");
  const fetched = await backend.workspaces.getAccess({ workspaceId: "chat" });
  assert.equal(fetched.state.members.find((member) => member.id === "priya")?.role, "admin");
  // Atlas stays isolated from chat edits.
  const atlas = await backend.workspaces.getAccess({ workspaceId: "atlas" });
  assert.equal(atlas.state.members.find((member) => member.id === "priya")?.role, "member");
  await assert.rejects(
    () => backend.workspaces.getAccess({ workspaceId: "ghost" }),
    expectReason("not_found"),
  );
  await assert.rejects(
    () => backend.workspaces.updateAccess({ workspaceId: "ghost", state }),
    expectReason("not_found"),
  );

  const reloaded = createMockBackend({ latencyMs: 0, storage, now: NOW });
  const persisted = await reloaded.workspaces.getAccess({ workspaceId: "chat" });
  assert.equal(persisted.state.members.find((member) => member.id === "priya")?.role, "admin");
  const reloadedList = await reloaded.workspaces.list();
  assert.equal(
    reloadedList.access?.chat.members.find((member) => member.id === "priya")?.role,
    "admin",
  );

  // Renaming through updateGeneral keeps access state attached and updates general.
  await reloaded.workspaces.updateGeneral({
    workspaceId: "chat",
    name: "Chat Co",
    icon: "CC",
    domain: "chat-co",
    inviteCode: "CHATCO-1",
  });
  const afterRename = await reloaded.workspaces.getAccess({ workspaceId: "chat" });
  assert.equal(afterRename.state.general.name, "Chat Co");
  assert.equal(afterRename.state.members.find((member) => member.id === "priya")?.role, "admin");

  // Reset restores default access as well.
  await reloaded.workspaces.reset();
  const afterReset = await reloaded.workspaces.getAccess({ workspaceId: "chat" });
  assert.equal(afterReset.state.members.find((member) => member.id === "priya")?.role, "member");
  assert.equal(afterReset.state.general.name, "Chat Studio");
});

test("reset restores the seeded workspace directory", async () => {
  const { backend } = await makeBackend();
  await backend.workspaces.create({ name: "Temporary" });
  await backend.workspaces.updateGeneral({
    workspaceId: "chat",
    name: "Changed Co",
    icon: "CH",
    domain: "changed-co",
    inviteCode: "CHANGED-1",
  });
  backend.reset();
  await login(backend);
  const listed = await backend.workspaces.list();
  assert.equal(listed.workspaces.length, 4);
  assert.equal(listed.activeWorkspaceId, "chat");
  assert.equal(listed.workspaces.find((workspace) => workspace.id === "chat")?.name, "Chat Studio");
});
