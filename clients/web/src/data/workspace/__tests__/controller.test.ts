/* Workspace controller tests: local mirror, mock-backend persistence, migration. */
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

const {
  createInitialWorkspaceSnapshot,
  createWorkspaceController,
} = await import("../controller.ts");
const {
  LEGACY_WORKSPACE_ACCESS_STORAGE_KEY,
  WORKSPACE_ACCESS_STORAGE_KEY,
  WORKSPACE_DIRECTORY_STORAGE_KEY,
} = await import("../storage.ts");
const { createDefaultWorkspaceState } = await import("../../../core/permissions/seed.ts");
const { setMemberRole, transferOwnership, updateWorkspaceGeneral } = await import(
  "../../../core/permissions/mutations.ts"
);
const {
  createMockBackend,
  DEMO_EMAIL,
  DEMO_PASSWORD,
} = await import("../../api/mock-backend.ts");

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

async function login(backend: {
  auth: {
    loginEmail(req: { email: string; password: string; deviceId: string }): Promise<unknown>;
  };
}) {
  await backend.auth.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "workspace-controller-test",
  });
}

const NOW_ISO = "2026-12-19T12:00:00.000Z";
const now = () => NOW_ISO;

test("initial snapshot is SSR-safe and deterministic", () => {
  const snapshot = createInitialWorkspaceSnapshot();
  assert.equal(snapshot.ready, false);
  assert.equal(snapshot.activeWorkspaceId, "chat");
  assert.equal(snapshot.activeWorkspace.name, "Chat Studio");
  assert.equal(snapshot.general.name, "Chat Studio");
  assert.equal(snapshot.workspaces.length, 4);
  assert.ok(snapshot.channels.every((channel) => channel.workspaceId === "chat"));
  assert.equal(snapshot.access.general.name, "Chat Studio");
  assert.equal(snapshot.syncing, false);
  assert.equal(snapshot.syncError, null);
  assert.ok(snapshot.channelGroups.length > 0);
});

