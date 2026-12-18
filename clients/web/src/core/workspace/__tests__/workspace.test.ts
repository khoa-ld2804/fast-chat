/* Pure workspace/company domain tests (Node native TS runner). */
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
  activeWorkspace,
  createChannel,
  createDefaultWorkspaceDirectory,
  createWorkspace,
  createWorkspaceAccessState,
  deleteWorkspace,
  findChannel,
  findWorkspace,
  groupWorkspaceChannels,
  normalizeWorkspaceDirectory,
  openDirectMessage,
  parseWorkspaceDirectory,
  renameWorkspace,
  sanitizeWorkspaceRecord,
  selectWorkspace,
  updateWorkspaceGeneral,
  validateChannelName,
  validateWorkspaceGeneralDraft,
  validateWorkspaceName,
  workspaceChannels,
  workspaceGeneral,
} = await import("../index.ts");
import type { WorkspaceDirectory } from "../index.ts";

function directory(): WorkspaceDirectory {
  return createDefaultWorkspaceDirectory();
}

test("seed directory: four workspaces, chat active, channels scoped per workspace", () => {
  const dir = directory();
  assert.equal(dir.schema, 1);
  assert.equal(dir.activeWorkspaceId, "chat");
  assert.deepEqual(
    dir.workspaces.map((workspace) => workspace.id),
    ["chat", "atlas", "northstar", "garden"],
  );
  const chat = activeWorkspace(dir);
  assert.equal(chat.name, "Chat Studio");
  assert.equal(chat.initials, "C");
  assert.equal(chat.domain, "chat-studio");
  assert.equal(chat.inviteCode, "7F3A-K9Q2");
  assert.deepEqual(workspaceGeneral(chat), {
    name: "Chat Studio",
    icon: "C",
    domain: "chat-studio",
    inviteCode: "7F3A-K9Q2",
  });

  const chatChannels = workspaceChannels(dir, "chat");
  assert.ok(chatChannels.some((channel) => channel.id === "design" && channel.kind === "text"));
  assert.ok(chatChannels.some((channel) => channel.id === "design-review" && channel.kind === "forum"));
  assert.ok(chatChannels.some((channel) => channel.id === "design-notes" && channel.kind === "document"));
  assert.ok(chatChannels.some((channel) => channel.id === "dm-maya" && channel.kind === "dm"));
  const design = chatChannels.find((channel) => channel.id === "design")!;
  assert.equal(design.workspaceId, "chat");
  assert.equal(design.topic, "Design system, critique, and interface craft");

  for (const workspace of dir.workspaces) {
    const channels = workspaceChannels(dir, workspace.id);
    assert.ok(channels.length > 0, `${workspace.id} has channels`);
    assert.ok(channels.every((channel) => channel.workspaceId === workspace.id));
  }
  const channelIds = dir.channels.map((channel) => channel.id);
  assert.equal(new Set(channelIds).size, channelIds.length, "channel ids are globally unique");
  assert.ok(workspaceChannels(dir, "atlas").some((channel) => channel.name === "general"));
  assert.ok(workspaceChannels(dir, "atlas").some((channel) => channel.kind === "voice"));
});

test("selectWorkspace switches active id immutably and rejects unknown ids", () => {
  const dir = directory();
  const before = JSON.stringify(dir);
  const switched = selectWorkspace(dir, "atlas");
  assert.equal(switched.ok, true);
  assert.equal(switched.changed, true);
  assert.equal(switched.directory.activeWorkspaceId, "atlas");
  assert.equal(switched.workspace?.name, "Atlas");
  assert.equal(JSON.stringify(dir), before, "original directory untouched");

  const same = selectWorkspace(switched.directory, "atlas");
  assert.equal(same.ok, true);
  assert.equal(same.changed, false);
  assert.equal(same.directory, switched.directory);

  const missing = selectWorkspace(dir, "nope");
  assert.equal(missing.ok, false);
  assert.ok(missing.error);
  assert.equal(missing.directory, dir);
});

