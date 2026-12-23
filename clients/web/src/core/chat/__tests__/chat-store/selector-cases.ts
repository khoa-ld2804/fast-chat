/* Selector memoization, slice-identity, and remote workspace hydration tests. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  buildChatSeed,
  changedKeys,
  harness,
  markRoomPrefetched,
  resetRoomPrefetchCache,
  selectChatView,
} from "./harness.ts";

test("selectors active lists + immutability + seed overrides", () => {
  const { store } = harness();
  const view = store.getView();
  assert.equal(view.meId, "alex");
  assert.equal(view.designRoom?.id, "design");
  assert.equal(view.firstVoiceRoom?.id, "design-critique");
  assert.equal(view.mayaDmRoom?.id, "dm-maya");
  assert.equal(view.activeWorkspaceName, "Chat");
  assert.equal(view.activeRoom?.id, "design");
  assert.deepEqual(
    view.activeRoomMembers.map((u) => u.id),
    ["alex", "maya", "sofia", "theo", "priya", "ines"],
  );
  assert.equal(view.currentUser.name, "Alex Kim");
  assert.equal(Object.keys(view.usersView).length, 12);
  assert.equal(view.connectedVoiceRoom, null);
  assert.equal(view.connectedVoiceRoomId, null);
  assert.equal(view.inVoice, false);
  assert.deepEqual(
    view.recentRooms.map((r) => r.id),
    ["design", "general", "engineering", "dm-maya"],
  );
  assert.equal(view.threadsView.length, 6);
  assert.equal(
    view.threadsView.find((t) => t.parentId === "m-design-07")?.unread,
    true,
  );
  assert.equal(view.activeMessages.length > 0, true);
  assert.equal(view.voiceMessages.length, 0);
  assert.equal(view.activeParentMessage, null);
  assert.deepEqual(view.activeReplies, []);
  assert.equal(view.voiceParticipants["design-critique"]?.length, 3);
  assert.equal(view.voiceMemberIds, view.SEED.voiceMembers);
  assert.deepEqual(
    store.select((ctx) => ctx.activeRoomId),
    "design",
  );

  // Mutating returned view clones never touches context/seed; a fresh store
  // from the same (unmutated) seed still derives pristine clones.
  view.activeMessages[0]!.text = "MUTATED";
  view.usersView.alex.name = "MUTATED";
  view.threadsView[0]!.count = 999;
  view.activeRoomMembers[0]!.name = "MUTATED";
  view.voiceParticipants["design-critique"]![0]!.user.name = "MUTATED";
  const fresh = harness(store.getContext().seed).store.getView();
  assert.notEqual(fresh.activeMessages[0]?.text, "MUTATED");
  assert.equal(fresh.usersView.alex.name, "Alex Kim");
  assert.notEqual(fresh.threadsView[0]?.count, 999);
  assert.equal(fresh.activeRoomMembers[0]?.name, "Alex Kim");
  assert.equal(
    fresh.voiceParticipants["design-critique"]?.[0]?.user.name,
    "Maya Chen",
  );
  assert.equal(store.getContext().seed.users.alex.name, "Alex Kim");
  assert.equal(
    store.getContext().messagesByRoom.design![0]!.text.startsWith("Morning."),
    true,
  );
  assert.equal(store.getContext().threads[0]!.count !== 999, true);

  // Active DM member list fallback [me, peer].
  markRoomPrefetched("dm-maya");
  store.actions.selectRoom("dm-maya");
  resetRoomPrefetchCache();
  assert.deepEqual(
    store.getView().activeRoomMembers.map((u) => u.id),
    ["alex", "maya"],
  );

  // Active thread view exposes parent + replies.
  store.actions.selectThread("m-eng-01");
  const threadView = store.getView();
  assert.equal(threadView.activeParentMessage?.id, "m-eng-01");
  assert.equal(threadView.activeReplies.length, 6);
  assert.equal(threadView.activeRoomId, "engineering");
  assert.equal(
    threadView.activeMessages.some((m) => m.id === "m-eng-01"),
    true,
  );

  // Seed-supplied overrides apply initially and are cloned.
  const seed = buildChatSeed();
  seed.roomOverrides = { design: { topic: "Seed topic", notify: "mentions" } };
  const overriddenStore = harness(seed).store;
  const overridden = overriddenStore.getView();
  assert.equal(overridden.activeRoom?.topic, "Seed topic");
  assert.equal(overridden.activeRoomNotify, "mentions");
  assert.equal(overridden.activeRoom?.muted, false);
  seed.roomOverrides.design.topic = "MUTATED SEED";
  assert.equal(overriddenStore.getView().activeRoom?.topic, "Seed topic");
  assert.equal(
    overriddenStore.getContext().seed.roomOverrides?.design?.topic,
    "Seed topic",
  );
});

test("getView is cached and slices are memoized by dependency identity", () => {
  const { store } = harness();
  const first = store.getView();
  const second = store.getView();
  assert.equal(first, second);
  for (const key of Object.keys(first) as (keyof typeof first)[]) {
    assert.equal(second[key], first[key], `same ${String(key)}`);
  }

  const ctx = store.getContext();
  const a = selectChatView(ctx);
  const b = selectChatView({ ...ctx });
  assert.notEqual(a, b);
  // New context object with identical dependency refs → same derived slices.
  for (const key of [
    "SEED",
    "roomList",
    "workspaceList",
    "roomsById",
    "workspacesById",
    "designRoom",
    "firstVoiceRoom",
    "mayaDmRoom",
    "recentRooms",
    "usersView",
    "currentUser",
    "activeRoom",
    "pendingRoom",
    "activeRoomMembers",
    "activeRoomNotify",
    "connectedVoiceRoom",
    "voiceParticipants",
    "activeMessages",
    "voiceMessages",
    "threadsView",
    "activeParentMessage",
    "activeReplies",
  ] as const) {
    assert.equal(a[key], b[key], `memoized ${key}`);
  }

  // Changing one dependency only invalidates slices derived from it.
  const switched = selectChatView({ ...ctx, activeRoomId: "general" });
  assert.equal(switched.activeRoomId, "general");
  assert.notEqual(switched.activeRoom?.id, "design");
  assert.equal(switched.activeRoom?.id, "general");
  assert.notEqual(switched.activeRoom, b.activeRoom);
  assert.notEqual(switched.activeRoomMembers, b.activeRoomMembers);
  assert.notEqual(switched.activeMessages, b.activeMessages);
  assert.equal(switched.usersView, b.usersView);
  assert.equal(switched.currentUser, b.currentUser);
  assert.equal(switched.activeWorkspaceName, b.activeWorkspaceName);
  assert.equal(switched.threadsView, b.threadsView);
  assert.equal(switched.voiceMessages, b.voiceMessages);
  assert.equal(switched.voiceParticipants, b.voiceParticipants);
  assert.equal(switched.recentRooms, b.recentRooms);
  assert.equal(switched.SEED, b.SEED);
});

function assertSameRefs<T extends object>(
  before: T,
  after: T,
  keys: readonly string[],
) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  for (const key of keys) assert.equal(a[key], b[key], `stable ref ${key}`);
}

const STABLE_DATA_KEYS = [
  "SEED",
  "roomList",
  "workspaceList",
  "roomsById",
  "workspacesById",
  "designRoom",
  "firstVoiceRoom",
  "mayaDmRoom",
  "usersStore",
  "usersView",
  "currentUser",
  "activeWorkspaceName",
  "activeRoom",
  "pendingRoom",
  "activeRoomNotify",
  "activeRoomMembers",
  "connectedVoiceRoom",
  "voiceParticipants",
  "activeMessages",
  "voiceMessages",
  "threadsView",
  "activeParentMessage",
  "activeReplies",
  "recentRooms",
  "voiceMemberIds",
  "searchResults",
] as const;

test("unrelated sidebar/search/toast dispatches preserve slice refs", () => {
  const { store } = harness();
  const base = store.getView();

  store.actions.openSidebar();
  const sidebar = store.getView();
  assert.notEqual(sidebar, base);
  assert.deepEqual(changedKeys(base, sidebar), ["sidebarOpen"]);
  assertSameRefs(base, sidebar, STABLE_DATA_KEYS);

  store.actions.setSearchQuery("tokens");
  const query = store.getView();
  assert.deepEqual(changedKeys(sidebar, query), ["searchQuery"]);
  assertSameRefs(sidebar, query, STABLE_DATA_KEYS);

  store.actions.setToast("Saved");
  const toast = store.getView();
  assert.deepEqual(changedKeys(query, toast), ["toastMessage"]);
  assertSameRefs(query, toast, STABLE_DATA_KEYS);

  store.actions.closeSidebar();
  const closed = store.getView();
  assert.deepEqual(changedKeys(toast, closed), ["sidebarOpen"]);
  assertSameRefs(toast, closed, STABLE_DATA_KEYS);
});

test("sendMessage only replaces messagesStore + activeMessages", () => {
  const { store } = harness();
  const before = store.getView();
  const previousMessages = before.activeMessages;
  const previousStore = before.messagesStore;

  store.actions.sendMessage("design", "hello from test");

  const after = store.getView();
  assert.deepEqual(changedKeys(before, after), [
    "messagesStore",
    "activeMessages",
  ]);
  assertNotStable(before, after, ["messagesStore", "activeMessages"]);
  assertSameRefs(
    before,
    after,
    STABLE_DATA_KEYS.filter((k) => k !== "activeMessages"),
  );
  assert.equal(after.repliesStore, before.repliesStore);
  assert.equal(after.threadsStore, before.threadsStore);
  assert.equal(after.roomOverrides, before.roomOverrides);
  assert.equal(after.replyTarget, before.replyTarget);

  assert.notEqual(after.activeMessages, previousMessages);
  assert.notEqual(after.messagesStore, previousStore);
  assert.equal(after.activeMessages.length, previousMessages.length + 1);
  assert.equal(after.activeMessages.at(-1)?.text, "hello from test");
  assert.equal(previousMessages.length, after.activeMessages.length - 1);
  // Context stores are untouched.
  assert.equal(
    store.getContext().messagesByRoom.design!.at(-1)?.text,
    "hello from test",
  );
});

function assertNotStable<T extends object>(
  before: T,
  after: T,
  keys: readonly string[],
) {
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  for (const key of keys) assert.notEqual(a[key], b[key], `changed ref ${key}`);
}

test("openThread updates active parent/replies without touching unrelated slices", () => {
  const { store } = harness();
  const parentId = store.getContext().seed.threads[0]!.parentId;
  const before = store.getView();
  assert.equal(before.activeThreadParentId, null);
  assert.equal(before.activeParentMessage, null);
  assert.deepEqual(before.activeReplies, []);

  store.actions.openThread(parentId);

  const after = store.getView();
  assert.equal(after.threadOpen, true);
  assert.equal(after.activeThreadParentId, parentId);
  assert.equal(after.activeParentMessage?.id, parentId);
  assert.equal(
    after.activeReplies.length,
    store.getContext().repliesByParent[parentId]?.length ?? 0,
  );
  assert.equal(after.activeReplies.length > 0, true);
  assertSameRefs(before, after, [
    "SEED",
    "usersStore",
    "usersView",
    "currentUser",
    "activeRoom",
    "activeRoomMembers",
    "activeMessages",
    "voiceMessages",
    "voiceParticipants",
    "recentRooms",
  ]);
  const keys = changedKeys(before, after);
  for (const key of [
    "activeThreadParentId",
    "activeParentMessage",
    "activeReplies",
    "threadOpen",
  ]) {
    assert.equal(
      keys.includes(key as keyof typeof before),
      true,
      `changed ${key}`,
    );
  }
  assert.equal(keys.includes("usersView"), false);
  assert.equal(keys.includes("activeMessages"), false);
});

test("profile save updates only user-dependent slices plus toast", () => {
  const { store } = harness();
  const before = store.getView();

  store.actions.saveSettings("Alex Renamed");

  const after = store.getView();
  assert.deepEqual(changedKeys(before, after), [
    "toastMessage",
    "usersStore",
    "usersView",
    "currentUser",
    "activeRoomMembers",
    "voiceParticipants",
  ]);
  assert.equal(after.currentUser.name, "Alex Renamed");
  assert.equal(after.usersView.alex?.name, "Alex Renamed");
  assert.equal(
    after.voiceParticipants["design-critique"]?.find(
      (p) => p.user.id === "alex",
    )?.user.name,
    "Alex Renamed",
  );
  assertSameRefs(before, after, [
    "SEED",
    "roomList",
    "workspaceList",
    "activeRoom",
    "activeMessages",
    "voiceMessages",
    "threadsView",
    "activeParentMessage",
    "activeReplies",
    "recentRooms",
  ]);
});

test("remote workspace hydration replaces seed catalog and clears stale workspace session", () => {
  const { store } = harness();
  assert.equal(store.getView().workspaceList.length, 4);

  store.dispatch({
    type: "workspaces/hydrateFromRemote",
    activeWorkspaceId: "studio",
    workspaces: [
      {
        id: "chat",
        name: "Chat",
        initials: "C",
        tone: "accent",
        role: "owner",
        memberCount: 13,
      },
      {
        id: "studio",
        name: "Studio",
        initials: "S",
        tone: "success",
        role: "owner",
        memberCount: 13,
      },
    ],
  });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "studio",
    resetSession: true,
    rooms: [
      {
        id: "studio-general",
        name: "general",
        kind: "text",
        topic: "Studio-wide",
      },
    ],
  });

  let view = store.getView();
  assert.deepEqual(
    view.workspaceList.map((workspace) => workspace.id),
    ["chat", "studio"],
  );
  assert.equal(view.activeWorkspaceId, "studio");
  assert.equal(view.activeWorkspaceName, "Studio");
  assert.deepEqual(
    view.roomList.map((room) => room.id),
    ["studio-general"],
  );
  assert.deepEqual(
    store.getContext().seed.categories.map((category) => category.label),
    ["Channels"],
  );
  assert.equal(view.activeRoomId, "studio-general");
  assert.equal(view.activeMessages.length, 0);
  assert.equal(Object.keys(store.getContext().messagesByRoom).length, 0);

  // Stale workspace room hydration is ignored.
  const before = store.getContext();
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "chat",
    rooms: [{ id: "general", name: "general", kind: "text" }],
  });
  assert.equal(store.getContext(), before);

  // Switching active workspace to chat resets to its rooms without mock leftovers.
  store.dispatch({
    type: "workspaces/hydrateFromRemote",
    activeWorkspaceId: "chat",
    workspaces: [
      { id: "chat", name: "Chat", initials: "C", tone: "accent" },
      { id: "studio", name: "Studio", initials: "S", tone: "success" },
    ],
  });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "chat",
    resetSession: true,
    rooms: [
      { id: "general", name: "general", kind: "text" },
      { id: "design-review", name: "design-review", kind: "forum" },
      { id: "dm-maya", name: "Maya Chen", kind: "dm", userId: "maya" },
    ],
  });
  view = store.getView();
  assert.equal(view.activeWorkspaceId, "chat");
  assert.equal(view.activeWorkspaceName, "Chat");
  assert.deepEqual(
    view.roomList.map((room) => room.id),
    ["general", "design-review", "dm-maya"],
  );
  assert.deepEqual(
    store.getContext().seed.categories.map((category) => category.label),
    ["Channels", "Forums", "Direct Messages"],
  );
  assert.equal(view.activeRoomId, "general");
});

test("room replace honors explicit active room, then prefers valid prior selection", () => {
  const { store } = harness();
  const workspaces = [
    { id: "chat", name: "Chat", initials: "C", tone: "accent" as const },
    { id: "studio", name: "Studio", initials: "S", tone: "success" as const },
  ];
  store.dispatch({
    type: "workspaces/hydrateFromRemote",
    activeWorkspaceId: "studio",
    workspaces,
  });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "studio",
    resetSession: true,
    activeRoomId: "studio-backend",
    rooms: [
      {
        id: "studio-general",
        name: "general",
        kind: "text",
        topic: "Studio-wide",
      },
      { id: "studio-backend", name: "backend", kind: "text" },
    ],
  });
  // Explicit history-backed room wins over alphabetical/general default.
  assert.equal(store.getView().activeRoomId, "studio-backend");

  // Returning to chat with reset picks the explicit preferred room.
  store.dispatch({
    type: "workspaces/hydrateFromRemote",
    activeWorkspaceId: "chat",
    workspaces,
  });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "chat",
    resetSession: true,
    activeRoomId: "general",
    rooms: [
      { id: "announcements", name: "announcements", kind: "text" },
      { id: "general", name: "general", kind: "text" },
    ],
  });
  assert.equal(store.getView().activeRoomId, "general");

  // Without reset, a still-valid active room is kept when no explicit room is given.
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "chat",
    rooms: [
      { id: "announcements", name: "announcements", kind: "text" },
      { id: "general", name: "general", kind: "text" },
    ],
  });
  assert.equal(store.getView().activeRoomId, "general");

  // Stale prior room falls back to default instead of dangling.
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "chat",
    resetSession: true,
    rooms: [{ id: "design-review", name: "design-review", kind: "forum" }],
  });
  assert.equal(store.getView().activeRoomId, "design-review");
});

test("consecutive dispatches produce the current view and two getView calls agree", () => {
  const { store } = harness();
  store.actions.openSidebar();
  store.actions.toggleMic();
  const view = store.getView();
  assert.equal(view.sidebarOpen, true);
  assert.equal(view.micMuted, true);
  assert.equal(view.toastMessage, "Microphone muted");
  assert.equal(store.getView(), view);
  const ctx = store.getContext();
  assert.equal(ctx.sidebarOpen, true);
  assert.equal(ctx.micMuted, true);
});