test("local-only controller switches, creates, renames, adds channels/DMs and persists", async () => {
  const storage = memoryStorage();
  const controller = createWorkspaceController({ storage, now });
  assert.equal(controller.getSnapshot().ready, false);
  await controller.hydrate();
  assert.equal(controller.getSnapshot().ready, true);
  assert.equal(controller.getSnapshot().syncing, false);

  const switched = controller.selectWorkspace("atlas");
  assert.equal(switched.ok, true);
  assert.equal(switched.changed, true);
  assert.equal(switched.snapshot.activeWorkspaceId, "atlas");
  assert.equal(switched.snapshot.activeWorkspace.name, "Atlas");
  assert.ok(switched.snapshot.channels.length > 0);
  assert.ok(switched.snapshot.channels.every((channel) => channel.workspaceId === "atlas"));
  assert.equal(switched.snapshot.access.general.name, "Atlas");
  assert.equal(JSON.parse(storage.getItem(WORKSPACE_DIRECTORY_STORAGE_KEY)!).activeWorkspaceId, "atlas");
  assert.equal(
    JSON.parse(storage.getItem(LEGACY_WORKSPACE_ACCESS_STORAGE_KEY)!).general.name,
    "Atlas",
  );

  const noop = controller.selectWorkspace("atlas");
  assert.equal(noop.ok, true);
  assert.equal(noop.changed, false);
  const missing = controller.selectWorkspace("ghost");
  assert.equal(missing.ok, false);
  assert.equal(controller.getSnapshot().activeWorkspaceId, "atlas");

  const guestEdit = controller.updateGeneral(
    { name: "Atlas Prime", icon: "AP", domain: "atlas-prime", inviteCode: "ATLAS-PRIME" },
    "guest",
  );
  assert.equal(guestEdit.ok, false);
  const invalid = controller.updateGeneral(
    { name: "A", icon: "A", domain: "no", inviteCode: "x" },
    "owner",
  );
  assert.equal(invalid.ok, false);
  assert.equal(invalid.field, "name");
  const updated = controller.updateGeneral(
    { name: "Atlas Prime", icon: "AP", domain: "atlas-prime", inviteCode: "ATLAS-PRIME" },
    "owner",
  );
  assert.equal(updated.ok, true);
  assert.equal(updated.changed, true);
  assert.equal(updated.workspace?.name, "Atlas Prime");
  assert.equal(updated.snapshot.general.icon, "AP");
  assert.equal(updated.snapshot.access.general.name, "Atlas Prime");
  assert.equal(updated.snapshot.access.general.icon, "AP");
  assert.equal(
    JSON.parse(storage.getItem(LEGACY_WORKSPACE_ACCESS_STORAGE_KEY)!).general.name,
    "Atlas Prime",
  );

  const duplicate = controller.updateGeneral(
    { name: "Chat Studio", icon: "AP", domain: "atlas-prime", inviteCode: "ATLAS-PRIME" },
    "owner",
  );
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.field, "name");

  const created = controller.createWorkspace({ name: "Field Ops", initials: "FO" });
  assert.equal(created.ok, true);
  assert.equal(created.workspace?.id, "field-ops");
  assert.equal(created.workspace?.initials, "FO");
  assert.equal(created.snapshot.activeWorkspaceId, "field-ops");
  assert.equal(created.snapshot.general.name, "Field Ops");
  assert.equal(created.snapshot.access.general.icon, "FO");
  assert.equal(created.snapshot.channels.length, 1);
  assert.equal(created.snapshot.channels[0]!.name, "general");
  assert.equal(created.snapshot.channels[0]!.workspaceId, "field-ops");
  assert.equal(controller.createWorkspace("Field Ops").ok, false);
  assert.equal(controller.createWorkspace("X").ok, false);

  const renamed = controller.renameWorkspace("field-ops", "Field Operations");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.snapshot.activeWorkspace.name, "Field Operations");
  assert.equal(renamed.snapshot.access.general.name, "Field Operations");
  assert.equal(controller.renameWorkspace("field-ops", "Atlas Prime").ok, false);
  assert.equal(controller.renameWorkspace("ghost", "Ghost").ok, false);

  const channel = controller.createChannel({
    name: "Planning",
    topic: "Roadmap and milestones",
    kind: "text",
  });
  assert.equal(channel.ok, true);
  assert.equal(channel.channel?.id, "planning");
  assert.equal(channel.channel?.workspaceId, "field-ops");
  assert.equal(channel.channel?.topic, "Roadmap and milestones");
  assert.ok(channel.snapshot.channels.some((item) => item.id === "planning"));
  assert.ok(
    channel.snapshot.channelGroups.some((group) =>
      group.channels.some((item) => item.id === "planning"),
    ),
  );
  const duplicateChannel = controller.createChannel({ name: "planning" });
  assert.equal(duplicateChannel.ok, false);
  assert.equal(duplicateChannel.field, "name");

  const dm = controller.openDirectMessage({ userId: "maya" });
  assert.equal(dm.ok, true);
  assert.equal(dm.changed, true);
  assert.equal(dm.channel?.id, "field-ops-dm-maya");
  assert.equal(dm.channel?.kind, "dm");
  assert.deepEqual(dm.channel?.memberIds, ["alex", "maya"]);
  assert.equal(dm.snapshot.channels.some((item) => item.id === "field-ops-dm-maya"), true);
  const dmAgain = controller.openDirectMessage({ userId: "maya" });
  assert.equal(dmAgain.changed, false);
  assert.equal(controller.openDirectMessage({ userId: "alex" }).ok, false);

  // Reload from storage with a fresh controller.
  const reloaded = createWorkspaceController({ storage, now });
  const snapshot = reloaded.getSnapshot();
  assert.equal(snapshot.activeWorkspaceId, "field-ops");
  assert.equal(snapshot.activeWorkspace.name, "Field Operations");
  assert.equal(snapshot.general.icon, "FO");
  assert.equal(snapshot.access.general.name, "Field Operations");
  assert.ok(snapshot.channels.some((item) => item.id === "planning"));
  assert.ok(snapshot.channels.some((item) => item.id === "field-ops-dm-maya"));
  assert.equal(reloaded.selectWorkspace("atlas").snapshot.activeWorkspace.name, "Atlas Prime");

  // Member/role state mutations are isolated per workspace.
  const atlasState = reloaded.getSnapshot().access;
  const roleChanged = setMemberRole(atlasState, "owner", "priya", "admin");
  assert.equal(roleChanged.ok, true);
  const saved = reloaded.saveAccess(roleChanged.state);
  assert.equal(saved.members.find((member) => member.id === "priya")?.role, "admin");
  assert.equal(
    JSON.parse(storage.getItem(LEGACY_WORKSPACE_ACCESS_STORAGE_KEY)!).members.find(
      (member: { id: string }) => member.id === "priya",
    ).role,
    "admin",
  );
  const persistedMap = JSON.parse(storage.getItem(WORKSPACE_ACCESS_STORAGE_KEY)!);
  assert.equal(
    persistedMap.atlas.members.find((member: { id: string }) => member.id === "priya").role,
    "admin",
  );
  const reloadedAgain = createWorkspaceController({ storage, now });
  const atlasAgain = reloadedAgain.selectWorkspace("atlas").snapshot;
  assert.equal(atlasAgain.access.members.find((member) => member.id === "priya")?.role, "admin");
  const chat = reloadedAgain.selectWorkspace("chat").snapshot;
  assert.equal(chat.access.members.find((member) => member.id === "priya")?.role, "member");

  // Delete drops workspace + channels and falls back to the first remaining.
  const deleted = reloadedAgain.deleteWorkspace("atlas");
  assert.equal(deleted.ok, true);
  assert.equal(deleted.snapshot.workspaces.some((item) => item.id === "atlas"), false);
  assert.equal(deleted.snapshot.channels.some((item) => item.workspaceId === "atlas"), false);
  assert.equal(deleted.snapshot.activeWorkspaceId, "chat");

  reloadedAgain.reset();
  const reset = reloadedAgain.getSnapshot();
  assert.equal(reset.workspaces.length, 4);
  assert.equal(reset.activeWorkspaceId, "chat");
  assert.equal(reset.activeWorkspace.name, "Chat Studio");
  assert.equal(reset.access.general.name, "Chat Studio");
});

