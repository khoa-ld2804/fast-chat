/* Core chat-store flows: SSR safety, seed mapping, room selection, sending,
 * threads, and reactions. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  ROOM_LOAD_MS,
  buildChatSeed,
  createChatStore,
  harness,
  markRoomPrefetched,
  resetRoomPrefetchCache,
} from "./harness.ts";

test("SSR-safe: builds and derives view without window", () => {
  assert.equal(typeof globalThis.window, "undefined");
  const defaultStore = createChatStore();
  const defaultView = defaultStore.getView();
  assert.equal(defaultView.activeRoomId, "design");
  assert.equal(defaultView.currentUser.id, "alex");
  defaultStore.dispose();

  const { store } = harness();
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(store.getView().live, true);
  store.dispose();
});

test("seed mapping mirrors mockView fixture", () => {
  const seed = buildChatSeed();
  assert.equal(Object.keys(seed.users).length, 12);
  assert.equal(seed.users.alex.tone, "accent");
  assert.equal(seed.users.priya.presence, "idle");
  assert.equal(seed.users.sofia.presence, "dnd");
  assert.equal(seed.currentUser.id, "alex");
  assert.equal(seed.workspaceName, "Chat");
  assert.equal(seed.workspaces[0].tone, "accent");
  assert.deepEqual(
    seed.categories.map((c) => c.label),
    ["Information", "Design", "Engineering", "Voice", "Direct Messages"],
  );
  assert.equal(seed.rooms.length, 16);
  const announcement = seed.rooms.find((r) => r.id === "announcements")!;
  assert.equal(announcement.kind, "text");
  const dm = seed.rooms.find((r) => r.id === "dm-maya")!;
  assert.equal(dm.kind, "dm");
  assert.equal(dm.userId, "maya");
  assert.equal(dm.memberCount, 2);
  assert.equal(seed.messages.design.length > 0, true);
  const design07 = seed.messages.design.find((m) => m.id === "m-design-07")!;
  assert.equal(design07.time, "09:23");
  assert.equal(design07.day, "Today");
  assert.equal(design07.attachments?.[0]?.meta, "Image · 1.2 MB");
  assert.equal(design07.thread?.count, 4);
  const design04 = seed.messages.design.find((m) => m.id === "m-design-04")!;
  assert.deepEqual(design04.replyTo, {
    author: "Maya Chen",
    text: "the rail is one step deeper now, so the main panel breathes a little more.",
  });
  const release = seed.messages.releases.find((m) => m.id === "m-release-01")!;
  assert.equal(release.day, "Today");
  assert.equal(release.time, "08:15");
  assert.equal(seed.searchResults.length, 9);
  assert.equal(
    seed.searchResults.find((r) => r.id === "search-07")?.roomLabel,
    "@Maya Chen",
  );
  assert.equal(seed.threads.length, 6);
  const primary = seed.threads.find((t) => t.parentId === "m-design-07")!;
  assert.equal(primary.unread, true);
  assert.equal(primary.count, seed.threadReplies["m-design-07"].length);
  assert.equal(seed.threadCount, 6);
  assert.equal(seed.mentionCount, 2);
  assert.equal(seed.pinnedCount, 3);
  assert.deepEqual(seed.voiceMembers["design-critique"], [
    "maya",
    "sofia",
    "alex",
  ]);
  assert.equal(seed.primaryThreadParentId, "m-design-07");
});

test("initial template resolution", () => {
  const seed = buildChatSeed();
  const base = harness(seed).store.getView();
  assert.equal(base.live, true);
  assert.equal(base.activeWorkspaceId, "chat");
  assert.equal(base.activeRoomId, "design");
  assert.equal(base.pendingRoomId, null);
  assert.equal(base.connectedVoiceRoomId, null);
  assert.equal(base.threadOpen, false);
  assert.equal(base.activeThreadParentId, null);
  assert.equal(base.searchOpen, false);
  assert.equal(base.searchQuery, "design tokens");
  assert.equal(base.searchScope, "all");
  assert.equal(base.settingsOpen, false);
  assert.equal(base.settingsSection, "account");
  assert.equal(base.toastMessage, null);
  assert.equal(base.inVoice, false);

  assert.equal(harness(seed, { template: "chat" }).store.getView().live, false);
  assert.equal(
    harness(seed, { template: "empty" }).store.getView().activeRoomId,
    null,
  );
  const threads = harness(seed, { template: "threads" }).store.getView();
  assert.equal(threads.threadOpen, true);
  assert.equal(threads.activeThreadParentId, "m-design-07");
  const search = harness(seed, { template: "search" }).store.getView();
  assert.equal(search.searchOpen, true);
  assert.equal(search.searchQuery, "design tokens");
  const voice = harness(seed, { template: "voice" }).store.getView();
  assert.equal(voice.activeRoomId, "design-critique");
  assert.equal(voice.connectedVoiceRoomId, "design-critique");
  assert.equal(voice.inVoice, true);
  const settings = harness(seed, { template: "settings" }).store.getView();
  assert.equal(settings.settingsOpen, true);
  assert.equal(
    harness(seed, { initialVoice: "daily-standup" }).store.getView()
      .connectedVoiceRoomId,
    "daily-standup",
  );
  assert.equal(
    harness(seed, { initialVoice: true }).store.getView().connectedVoiceRoomId,
    "design-critique",
  );
  assert.equal(
    harness(seed, { initialRoomId: null }).store.getView().activeRoomId,
    null,
  );
  assert.equal(
    harness(seed, { initialRoomId: "general" }).store.getView().activeRoomId,
    "general",
  );
  assert.equal(
    harness(seed, { initialToast: "hi" }).store.getView().toastMessage,
    "hi",
  );
  assert.equal(
    harness(seed, { initialSearchOpen: true }).store.getView().searchOpen,
    true,
  );
  assert.equal(
    harness(seed, { initialThreadOpen: true }).store.getView().threadOpen,
    true,
  );
  assert.equal(
    harness(seed, { initialSettingsOpen: true }).store.getView().settingsOpen,
    true,
  );
  const parentOnly = harness(seed, {
    initialThreadParentId: "m-design-04",
  }).store.getView();
  assert.equal(parentOnly.threadOpen, false);
  assert.equal(parentOnly.activeThreadParentId, "m-design-04");
});

test("room select: pending, latest-wins, prefetch, current-room no-loader, cancel, dispose", () => {
  resetRoomPrefetchCache();
  const { store, sched } = harness();
  const ctx0 = store.getContext();

  store.actions.selectRoom("engineering");
  let view = store.getView();
  assert.equal(view.pendingRoomId, "engineering");
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.pendingRoom?.id, "engineering");
  assert.deepEqual(sched.pending(), [ROOM_LOAD_MS]);
  assert.notEqual(view.roomLoadTimer, null);

  sched.tick(ROOM_LOAD_MS - 1);
  assert.equal(store.getView().activeRoomId, "design");
  sched.tick(ROOM_LOAD_MS);
  view = store.getView();
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.roomLoadTimer, null);
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.replyTarget, null);
  assert.notEqual(store.getContext(), ctx0);
  assert.equal(ctx0.activeRoomId, "design");

  // Latest click wins; previous timer is cancelled.
  store.actions.selectRoom("general");
  store.actions.selectRoom("critique");
  assert.equal(store.getView().pendingRoomId, "critique");
  assert.equal(sched.pending().length, 1);
  sched.tick();
  assert.equal(store.getView().activeRoomId, "critique");

  // Prefetched room commits instantly without a loader.
  markRoomPrefetched("releases");
  store.actions.selectRoom("releases");
  view = store.getView();
  assert.equal(view.activeRoomId, "releases");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.roomLoadTimer, null);
  assert.equal(sched.pending().length, 0);

  // Clicking the already-open room performs a commit, never a loader.
  store.actions.selectRoom("releases");
  assert.equal(store.getView().pendingRoomId, null);
  assert.equal(sched.pending().length, 0);

  // Clicking the current room while another is pending cancels the pending load.
  store.actions.selectRoom("general");
  assert.equal(store.getView().pendingRoomId, "general");
  store.actions.selectRoom("releases");
  assert.equal(store.getView().pendingRoomId, null);
  assert.equal(store.getView().activeRoomId, "releases");
  assert.equal(sched.pending().length, 0);

  // Unknown room is ignored and does not cancel an in-flight timer.
  store.actions.selectRoom("general");
  store.actions.selectRoom("missing-room");
  assert.equal(store.getView().pendingRoomId, "general");
  assert.equal(sched.pending().length, 1);
  store.actions.cancelRoomLoad();
  assert.equal(store.getView().pendingRoomId, null);
  assert.equal(store.getView().roomLoadTimer, null);
  assert.equal(sched.pending().length, 0);
  sched.tick();
  assert.equal(store.getView().activeRoomId, "releases");

  // Timer commit closes the mobile sidebar only when the room opens.
  store.actions.openSidebar();
  store.actions.selectRoom("engineering");
  assert.equal(store.getView().sidebarOpen, true);
  sched.tick();
  assert.equal(store.getView().activeRoomId, "engineering");
  assert.equal(store.getView().sidebarOpen, false);

  // Voice room commit connects to voice.
  store.actions.selectRoom("daily-standup");
  assert.equal(store.getView().connectedVoiceRoomId, null);
  sched.tick();
  assert.equal(store.getView().connectedVoiceRoomId, "daily-standup");

  // Sidebar select keeps drawer open through pending, closes on commit.
  store.actions.openSidebar();
  store.actions.selectFromSidebar("general");
  assert.equal(store.getView().sidebarOpen, true);
  assert.equal(store.getView().pendingRoomId, "general");
  sched.tick();
  assert.equal(store.getView().sidebarOpen, false);
  assert.equal(store.getView().activeRoomId, "general");

  // Dispose cancels in-flight timer and ignores later ticks.
  store.actions.selectRoom("design");
  sched.tick();
  store.actions.selectRoom("engineering");
  assert.equal(sched.pending().length, 1);
  store.dispose();
  assert.equal(sched.pending().length, 0);
  sched.tick();
  assert.equal(store.getView().activeRoomId, "design");
  resetRoomPrefetchCache();
});

test("send message, reply refs, attachments, id pattern", () => {
  const { store, clock } = harness();
  const now = 1_700_000_000_123;
  const idSuffix = now.toString(36);
  const before = store.getView().activeMessages.length;

  store.actions.sendMessage("design", "hello world");
  let msgs = store.getView().activeMessages;
  assert.equal(msgs.length, before + 1);
  let sent = msgs[msgs.length - 1];
  assert.equal(sent.id, `m-local-${idSuffix}`);
  assert.equal(sent.authorId, "alex");
  assert.equal(sent.time, "9:41 AM");
  assert.equal(sent.day, "Today");
  assert.equal(sent.text, "hello world");
  assert.equal(sent.replyTo, null);
  assert.equal(sent.attachments, undefined);

  // Reply target + attachment.
  clock.setLabel("10:02 AM");
  store.actions.setReply("m-design-01");
  assert.deepEqual(store.getView().replyTarget, {
    author: "Maya Chen",
    text: "Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more.",
  });
  assert.equal(store.getView().replyTargetId, "m-design-01");
  const attachment = {
    id: "att-1",
    kind: "image" as const,
    name: "shot.png",
    meta: "Image · 2 KB",
  };
  store.actions.sendMessage("design", "with attachment", attachment);
  msgs = store.getView().activeMessages;
  sent = msgs[msgs.length - 1];
  assert.equal(sent.time, "10:02 AM");
  assert.deepEqual(sent.replyTo, {
    author: "Maya Chen",
    text: "Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more.",
  });
  assert.deepEqual(sent.attachments, [attachment]);
  assert.equal(store.getView().replyTarget, null);
  assert.equal(store.getView().replyTargetId, null);

  // Message to a room without existing messages creates the list.
  store.actions.sendMessage("pairing-room", "first");
  assert.equal(store.getContext().messagesByRoom["pairing-room"]?.length, 1);

  // setReply ignored when no active room or unknown message.
  store.actions.setReply("does-not-exist");
  assert.equal(store.getView().replyTargetId, null);
  const emptyStore = harness(buildChatSeed(), { template: "empty" }).store;
  emptyStore.actions.setReply("m-design-01");
  assert.equal(emptyStore.getView().replyTargetId, null);
  emptyStore.actions.sendMessage("design", "still works");
  assert.equal(
    emptyStore.getContext().messagesByRoom["design"]?.at(-1)?.text,
    "still works",
  );

  // clearReply.
  store.actions.setReply("m-design-01");
  store.actions.clearReply();
  assert.equal(store.getView().replyTarget, null);
  assert.equal(store.getView().replyTargetId, null);

  // Empty text is still sent (no trimming/validation in hook).
  store.actions.sendMessage("design", "");
  assert.equal(store.getView().activeMessages.at(-1)?.text, "");
});

test("threads: open/show/close/toggle/select + replies", () => {
  const { store, clock } = harness();
  const seed = buildChatSeed();
  const initialThreads = seed.threads;

  // openThread clears unread and shows detail.
  store.actions.toggleDetails();
  assert.equal(store.getView().detailsOpen, true);
  store.actions.openThread("m-design-07");
  let view = store.getView();
  assert.equal(view.threadOpen, true);
  assert.equal(view.detailsOpen, false);
  assert.equal(view.activeThreadParentId, "m-design-07");
  assert.equal(
    view.threadsView.find((t) => t.parentId === "m-design-07")?.unread,
    false,
  );
  assert.equal(view.activeParentMessage?.id, "m-design-07");
  const initialReplies = seed.threadReplies["m-design-07"].length;
  assert.equal(view.activeReplies.length, initialReplies);

  // showThreadList clears parent/selection, opens list.
  store.actions.showThreadList();
  view = store.getView();
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.threadOpen, true);
  assert.equal(view.detailsOpen, false);

  // closeThreads + toggleThreads.
  store.actions.closeThreads();
  assert.equal(store.getView().threadOpen, false);
  store.actions.toggleDetails();
  assert.equal(store.getView().detailsOpen, true);
  store.actions.toggleThreads();
  view = store.getView();
  assert.equal(view.threadOpen, true);
  assert.equal(view.detailsOpen, false);
  assert.equal(view.activeThreadParentId, null);
  store.actions.toggleThreads();
  assert.equal(store.getView().threadOpen, false);

  // toggleDetails closes threads when opening details.
  store.actions.openThread("m-design-07");
  store.actions.toggleDetails();
  view = store.getView();
  assert.equal(view.detailsOpen, true);
  assert.equal(view.threadOpen, false);

  // selectThread clears timers/pending, switches room, clears replies, clears unread.
  store.actions.selectRoom("critique");
  assert.equal(store.getView().pendingRoomId, "critique");
  store.actions.setReply("m-design-01");
  store.actions.selectThread("m-eng-01");
  view = store.getView();
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.roomLoadTimer, null);
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.activeThreadParentId, "m-eng-01");
  assert.equal(view.threadOpen, true);
  assert.equal(view.replyTarget, null);
  assert.equal(view.replyTargetId, null);
  assert.equal(
    view.threadsView.find((t) => t.parentId === "m-eng-01")?.unread,
    false,
  );
  assert.equal(view.activeReplies.length, 6);

  // selectThread unknown parent only selects the id.
  store.actions.selectThread("ghost-parent");
  view = store.getView();
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.activeThreadParentId, "ghost-parent");
  assert.equal(view.threadOpen, true);

  // sendReply on a known parent updates message, reply list, and summary.
  store.actions.selectThread("m-design-07");
  const repliesBefore = store.getView().activeReplies.length;
  clock.setLabel("10:30 AM");
  store.actions.sendReply("m-design-07", "my reply");
  view = store.getView();
  assert.equal(view.activeReplies.length, repliesBefore + 1);
  const reply = view.activeReplies.at(-1)!;
  assert.equal(reply.id, `m-thread-local-${clock.clock.now().toString(36)}`);
  assert.equal(reply.authorId, "alex");
  assert.equal(reply.time, "10:30 AM");
  assert.equal(reply.day, "Today");
  assert.equal(reply.text, "my reply");
  const parent = store
    .getContext()
    .messagesByRoom["design"]!.find((m) => m.id === "m-design-07")!;
  assert.deepEqual(parent.thread, {
    count: repliesBefore + 1,
    lastAt: "10:30 AM",
    unread: false,
    participantIds: [parent.authorId, "alex"],
  });
  const summary = view.threadsView.find((t) => t.parentId === "m-design-07")!;
  assert.equal(summary.count, repliesBefore + 1);
  assert.equal(summary.lastReplyAuthorId, "alex");
  assert.equal(summary.snippet, "my reply");
  assert.equal(summary.lastAt, "10:30 AM");
  assert.equal(summary.unread, false);
  assert.equal(
    initialThreads.find((t) => t.parentId === "m-design-07")?.count,
    4,
  );

  // sendReply for a thread summary without a parent message synthesizes both.
  store.actions.selectRoom("general");
  store.actions.selectThread("m-general-01");
  const beforeGeneral = store.getView().activeReplies.length;
  clock.setLabel("11:00 AM");
  store.actions.sendReply("m-general-01", "general reply");
  view = store.getView();
  assert.equal(view.activeReplies.length, beforeGeneral + 1);
  const generalParent = store
    .getContext()
    .messagesByRoom["general"]!.find((m) => m.id === "m-general-01")!;
  assert.equal(generalParent.thread?.count, beforeGeneral + 1);
  assert.equal(generalParent.thread?.lastAt, "11:00 AM");

  // Unknown parent creates a new message + thread summary.
  store.actions.selectThread("brand-new-parent");
  clock.setLabel("11:05 AM");
  const ctxBefore = store.getContext();
  store.actions.sendReply("brand-new-parent", "starting here");
  const ctxAfter = store.getContext();
  assert.equal(ctxAfter.repliesByParent["brand-new-parent"].length, 1);
  const created = ctxAfter.messagesByRoom["general"]!.find(
    (m) => m.id === "brand-new-parent",
  )!;
  assert.equal(created.text, "Thread started from the gallery");
  assert.equal(created.authorId, "alex");
  assert.equal(created.thread?.count, 1);
  assert.equal(created.thread?.lastAt, "11:05 AM");
  const newSummary = ctxAfter.threads.find(
    (t) => t.parentId === "brand-new-parent",
  )!;
  assert.equal(newSummary.title, "New thread");
  assert.equal(newSummary.count, 1);
  assert.equal(newSummary.roomId, "general");
  assert.equal(newSummary.roomName, "general");
  assert.equal(newSummary.snippet, "starting here");
  assert.equal(newSummary.lastReplyAuthorId, "alex");
  assert.equal(ctxAfter.threads.length, ctxBefore.threads.length + 1);
});

test("reaction add/toggle/remove in messages and replies", () => {
  const { store } = harness();
  const reactionOf = (id: string, emoji: string) => {
    const view = store.getView();
    const msg =
      view.activeMessages.find((m) => m.id === id) ??
      Object.values(store.getContext().repliesByParent)
        .flat()
        .find((m) => m.id === id);
    return msg?.reactions?.find((r) => r.emoji === emoji);
  };

  // Existing non-mine reaction increments and becomes mine.
  store.actions.toggleReaction("m-design-06", "🎯");
  assert.deepEqual(reactionOf("m-design-06", "🎯"), {
    emoji: "🎯",
    count: 3,
    mine: true,
  });
  // Toggle again decrements and clears mine.
  store.actions.toggleReaction("m-design-06", "🎯");
  assert.deepEqual(reactionOf("m-design-06", "🎯"), {
    emoji: "🎯",
    count: 2,
    mine: false,
  });
  // Existing mine reaction decrements; count remains positive.
  store.actions.toggleReaction("m-design-06", "👍");
  assert.deepEqual(reactionOf("m-design-06", "👍"), {
    emoji: "👍",
    count: 2,
    mine: false,
  });
  store.actions.toggleReaction("m-design-06", "👍");
  assert.deepEqual(reactionOf("m-design-06", "👍"), {
    emoji: "👍",
    count: 3,
    mine: true,
  });
  // New emoji adds; toggle removes at zero.
  store.actions.toggleReaction("m-design-06", "🔥");
  assert.deepEqual(reactionOf("m-design-06", "🔥"), {
    emoji: "🔥",
    count: 1,
    mine: true,
  });
  store.actions.toggleReaction("m-design-06", "🔥");
  assert.equal(reactionOf("m-design-06", "🔥"), undefined);

  // Reply reactions use the same rules and do not touch message store.
  const reply = store.getContext().repliesByParent["m-design-07"]![0]!;
  const msgBefore = JSON.stringify(store.getContext().messagesByRoom["design"]);
  store.actions.toggleReaction(reply.id, "✅");
  const replyNow = store.getContext().repliesByParent["m-design-07"]![0]!;
  assert.deepEqual(replyNow.reactions, [{ emoji: "✅", count: 1, mine: true }]);
  assert.equal(
    JSON.stringify(store.getContext().messagesByRoom["design"]),
    msgBefore,
  );
  store.actions.toggleReaction(reply.id, "✅");
  assert.deepEqual(
    store.getContext().repliesByParent["m-design-07"]![0]!.reactions,
    [],
  );

  // Unknown id is a no-op.
  const eventsBefore = store.getEvents().length;
  store.actions.toggleReaction("nope", "👍");
  assert.equal(store.getEvents().length, eventsBefore);
});