test("createWorkspace validates names, derives unique identity, seeds #general and switches active", () => {
  const dir = directory();
  assert.equal(createWorkspace(dir, { name: " " }).ok, false);
  assert.equal(createWorkspace(dir, { name: "X" }).field, "name");
  assert.equal(createWorkspace(dir, { name: "Atlas" }).ok, false);
  assert.equal(createWorkspace(dir, { name: "atlas" }).error, "You already belong to a workspace with that name.");
  assert.equal(createWorkspace(dir, { name: "A".repeat(41) }).ok, false);

  const created = createWorkspace(dir, { name: "  Product   Ops  " });
  assert.equal(created.ok, true);
  assert.equal(created.changed, true);
  const workspace = created.workspace!;
  assert.equal(workspace.id, "product-ops");
  assert.equal(workspace.name, "Product Ops");
  assert.equal(workspace.initials, "PO");
  assert.equal(workspace.ownerId, "alex");
  assert.equal(workspace.domain, "product-ops");
  assert.match(workspace.inviteCode, /^[A-Z0-9-]{6,24}$/);
  assert.notEqual(workspace.inviteCode, "7F3A-K9Q2");
  assert.equal(created.directory.activeWorkspaceId, "product-ops");
  assert.ok(findWorkspace(created.directory, "product-ops"));
  const channels = workspaceChannels(created.directory, "product-ops");
  assert.equal(channels.length, 1);
  assert.equal(channels[0]!.name, "general");
  assert.equal(channels[0]!.id, "product-ops-general");
  assert.equal(channels[0]!.kind, "text");
  const atlasIds = new Set(workspaceChannels(dir, "atlas").map((channel) => channel.id));
  assert.equal(atlasIds.has(channels[0]!.id), false);

  // Slug collisions get a numeric suffix; explicit ids are honored/guarded.
  const again = createWorkspace(created.directory, { name: "Product-Ops" });
  assert.equal(again.ok, true);
  assert.equal(again.workspace!.id, "product-ops-2");
  const explicit = createWorkspace(dir, { name: "Field Notes", id: "field-notes" });
  assert.equal(explicit.ok, true);
  assert.equal(explicit.workspace!.id, "field-notes");
  const duplicateId = createWorkspace(dir, { name: "Another", id: "atlas" });
  assert.equal(duplicateId.ok, false);
  assert.equal(duplicateId.field, "id");

  // Domain + invite code uniqueness, custom initials.
  const custom = createWorkspace(dir, {
    name: "Design Union",
    initials: "DU",
    domain: "atlas",
  });
  assert.equal(custom.ok, false);
  assert.equal(custom.field, "domain");
  const customOk = createWorkspace(dir, {
    name: "Acme Labs",
    initials: "AL",
    tone: "success",
    createdAt: "2026-12-19T10:00:00.000Z",
  });
  assert.equal(customOk.ok, true);
  assert.equal(customOk.workspace!.initials, "AL");
  assert.equal(customOk.workspace!.tone, "success");
  assert.equal(customOk.workspace!.createdAt, "2026-12-19T10:00:00.000Z");
  assert.equal(customOk.directory.workspaces.length, dir.workspaces.length + 1);
  assert.equal(workspaceChannels(dir, "product-ops").length, 0, "source unchanged");
});

test("renameWorkspace updates identity and enforces validation/duplicates", () => {
  const dir = directory();
  const renamed = renameWorkspace(dir, "atlas", "Atlas Labs");
  assert.equal(renamed.ok, true);
  assert.equal(renamed.changed, true);
  assert.equal(findWorkspace(renamed.directory, "atlas")!.name, "Atlas Labs");
  assert.equal(findWorkspace(dir, "atlas")!.name, "Atlas");

  const same = renameWorkspace(renamed.directory, "atlas", " Atlas  Labs ");
  assert.equal(same.ok, true);
  assert.equal(same.changed, false);
  const dup = renameWorkspace(renamed.directory, "atlas", "Chat Studio");
  assert.equal(dup.ok, false);
  assert.equal(dup.field, "name");
  const missing = renameWorkspace(dir, "missing", "New Name");
  assert.equal(missing.ok, false);
  assert.equal(validateWorkspaceName("X"), "Use at least 2 characters.");
});