test("mock backend sync persists workspace changes and reconciles responses", async () => {
  const backendStorage = memoryStorage();
  const uiStorage = memoryStorage();
  const backend = createMockBackend({ latencyMs: 0, storage: backendStorage, now: () => 1_760_000_000_000 });
  await login(backend);
  const controller = createWorkspaceController({
    storage: uiStorage,
    api: backend.workspaces,
    now,
  });
  let notifications = 0;
  const unsubscribe = controller.subscribe(() => {
    notifications += 1;
  });
  await controller.hydrate();
  assert.equal(controller.getSnapshot().ready, true);
  assert.equal(controller.getSnapshot().syncError, null);
  assert.ok(notifications >= 1);
  unsubscribe();

  controller.selectWorkspace("atlas");
  await controller.whenIdle();
  assert.equal((await backend.workspaces.list()).activeWorkspaceId, "atlas");

  const created = controller.createWorkspace("Client Co");
  await controller.whenIdle();
  assert.equal(created.ok, true);
  const serverCreated = await backend.workspaces.list();
  assert.equal(serverCreated.activeWorkspaceId, "client-co");
  assert.ok(serverCreated.workspaces.some((workspace) => workspace.id === "client-co"));
  assert.ok(serverCreated.channels.some((channel) => channel.id === "client-co-general"));

  const updated = controller.updateGeneral(
    {
      name: "Client Company",
      icon: "CC",
      domain: "client-co",
      inviteCode: "CLIENT-1",
    },
    "owner",
  );
  assert.equal(updated.ok, true);
  await controller.whenIdle();
  const serverUpdated = await backend.workspaces.list();
  const serverClient = serverUpdated.workspaces.find((workspace) => workspace.id === "client-co");
  assert.equal(serverClient?.name, "Client Company");
  assert.equal(serverClient?.initials, "CC");
  assert.equal(serverClient?.inviteCode, "CLIENT-1");
  assert.equal(controller.getSnapshot().access.general.name, "Client Company");

  const channel = controller.createChannel({ name: "Proposals", topic: "Active proposals", kind: "text" });
  assert.equal(channel.ok, true);
  await controller.whenIdle();
  const serverChannels = (await backend.workspaces.list()).channels;
  const serverChannel = serverChannels.find((item) => item.id === "proposals");
  assert.equal(serverChannel?.workspaceId, "client-co");
  assert.equal(serverChannel?.category, "Channels");
  const room = await backend.rooms.getRoom({ roomId: "proposals" });
  assert.equal(room.name, "proposals");
  assert.ok(room.memberIds?.includes("alex"));

  const dm = controller.openDirectMessage({ userId: "daniel" });
  assert.equal(dm.ok, true);
  await controller.whenIdle();
  const serverDm = (await backend.workspaces.list()).channels.find((item) => item.id === "dm-daniel");
  assert.equal(serverDm?.workspaceId, "client-co");
  assert.equal(serverDm?.kind, "dm");
  const dmRoom = await backend.rooms.getRoom({ roomId: "dm-daniel" });
  assert.equal(dmRoom.kind, "direct");

  // Fresh controller hydrates from the persisted backend instead of local seed.
  const freshUi = memoryStorage();
  const second = createWorkspaceController({
    storage: freshUi,
    api: backend.workspaces,
    now,
  });
  await second.hydrate();
  const secondSnapshot = second.getSnapshot();
  assert.equal(secondSnapshot.activeWorkspaceId, "client-co");
  assert.equal(secondSnapshot.activeWorkspace.name, "Client Company");
  assert.equal(secondSnapshot.general.inviteCode, "CLIENT-1");
  assert.ok(secondSnapshot.channels.some((item) => item.id === "proposals"));
  assert.ok(secondSnapshot.channels.some((item) => item.id === "dm-daniel"));

  // Member/role mutations persist to the mock backend and hydrate after mirror wipe.
  const atlasAccess = second.selectWorkspace("atlas").snapshot.access;
  const promoted = setMemberRole(atlasAccess, "owner", "priya", "admin");
  assert.equal(promoted.ok, true);
  second.saveAccess(promoted.state);
  await second.whenIdle();
  const backendAtlas = await backend.workspaces.getAccess({ workspaceId: "atlas" });
  assert.equal(backendAtlas.state.members.find((member) => member.id === "priya")?.role, "admin");
  const wipedUi = memoryStorage();
  const third = createWorkspaceController({ storage: wipedUi, api: backend.workspaces, now });
  await third.hydrate();
  assert.equal(
    third.getSnapshot().access.members.find((member) => member.id === "priya")?.role,
    "admin",
  );
  const chatAgain = third.selectWorkspace("chat").snapshot.access;
  assert.equal(chatAgain.members.find((member) => member.id === "priya")?.role, "member");

  second.selectWorkspace("client-co");
  const deleted = second.deleteWorkspace("client-co");
  assert.equal(deleted.ok, true);
  await second.whenIdle();
  const afterDelete = await backend.workspaces.list();
  assert.equal(afterDelete.workspaces.some((workspace) => workspace.id === "client-co"), false);
  assert.equal(afterDelete.channels.some((channel) => channel.workspaceId === "client-co"), false);
  await assert.rejects(() => backend.rooms.getRoom({ roomId: "proposals" }));

  second.reset();
  await second.whenIdle();
  const serverReset = await backend.workspaces.list();
  assert.equal(serverReset.workspaces.length, 4);
  assert.equal(serverReset.activeWorkspaceId, "chat");
  assert.equal(serverReset.workspaces.find((workspace) => workspace.id === "chat")?.name, "Chat Studio");
  assert.equal(second.getSnapshot().activeWorkspace.name, "Chat Studio");
});

test("legacy single-workspace storage migrates identity and member edits", () => {
  const storage = memoryStorage();
  const legacy = createDefaultWorkspaceState();
  const renamed = updateWorkspaceGeneral(legacy, "owner", {
    name: "Legacy Co",
    icon: "LC",
    domain: "legacy-co",
    inviteCode: "LEGACY-1",
  });
  assert.equal(renamed.ok, true);
  const promoted = setMemberRole(renamed.state, "owner", "priya", "admin");
  assert.equal(promoted.ok, true);
  storage.setItem(LEGACY_WORKSPACE_ACCESS_STORAGE_KEY, JSON.stringify(promoted.state));

  const controller = createWorkspaceController({ storage, now });
  const snapshot = controller.getSnapshot();
  assert.equal(snapshot.activeWorkspaceId, "chat");
  assert.equal(snapshot.activeWorkspace.name, "Legacy Co");
  assert.equal(snapshot.general.icon, "LC");
  assert.equal(snapshot.general.domain, "legacy-co");
  assert.equal(snapshot.general.inviteCode, "LEGACY-1");
  assert.equal(snapshot.access.members.find((member) => member.id === "priya")?.role, "admin");
  assert.equal(snapshot.workspaces.length, 4);
  const storedDirectory = JSON.parse(storage.getItem(WORKSPACE_DIRECTORY_STORAGE_KEY)!);
  assert.equal(storedDirectory.workspaces.find((workspace: { id: string }) => workspace.id === "chat").name, "Legacy Co");

  // Transfer ownership persists for the workspace access map too.
  const transfer = transferOwnership(controller.getSnapshot().access, "owner", "maya");
  assert.equal(transfer.ok, true);
  controller.saveAccess(transfer.state);
  const reloaded = createWorkspaceController({ storage, now });
  const owner = reloaded.getSnapshot().access.members.find((member) => member.role === "owner");
  assert.equal(owner?.id, "maya");
});