test("updateWorkspaceGeneral validates all fields, enforces unique names/domains and updates identity", () => {
  const dir = directory();
  const invalid = updateWorkspaceGeneral(dir, "chat", {
    name: "C",
    icon: "",
    domain: "no",
    inviteCode: "x",
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.field, "name");

  const badIcon = updateWorkspaceGeneral(dir, "chat", {
    name: "Chat Studio",
    icon: "ABC",
    domain: "chat-studio",
    inviteCode: "7F3A-K9Q2",
  });
  assert.equal(badIcon.ok, false);
  assert.equal(badIcon.field, "initials");

  const dupName = updateWorkspaceGeneral(dir, "chat", {
    name: "Atlas",
    icon: "C",
    domain: "chat-studio",
    inviteCode: "7F3A-K9Q2",
  });
  assert.equal(dupName.ok, false);
  assert.equal(dupName.field, "name");

  const dupDomain = updateWorkspaceGeneral(dir, "chat", {
    name: "Chat Studio",
    icon: "C",
    domain: "atlas",
    inviteCode: "7F3A-K9Q2",
  });
  assert.equal(dupDomain.ok, false);
  assert.equal(dupDomain.field, "domain");

  const saved = updateWorkspaceGeneral(dir, "chat", {
    name: "  Chat   Company ",
    icon: "CC",
    domain: "CHAT-CO",
    inviteCode: "new-code-42",
  });
  assert.equal(saved.ok, true);
  assert.equal(saved.changed, true);
  const workspace = findWorkspace(saved.directory, "chat")!;
  assert.equal(workspace.name, "Chat Company");
  assert.equal(workspace.initials, "CC");
  assert.equal(workspace.domain, "chat-co");
  assert.equal(workspace.inviteCode, "NEW-CODE-42");
  assert.equal(workspace.name, saved.workspace!.name);
  assert.equal(findWorkspace(dir, "chat")!.name, "Chat Studio");

  const noop = updateWorkspaceGeneral(saved.directory, "chat", workspaceGeneral(workspace));
  assert.equal(noop.ok, true);
  assert.equal(noop.changed, false);
  assert.equal(noop.directory, saved.directory);

  const duplicateCode = updateWorkspaceGeneral(saved.directory, "chat", {
    name: "Chat Company",
    icon: "CC",
    domain: "chat-co",
    inviteCode: "ATLAS-4K9P",
  });
  assert.equal(duplicateCode.ok, false);
  assert.equal(duplicateCode.field, "inviteCode");

  const errors = validateWorkspaceGeneralDraft(
    { name: "Atlas", icon: "A", domain: "new-domain", inviteCode: "CODE-123" },
    dir.workspaces,
    "chat",
  );
  assert.equal(errors.name, "You already belong to a workspace with that name.");
});

test("createChannel validates, scopes ids and keeps channels per workspace", () => {
  const dir = directory();
  assert.equal(validateChannelName("x"), "Use at least 2 letters, numbers, hyphens or underscores.");
  assert.ok(validateChannelName("design", ["design"]));

  const invalid = createChannel(dir, "chat", { name: "x" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.field, "name");
  const duplicate = createChannel(dir, "chat", { name: "Design" });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.error!, /already exists/);
  const longTopic = createChannel(dir, "chat", { name: "release-notes", topic: "t".repeat(161) });
  assert.equal(longTopic.ok, false);
  assert.equal(longTopic.field, "topic");

  const created = createChannel(dir, "chat", {
    name: "Release Notes",
    topic: "  What shipped this week  ",
    kind: "text",
    createdAt: "2026-12-19T12:00:00.000Z",
  });
  assert.equal(created.ok, true);
  assert.equal(created.channel!.id, "release-notes");
  assert.equal(created.channel!.workspaceId, "chat");
  assert.equal(created.channel!.name, "release-notes");
  assert.equal(created.channel!.topic, "What shipped this week");
  assert.equal(created.channel!.category, "Channels");
  assert.equal(created.channel!.createdBy, "alex");
  assert.equal(created.channel!.createdAt, "2026-12-19T12:00:00.000Z");
  assert.ok(created.channel!.memberIds.includes("alex"));
  assert.ok(findChannel(created.directory, "release-notes"));
  assert.equal(findChannel(dir, "release-notes"), undefined);

  // Existing global id -> workspace-scoped fallback.
  const atlasChannel = createChannel(dir, "atlas", {
    name: "design",
    kind: "text",
  });
  assert.equal(atlasChannel.ok, true);
  assert.equal(atlasChannel.channel!.id, "atlas-design");
  assert.equal(atlasChannel.channel!.workspaceId, "atlas");
  assert.equal(workspaceChannels(atlasChannel.directory, "atlas").length, workspaceChannels(dir, "atlas").length + 1);
  assert.equal(workspaceChannels(atlasChannel.directory, "chat").length, workspaceChannels(dir, "chat").length);

  const forum = createChannel(dir, "northstar", { name: "reading-group", kind: "forum", topic: "Papers" });
  assert.equal(forum.channel!.category, "Forum");
  const doc = createChannel(dir, "northstar", { name: "meeting-notes", kind: "document" });
  assert.equal(doc.channel!.category, "Documents");
  const voice = createChannel(dir, "northstar", { name: "coffee", kind: "voice" });
  assert.equal(voice.channel!.category, "Voice");

  const explicit = createChannel(dir, "chat", { name: "Partners", id: "partners-room" });
  assert.equal(explicit.channel!.id, "partners-room");
  const explicitDup = createChannel(explicit.directory, "chat", {
    name: "Partners Two",
    id: "partners-room",
  });
  assert.equal(explicitDup.ok, false);
  assert.equal(createChannel(dir, "missing", { name: "general" }).ok, false);
});

test("openDirectMessage reuses existing conversations and creates new DMs once", () => {
  const dir = directory();
  const existing = openDirectMessage(dir, "chat", { userId: "maya" });
  assert.equal(existing.ok, true);
  assert.equal(existing.changed, false);
  assert.equal(existing.channel!.id, "dm-maya");

  const created = openDirectMessage(dir, "chat", { userId: "daniel", createdAt: "2026-12-19T12:00:00.000Z" });
  assert.equal(created.ok, true);
  assert.equal(created.changed, true);
  assert.equal(created.channel!.id, "dm-daniel");
  assert.equal(created.channel!.kind, "dm");
  assert.equal(created.channel!.name, "Daniel Okafor");
  assert.equal(created.channel!.category, "Direct Messages");
  assert.deepEqual(created.channel!.memberIds, ["alex", "daniel"]);
  assert.equal(created.channel!.workspaceId, "chat");

  const reopened = openDirectMessage(created.directory, "chat", { userId: "daniel" });
  assert.equal(reopened.changed, false);
  assert.equal(reopened.channel!.id, "dm-daniel");

  assert.equal(openDirectMessage(dir, "chat", { userId: "alex" }).ok, false);
  assert.equal(openDirectMessage(dir, "chat", { userId: "ghost" }).ok, false);
  const atlasDm = openDirectMessage(dir, "atlas", { userId: "daniel" });
  assert.equal(atlasDm.channel!.id, "dm-daniel");
  assert.equal(atlasDm.channel!.workspaceId, "atlas");
  assert.equal(workspaceChannels(atlasDm.directory, "atlas").at(-1)!.id, "dm-daniel");
  assert.equal(workspaceChannels(dir, "chat").some((channel) => channel.id === "dm-daniel"), false);
});

test("deleteWorkspace removes its channels, picks a new active id and protects the last workspace", () => {
  const dir = directory();
  const removed = deleteWorkspace(dir, "atlas");
  assert.equal(removed.ok, true);
  assert.equal(removed.changed, true);
  assert.equal(findWorkspace(removed.directory, "atlas"), undefined);
  assert.equal(removed.directory.channels.some((channel) => channel.workspaceId === "atlas"), false);
  assert.equal(removed.directory.activeWorkspaceId, "chat");

  const removedActive = deleteWorkspace(selectWorkspace(dir, "atlas").directory, "atlas");
  assert.equal(removedActive.ok, true);
  assert.equal(removedActive.directory.activeWorkspaceId, "chat");

  const single: WorkspaceDirectory = {
    ...dir,
    workspaces: [dir.workspaces[0]!],
    channels: workspaceChannels(dir, "chat"),
    activeWorkspaceId: "chat",
  };
  const last = deleteWorkspace(single, "chat");
  assert.equal(last.ok, false);
  assert.match(last.error!, /at least one workspace/);
});

test("channel grouping preserves category order and clamps copies", () => {
  const dir = directory();
  const groups = groupWorkspaceChannels(workspaceChannels(dir, "chat"));
  assert.ok(groups.length >= 4);
  assert.equal(groups[0]!.label, "Information");
  assert.ok(groups.some((group) => group.label === "Direct Messages"));
  groups[0]!.channels[0]!.name = "mutated";
  assert.notEqual(workspaceChannels(dir, "chat")[0]!.name, "mutated");
});

test("normalization recovers corrupt/partial directories and sanitizes records", () => {
  const fallback = parseWorkspaceDirectory(null);
  assert.equal(fallback.workspaces.length, 4);
  const corrupt = parseWorkspaceDirectory("{bad json");
  assert.equal(corrupt.activeWorkspaceId, "chat");

  const partial = normalizeWorkspaceDirectory({
    activeWorkspaceId: "ghost",
    workspaces: [
      { id: "solo", name: "Solo Co" },
      { id: "solo", name: "Duplicate" },
      { name: "No Id" },
      "nope",
    ],
  });
  assert.equal(partial.activeWorkspaceId, "solo");
  assert.equal(partial.workspaces.length, 1);
  assert.equal(partial.workspaces[0]!.name, "Solo Co");
  assert.equal(partial.workspaces[0]!.ownerId, "alex");
  assert.ok(workspaceChannels(partial, "solo").length >= 1);
  assert.ok(partial.channels.every((channel) => channel.workspaceId === "solo"));

  const kept = normalizeWorkspaceDirectory({
    activeWorkspaceId: "atlas",
    workspaces: [{ id: "atlas", name: "Atlas", initials: "A", domain: "atlas", inviteCode: "ATLAS-4K9P" }],
    channels: [
      { id: "atlas-general", workspaceId: "atlas", name: "general", kind: "text" },
      { id: "atlas-general", workspaceId: "atlas", name: "dup", kind: "text" },
      { id: "bad", workspaceId: "ghost", name: "bad", kind: "text" },
    ],
  });
  assert.equal(kept.workspaces.length, 1);
  assert.equal(
    kept.workspaces[0]!.tone,
    createDefaultWorkspaceDirectory().workspaces.find((workspace) => workspace.id === "atlas")!.tone,
  );
  assert.equal(workspaceChannels(kept, "atlas").length, 1);

  const sanitized = sanitizeWorkspaceRecord({ id: "acme", name: "Acme Co", namex: 1 });
  assert.equal(sanitized?.id, "acme");
  assert.equal(sanitized?.name, "Acme Co");
  assert.equal(sanitized?.domain, "acme-co");
  assert.equal(sanitizeWorkspaceRecord({ name: "No Id" }), null);
});

test("createWorkspaceAccessState projects identity into permissions state", () => {
  const dir = directory();
  const atlas = findWorkspace(dir, "atlas")!;
  const access = createWorkspaceAccessState(atlas);
  assert.equal(access.general.name, "Atlas");
  assert.equal(access.general.icon, "A");
  assert.equal(access.general.domain, "atlas");
  assert.equal(access.general.inviteCode, "ATLAS-4K9P");
  assert.equal(access.general.name, workspaceGeneral(atlas).name);
  assert.ok(access.members.some((member) => member.id === "alex" && member.role === "owner"));
  assert.ok(access.roles.owner.permissions["workspace.edit"]);
  const chat = findWorkspace(dir, "chat")!;
  const chatAccess = createWorkspaceAccessState(chat);
  assert.equal(chatAccess.general.name, "Chat Studio");
});

test("normalized workspace records preserve caller role/memberCount and gate permissions", async () => {
  const { canEditWorkspace } = await import("../../permissions/checks.ts");
  const dir = normalizeWorkspaceDirectory({
    activeWorkspaceId: "acme",
    workspaces: [
      {
        id: "acme",
        name: "Acme",
        initials: "A",
        domain: "acme",
        inviteCode: "ACME-4K9P",
        ownerId: "alex",
        role: "member",
        memberCount: 13,
      },
      {
        id: "owner-space",
        name: "Owner Space",
        initials: "O",
        domain: "owner-space",
        inviteCode: "OWN-4K9P",
        ownerId: "alex",
        role: "owner",
        memberCount: 1,
      },
      {
        id: "invalid-role",
        name: "Invalid Role",
        initials: "I",
        domain: "invalid-role",
        inviteCode: "INV-4K9P",
        ownerId: "alex",
        role: "moderator",
        memberCount: 0,
      },
    ],
  });
  const acme = findWorkspace(dir, "acme")!;
  const ownerSpace = findWorkspace(dir, "owner-space")!;
  const invalid = findWorkspace(dir, "invalid-role")!;
  assert.equal(acme.role, "member");
  assert.equal(acme.memberCount, 13);
  assert.equal(ownerSpace.role, "owner");
  assert.equal(ownerSpace.memberCount, 1);
  assert.equal(invalid.role, undefined);
  assert.equal(invalid.memberCount, undefined);
  const access = createWorkspaceAccessState(acme);
  assert.equal(canEditWorkspace(access, "owner"), true);
  assert.equal(canEditWorkspace(access, "admin"), true);
  assert.equal(canEditWorkspace(access, "member"), false);
});