test("backend unavailability keeps local mirror usable and reports syncError", async () => {
  const backendStorage = memoryStorage();
  const uiStorage = memoryStorage();
  const backend = createMockBackend({ latencyMs: 0, storage: backendStorage, now: () => 1_760_000_000_000 });
  // Deliberately not logged in: workspaces.list rejects with unauthenticated.
  const controller = createWorkspaceController({
    storage: uiStorage,
    api: backend.workspaces,
    now,
  });
  await controller.hydrate();
  assert.equal(controller.getSnapshot().ready, true);
  assert.ok(controller.getSnapshot().syncError);
  assert.equal(controller.getSnapshot().activeWorkspaceId, "chat");

  const switched = controller.selectWorkspace("garden");
  assert.equal(switched.ok, true);
  await controller.whenIdle();
  assert.equal(controller.getSnapshot().activeWorkspaceId, "garden");
  assert.ok(controller.getSnapshot().syncError);
  assert.equal(JSON.parse(uiStorage.getItem(WORKSPACE_DIRECTORY_STORAGE_KEY)!).activeWorkspaceId, "garden");

  // Local mirror remains after a fresh offline controller instance.
  const offline = createWorkspaceController({ storage: uiStorage, now });
  assert.equal(offline.getSnapshot().activeWorkspaceId, "garden");
  assert.equal(offline.getSnapshot().syncError, null);
});
