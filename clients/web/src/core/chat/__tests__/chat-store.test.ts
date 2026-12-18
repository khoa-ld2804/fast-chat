/* Store tests against Node's built-in test runner (native TS stripping).
 * A small resolve hook lets Node follow the repo's extensionless relative
 * imports (lib/mock uses them); core itself stays bundler-style. */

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

const { createChatStore } = await import("../store.ts");
const { selectChatView } = await import("../selectors.ts");
const { buildChatSeed } = await import("../seed.ts");
const { changedKeys } = await import("../../../data/reactive.ts");
const { ROOM_LOAD_MS, markRoomPrefetched, resetRoomPrefetchCache } = await import(
  "../../../lib/room-load.ts"
);

function makeFakeScheduler() {
  let nextId = 1;
  const timers = new Map<number, { handler: () => void; ms: number }>();
  return {
    scheduler: {
      setTimeout(handler: () => void, ms: number) {
        const id = nextId++;
        timers.set(id, { handler, ms });
        return id;
      },
      clearTimeout(handle: unknown) {
        timers.delete(handle as number);
      },
    },
    tick(ms = ROOM_LOAD_MS) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms <= ms) {
          timers.delete(id);
          timer.handler();
        }
      }
    },
    pending() {
      return [...timers.values()].map((t) => t.ms);
    },
  };
}

function makeFakeClock(now = 1_700_000_000_123, label = "9:41 AM") {
  let current = now;
  return {
    clock: {
      now: () => current,
      nowLabel: () => label,
    },
    advance(ms: number) {
      current += ms;
    },
    setLabel(next: string) {
      label = next;
    },
  };
}

function makeFakeUrl(initial = "https://chat.example/app/?foo=1") {
  let href = initial;
  const replaced: string[] = [];
  return {
    port: {
      getHref: () => href,
      replaceHref: (next: string) => {
        href = next;
        replaced.push(next);
      },
    },
    href: () => href,
    replaced,
    set(next: string) {
      href = next;
    },
  };
}

function makeFakeClipboard() {
  const writes: string[] = [];
  return {
    port: {
      writeText(text: string) {
        writes.push(text);
      },
    },
    writes,
  };
}

function harness(seed = buildChatSeed(), options: Record<string, unknown> = {}) {
  const sched = makeFakeScheduler();
  const clock = makeFakeClock();
  const url = makeFakeUrl();
  const clipboard = makeFakeClipboard();
  const store = createChatStore({
    seed,
    ...options,
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: url.port, clipboard: clipboard.port },
  });
  return { store, sched, clock, url, clipboard, seed };
}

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
  assert.equal(seed.searchResults.find((r) => r.id === "search-07")?.roomLabel, "@Maya Chen");
  assert.equal(seed.threads.length, 6);
  const primary = seed.threads.find((t) => t.parentId === "m-design-07")!;
  assert.equal(primary.unread, true);
  assert.equal(primary.count, seed.threadReplies["m-design-07"].length);
  assert.equal(seed.threadCount, 6);
  assert.equal(seed.mentionCount, 2);
  assert.equal(seed.pinnedCount, 3);
  assert.deepEqual(seed.voiceMembers["design-critique"], ["maya", "sofia", "alex"]);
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
  assert.equal(harness(seed, { template: "empty" }).store.getView().activeRoomId, null);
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
  assert.equal(harness(seed, { initialVoice: "daily-standup" }).store.getView().connectedVoiceRoomId, "daily-standup");
  assert.equal(harness(seed, { initialVoice: true }).store.getView().connectedVoiceRoomId, "design-critique");
  assert.equal(harness(seed, { initialRoomId: null }).store.getView().activeRoomId, null);
  assert.equal(harness(seed, { initialRoomId: "general" }).store.getView().activeRoomId, "general");
  assert.equal(harness(seed, { initialToast: "hi" }).store.getView().toastMessage, "hi");
  assert.equal(harness(seed, { initialSearchOpen: true }).store.getView().searchOpen, true);
  assert.equal(harness(seed, { initialThreadOpen: true }).store.getView().threadOpen, true);
  assert.equal(harness(seed, { initialSettingsOpen: true }).store.getView().settingsOpen, true);
  const parentOnly = harness(seed, { initialThreadParentId: "m-design-04" }).store.getView();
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
  const attachment = { id: "att-1", kind: "image" as const, name: "shot.png", meta: "Image · 2 KB" };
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
  assert.equal(emptyStore.getContext().messagesByRoom["design"]?.at(-1)?.text, "still works");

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
  assert.equal(view.threadsView.find((t) => t.parentId === "m-design-07")?.unread, false);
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
  assert.equal(view.threadsView.find((t) => t.parentId === "m-eng-01")?.unread, false);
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
  const parent = store.getContext().messagesByRoom["design"]!.find((m) => m.id === "m-design-07")!;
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
  assert.equal(initialThreads.find((t) => t.parentId === "m-design-07")?.count, 4);

  // sendReply for a thread summary without a parent message synthesizes both.
  store.actions.selectRoom("general");
  store.actions.selectThread("m-general-01");
  const beforeGeneral = store.getView().activeReplies.length;
  clock.setLabel("11:00 AM");
  store.actions.sendReply("m-general-01", "general reply");
  view = store.getView();
  assert.equal(view.activeReplies.length, beforeGeneral + 1);
  const generalParent = store.getContext().messagesByRoom["general"]!.find((m) => m.id === "m-general-01")!;
  assert.equal(generalParent.thread?.count, beforeGeneral + 1);
  assert.equal(generalParent.thread?.lastAt, "11:00 AM");

  // Unknown parent creates a new message + thread summary.
  store.actions.selectThread("brand-new-parent");
  clock.setLabel("11:05 AM");
  const ctxBefore = store.getContext();
  store.actions.sendReply("brand-new-parent", "starting here");
  const ctxAfter = store.getContext();
  assert.equal(ctxAfter.repliesByParent["brand-new-parent"].length, 1);
  const created = ctxAfter.messagesByRoom["general"]!.find((m) => m.id === "brand-new-parent")!;
  assert.equal(created.text, "Thread started from the gallery");
  assert.equal(created.authorId, "alex");
  assert.equal(created.thread?.count, 1);
  assert.equal(created.thread?.lastAt, "11:05 AM");
  const newSummary = ctxAfter.threads.find((t) => t.parentId === "brand-new-parent")!;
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
  assert.deepEqual(reactionOf("m-design-06", "🎯"), { emoji: "🎯", count: 3, mine: true });
  // Toggle again decrements and clears mine.
  store.actions.toggleReaction("m-design-06", "🎯");
  assert.deepEqual(reactionOf("m-design-06", "🎯"), { emoji: "🎯", count: 2, mine: false });
  // Existing mine reaction decrements; count remains positive.
  store.actions.toggleReaction("m-design-06", "👍");
  assert.deepEqual(reactionOf("m-design-06", "👍"), { emoji: "👍", count: 2, mine: false });
  store.actions.toggleReaction("m-design-06", "👍");
  assert.deepEqual(reactionOf("m-design-06", "👍"), { emoji: "👍", count: 3, mine: true });
  // New emoji adds; toggle removes at zero.
  store.actions.toggleReaction("m-design-06", "🔥");
  assert.deepEqual(reactionOf("m-design-06", "🔥"), { emoji: "🔥", count: 1, mine: true });
  store.actions.toggleReaction("m-design-06", "🔥");
  assert.equal(reactionOf("m-design-06", "🔥"), undefined);

  // Reply reactions use the same rules and do not touch message store.
  const reply = store.getContext().repliesByParent["m-design-07"]![0]!;
  const msgBefore = JSON.stringify(store.getContext().messagesByRoom["design"]);
  store.actions.toggleReaction(reply.id, "✅");
  const replyNow = store.getContext().repliesByParent["m-design-07"]![0]!;
  assert.deepEqual(replyNow.reactions, [{ emoji: "✅", count: 1, mine: true }]);
  assert.equal(JSON.stringify(store.getContext().messagesByRoom["design"]), msgBefore);
  store.actions.toggleReaction(reply.id, "✅");
  assert.deepEqual(store.getContext().repliesByParent["m-design-07"]![0]!.reactions, []);

  // Unknown id is a no-op.
  const eventsBefore = store.getEvents().length;
  store.actions.toggleReaction("nope", "👍");
  assert.equal(store.getEvents().length, eventsBefore);
});

test("search state, result jump pending/prefetch/current/missing", () => {
  resetRoomPrefetchCache();
  const { store, sched } = harness();
  const seed = buildChatSeed();
  const resultEng = seed.searchResults.find((r) => r.id === "search-03")!;
  const resultDesign = seed.searchResults.find((r) => r.id === "search-01")!;
  const resultVoice = { ...resultEng, id: "search-v", roomId: "daily-standup", roomLabel: "#daily-standup", authorId: "jonas" };

  // Search open/set/mentions/close.
  store.actions.setSearchQuery("palette");
  store.actions.setSearchScope("files");
  assert.equal(store.getView().searchQuery, "palette");
  assert.equal(store.getView().searchScope, "files");
  store.actions.openSearch();
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.getView().searchQuery, "design tokens");
  assert.equal(store.getView().searchScope, "all");
  store.actions.closeSearch();
  assert.equal(store.getView().searchOpen, false);
  store.actions.openMentions();
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.getView().searchQuery, "");
  assert.equal(store.getView().searchScope, "messages");

  // Pending jump: search/thread close immediately, room commits on timer with toast.
  store.actions.openSearch();
  store.actions.openThread("m-design-07");
  store.actions.selectSearchResult(resultEng);
  let view = store.getView();
  assert.equal(view.searchOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.pendingRoomId, "engineering");
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.toastMessage, null);
  assert.deepEqual(sched.pending(), [ROOM_LOAD_MS]);
  sched.tick();
  view = store.getView();
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.replyTarget, null);
  assert.equal(view.toastMessage, "Jumped to #engineering · Jonas Berg");

  // Same active room jumps immediately with no loader.
  store.actions.openSearch();
  store.actions.selectSearchResult(resultEng);
  view = store.getView();
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.threadOpen, false);
  assert.equal(view.toastMessage, "Jumped to #engineering · Jonas Berg");
  assert.equal(sched.pending().length, 0);

  // Prefetched jumps immediately and closes sidebar.
  markRoomPrefetched("design");
  store.actions.openSidebar();
  store.actions.openSearch();
  store.actions.selectSearchResult(resultDesign);
  view = store.getView();
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.toastMessage, "Jumped to #design · Maya Chen");
  assert.equal(sched.pending().length, 0);

  // Voice target connects voice on commit.
  store.actions.selectSearchResult(resultVoice);
  sched.tick();
  view = store.getView();
  assert.equal(view.activeRoomId, "daily-standup");
  assert.equal(view.connectedVoiceRoomId, "daily-standup");
  assert.equal(view.inVoice, true);

  // Missing target closes overlays, leaves toast and timer alone.
  store.actions.openSearch();
  store.actions.openThread("m-design-07");
  store.dispatch({
    type: "room/searchResult",
    result: { id: "x", roomId: "missing", roomLabel: "#missing", authorId: "alex", text: "", time: "" },
  });
  view = store.getView();
  assert.equal(view.searchOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.activeRoomId, "daily-standup");
  assert.equal(view.toastMessage, "Jumped to #daily-standup · Jonas Berg");
  resetRoomPrefetchCache();
});

test("topic/notify overrides, copy link, leave channel", () => {
  const { store, url, clipboard } = harness();
  assert.equal(store.getView().activeRoom?.topic, "Design system, critique, and interface craft");
  store.actions.saveRoomTopic("Fresh topic");
  let view = store.getView();
  assert.equal(view.activeRoom?.topic, "Fresh topic");
  assert.equal(view.roomOverrides.design?.topic, "Fresh topic");
  assert.equal(view.toastMessage, "Channel topic updated");
  store.actions.saveRoomTopic("");
  view = store.getView();
  assert.equal(view.activeRoom?.topic, "");
  assert.equal(view.toastMessage, "Channel topic cleared");

  store.actions.setRoomNotify("mentions");
  view = store.getView();
  assert.equal(view.activeRoomNotify, "mentions");
  assert.equal(view.toastMessage, "Notifications set to mentions");
  store.actions.setRoomNotify("none");
  view = store.getView();
  assert.equal(view.activeRoomNotify, "none");
  assert.equal(view.activeRoom?.muted, true);
  store.actions.setRoomNotify("all");
  assert.equal(store.getView().activeRoomNotify, "all");
  assert.equal(store.getView().activeRoom?.muted, false);

  // Muted seed room defaults to none until overridden.
  markRoomPrefetched("backend");
  store.actions.selectRoom("backend");
  resetRoomPrefetchCache();
  assert.equal(store.getView().activeRoomNotify, "none");
  store.actions.setRoomNotify("mentions");
  assert.equal(store.getView().activeRoomNotify, "mentions");

  // copyChannelLink builds origin+pathname#room and writes clipboard.
  markRoomPrefetched("design");
  store.actions.selectRoom("design");
  resetRoomPrefetchCache();
  url.set("https://chat.example/app/room?foo=1");
  store.actions.copyChannelLink();
  assert.deepEqual(clipboard.writes, ["https://chat.example/app/room#design"]);
  assert.equal(store.getView().toastMessage, "Link copied to clipboard");

  // Clipboard/URL failure is swallowed, but toast still reports copied.
  const noUrl = createChatStore({
    seed: buildChatSeed(),
    ports: {
      clipboard: {
        writeText: () => {
          throw new Error("denied");
        },
      },
    },
  });
  noUrl.actions.copyChannelLink();
  assert.equal(noUrl.getView().toastMessage, "Link copied to clipboard");

  // leaveChannel sets non-DM and DM toast, closes details.
  store.actions.toggleDetails();
  assert.equal(store.getView().detailsOpen, true);
  store.actions.leaveChannel();
  assert.equal(store.getView().detailsOpen, false);
  assert.equal(store.getView().toastMessage, "Left #design — preview only");
  markRoomPrefetched("dm-maya");
  store.actions.selectRoom("dm-maya");
  resetRoomPrefetchCache();
  store.actions.leaveChannel();
  assert.equal(store.getView().toastMessage, "Conversation closed — preview only");

  // No active room: actions are no-ops.
  const empty = harness(buildChatSeed(), { template: "empty" });
  empty.store.actions.saveRoomTopic("x");
  empty.store.actions.setRoomNotify("none");
  empty.store.actions.copyChannelLink();
  empty.store.actions.leaveChannel();
  assert.equal(empty.store.getView().toastMessage, null);
  assert.equal(empty.store.getView().roomOverrides.design, undefined);
  assert.deepEqual(empty.clipboard.writes, []);
});

test("mic, deafen, voice connect/leave, voice selector state", () => {
  const { store, sched } = harness();
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, true);
  assert.equal(store.getView().toastMessage, "Microphone muted");
  let participants = store.getView().voiceParticipants["design-critique"];
  assert.deepEqual(participants.map((p) => p.user.id), ["maya", "sofia", "alex"]);
  assert.equal(participants.find((p) => p.user.id === "alex")?.muted, true);
  assert.equal(participants.find((p) => p.user.id === "maya")?.muted, false);
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, false);
  assert.equal(store.getView().toastMessage, "Microphone on");
  participants = store.getView().voiceParticipants["design-critique"];
  assert.equal(participants.find((p) => p.user.id === "alex")?.muted, false);

  store.actions.toggleDeafen();
  assert.equal(store.getView().deafened, true);
  assert.equal(store.getView().toastMessage, "Audio deafened");
  store.actions.toggleDeafen();
  assert.equal(store.getView().deafened, false);
  assert.equal(store.getView().toastMessage, "Audio restored");

  // Connect via room select, then leave -> active room resets to design.
  store.actions.selectRoom("daily-standup");
  sched.tick();
  let view = store.getView();
  assert.equal(view.connectedVoiceRoomId, "daily-standup");
  assert.equal(view.connectedVoiceRoom?.id, "daily-standup");
  assert.equal(view.inVoice, true);
  assert.equal(view.voiceMessages.length, store.getContext().messagesByRoom["daily-standup"]?.length ?? 0);
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.connectedVoiceRoomId, null);
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.inVoice, false);
  assert.equal(view.toastMessage, "Left the voice room");

  // leaveVoice cancels pending load; if not viewing connected room, active stays.
  store.actions.selectRoom("daily-standup");
  sched.tick();
  markRoomPrefetched("design");
  store.actions.selectRoom("design");
  resetRoomPrefetchCache();
  assert.equal(store.getView().activeRoomId, "design");
  assert.equal(store.getView().connectedVoiceRoomId, "daily-standup");
  store.actions.selectRoom("critique");
  assert.equal(store.getView().pendingRoomId, "critique");
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.roomLoadTimer, null);
  assert.equal(sched.pending().length, 0);
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.connectedVoiceRoomId, null);

  // Leave voice with no connection still toasts and cancels pending.
  store.actions.selectRoom("engineering");
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.toastMessage, "Left the voice room");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeRoomId, "design");
});

test("settings URL sync, deep link, profile save, signout/toast", () => {
  const url = makeFakeUrl("https://chat.example/app/?settings=members&foo=1");
  const sched = makeFakeScheduler();
  const clock = makeFakeClock();
  const store = createChatStore({
    seed: buildChatSeed(),
    initialSearchOpen: true,
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: url.port, clipboard: makeFakeClipboard().port },
  });
  // Initial deep-link opens settings, sets section, closes search.
  let view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "members");
  assert.equal(view.searchOpen, false);
  assert.equal(url.replaced.length, 0);

  // openSettings updates URL + closes search.
  store.actions.openSearch();
  store.actions.openSettings("appearance");
  view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "appearance");
  assert.equal(view.searchOpen, false);
  assert.equal(url.href(), "https://chat.example/app/?settings=appearance&foo=1");

  // Invalid/omitted section falls back to default.
  store.actions.openSettings();
  assert.equal(store.getView().settingsSection, "account");
  store.actions.openSettings("bogus" as never);
  assert.equal(store.getView().settingsSection, "account");

  // syncSettingsSection updates section + URL even while closed? (keeps open state)
  store.actions.syncSettingsSection("privacy");
  assert.equal(store.getView().settingsSection, "privacy");
  assert.equal(url.href(), "https://chat.example/app/?settings=privacy&foo=1");

  // closeSettings removes only the settings param; repeated close doesn't write.
  store.actions.closeSettings();
  assert.equal(store.getView().settingsOpen, false);
  assert.equal(url.href(), "https://chat.example/app/?foo=1");
  const writes = url.replaced.length;
  store.actions.closeSettings();
  assert.equal(url.replaced.length, writes);

  // Popstate-style sync (non-initial) opens settings and keeps search state.
  store.actions.openSearch();
  url.set("https://chat.example/app/?settings=audit&foo=1");
  store.actions.syncSettingsFromUrl();
  view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "audit");
  assert.equal(view.searchOpen, true);

  // Template (non-live) never touches URL or initial deep link.
  const tplUrl = makeFakeUrl("https://chat.example/app/?settings=audit");
  const tpl = createChatStore({
    seed: buildChatSeed(),
    template: "chat",
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: tplUrl.port },
  });
  assert.equal(tpl.getView().settingsOpen, false);
  assert.equal(tpl.getView().settingsSection, "account");
  tpl.actions.openSettings("account");
  tpl.actions.syncSettingsSection("general");
  tpl.actions.closeSettings();
  assert.equal(tplUrl.replaced.length, 0);
  tpl.dispose();

  // Live + invalid query does nothing.
  const invalidUrl = makeFakeUrl("https://chat.example/app/?settings=bogus");
  const invalid = createChatStore({
    seed: buildChatSeed(),
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: invalidUrl.port },
  });
  assert.equal(invalid.getView().settingsOpen, false);
  assert.equal(invalid.getView().settingsSection, "account");

  // URL port absent/null is safe.
  const nullUrl = createChatStore({
    seed: buildChatSeed(),
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: { getHref: () => null, replaceHref: () => { throw new Error("nope"); } } },
  });
  nullUrl.actions.openSettings("account");
  nullUrl.actions.closeSettings();
  assert.equal(nullUrl.getView().settingsOpen, false);

  // Profile save updates users + view; seed input stays isolated.
  const originalName = buildChatSeed().users.alex.name;
  store.actions.openSettings("account");
  store.actions.saveSettings("Alex Updated");
  view = store.getView();
  assert.equal(view.currentUser.name, "Alex Updated");
  assert.equal(view.usersView.alex.name, "Alex Updated");
  assert.equal(store.getContext().users.alex.name, "Alex Updated");
  assert.equal(store.getContext().seed.currentUser.name, originalName);
  assert.equal(view.toastMessage, "Profile saved");

  // signOut closes settings, removes URL param, sets toast.
  store.actions.signOut();
  view = store.getView();
  assert.equal(view.settingsOpen, false);
  assert.equal(view.toastMessage, "Signed out — demo only");
  assert.equal(new URL(url.href()).searchParams.has("settings"), false);

  // Toast helpers.
  store.actions.toastFromSettings("Saved from dialog");
  assert.equal(store.getView().toastMessage, "Saved from dialog");
  store.actions.setToast("Another");
  assert.equal(store.getView().toastMessage, "Another");
  store.actions.dismissToast();
  assert.equal(store.getView().toastMessage, null);
  store.actions.setToast("Again");
  store.actions.clearToast();
  assert.equal(store.getView().toastMessage, null);
});

test("sidebar + search + keyboard shortcuts", () => {
  const { store } = harness();
  store.actions.openSidebar();
  assert.equal(store.getView().sidebarOpen, true);
  store.actions.threadsFromSidebar();
  let view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.threadOpen, true);
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.detailsOpen, false);

  store.actions.openSidebar();
  store.actions.mentionsFromSidebar();
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.searchOpen, true);
  assert.equal(view.searchQuery, "");
  assert.equal(view.searchScope, "messages");

  store.actions.openSidebar();
  store.actions.searchFromSidebar();
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.searchOpen, true);
  assert.equal(view.searchQuery, "design tokens");
  assert.equal(view.searchScope, "all");

  store.actions.openSidebar();
  store.actions.settingsFromSidebar("permissions");
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "permissions");
  assert.equal(view.searchOpen, false);

  store.actions.openSidebar();
  store.actions.closeSidebar();
  assert.equal(store.getView().sidebarOpen, false);

  // Keyboard: Escape priority + Ctrl/Cmd+K (live only).
  store.actions.closeSettings();
  store.actions.openSidebar();
  store.actions.openSearch();
  assert.equal(store.handleKeyDown("Escape"), false);
  assert.equal(store.getView().sidebarOpen, false);
  assert.equal(store.getView().searchOpen, true);
  store.handleKeyDown("Escape");
  assert.equal(store.getView().searchOpen, false);

  // Settings owns Escape (does not close via store key handler).
  store.actions.openSettings("account");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().settingsOpen, true);
  store.actions.closeSettings();

  store.actions.openThread("m-design-07");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().threadOpen, false);
  store.actions.toggleDetails();
  store.handleKeyDown("Escape");
  assert.equal(store.getView().detailsOpen, false);
  store.actions.setReply("m-design-01");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().replyTarget, null);

  assert.equal(store.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.handleKeyDown("K", { ctrlKey: true }), true);
  assert.equal(store.getView().searchOpen, false);

  // Cmd+K does not open search while settings is open, but still prevents default.
  store.actions.openSettings("account");
  assert.equal(store.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(store.getView().searchOpen, false);

  // Template previews ignore keyboard shortcuts.
  const tpl = harness(buildChatSeed(), { template: "chat" }).store;
  assert.equal(tpl.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(tpl.getView().searchOpen, false);
  tpl.handleKeyDown("Escape");
  assert.equal(tpl.getView().sidebarOpen, false);
});

test("workspace switch + nav warm + events/subscribe", () => {
  const { store } = harness();
  const seen: string[] = [];
  const unsubscribe = store.subscribe((_ctx, event) => seen.push(event?.type ?? "init"));
  const events: string[] = [];
  const offEvent = store.onEvent((event) => events.push(event.type));
  store.actions.selectWorkspace("atlas");
  const view = store.getView();
  assert.equal(view.activeWorkspaceId, "atlas");
  assert.equal(view.activeWorkspaceName, "Atlas");
  assert.equal(view.toastMessage, "Switched to Atlas");
  store.actions.selectWorkspace("unknown");
  assert.equal(store.getView().activeWorkspaceId, "unknown");
  assert.equal(store.getView().activeWorkspaceName, "Chat");
  assert.equal(store.getView().toastMessage, "Switched to Atlas");
  store.actions.warmNav();
  assert.equal(store.getView().navWarm, true);
  assert.deepEqual(seen.slice(-3), ["room/workspaceSelect", "room/workspaceSelect", "nav/warm"]);
  assert.deepEqual(events.slice(-3), ["room/workspaceSelect", "room/workspaceSelect", "nav/warm"]);
  unsubscribe();
  offEvent();
  store.actions.clearToast();
  assert.equal(seen.length, 3);
  assert.equal(events.length, 3);
  assert.equal(store.getEvents().length, 4);
  store.dispose();
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, false);
});

test("selectors active lists + immutability + seed overrides", () => {
  const { store } = harness();
  const view = store.getView();
  assert.equal(view.meId, "alex");
  assert.equal(view.designRoom?.id, "design");
  assert.equal(view.firstVoiceRoom?.id, "design-critique");
  assert.equal(view.mayaDmRoom?.id, "dm-maya");
  assert.equal(view.activeWorkspaceName, "Chat");
  assert.equal(view.activeRoom?.id, "design");
  assert.deepEqual(view.activeRoomMembers.map((u) => u.id), ["alex", "maya", "sofia", "theo", "priya", "ines"]);
  assert.equal(view.currentUser.name, "Alex Kim");
  assert.equal(Object.keys(view.usersView).length, 12);
  assert.equal(view.connectedVoiceRoom, null);
  assert.equal(view.connectedVoiceRoomId, null);
  assert.equal(view.inVoice, false);
  assert.deepEqual(view.recentRooms.map((r) => r.id), ["design", "general", "engineering", "dm-maya"]);
  assert.equal(view.threadsView.length, 6);
  assert.equal(view.threadsView.find((t) => t.parentId === "m-design-07")?.unread, true);
  assert.equal(view.activeMessages.length > 0, true);
  assert.equal(view.voiceMessages.length, 0);
  assert.equal(view.activeParentMessage, null);
  assert.deepEqual(view.activeReplies, []);
  assert.equal(view.voiceParticipants["design-critique"]?.length, 3);
  assert.equal(view.voiceMemberIds, view.SEED.voiceMembers);
  assert.deepEqual(store.select((ctx) => ctx.activeRoomId), "design");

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
  assert.equal(fresh.voiceParticipants["design-critique"]?.[0]?.user.name, "Maya Chen");
  assert.equal(store.getContext().seed.users.alex.name, "Alex Kim");
  assert.equal(store.getContext().messagesByRoom.design![0]!.text.startsWith("Morning."), true);
  assert.equal(store.getContext().threads[0]!.count !== 999, true);

  // Active DM member list fallback [me, peer].
  markRoomPrefetched("dm-maya");
  store.actions.selectRoom("dm-maya");
  resetRoomPrefetchCache();
  assert.deepEqual(store.getView().activeRoomMembers.map((u) => u.id), ["alex", "maya"]);

  // Active thread view exposes parent + replies.
  store.actions.selectThread("m-eng-01");
  const threadView = store.getView();
  assert.equal(threadView.activeParentMessage?.id, "m-eng-01");
  assert.equal(threadView.activeReplies.length, 6);
  assert.equal(threadView.activeRoomId, "engineering");
  assert.equal(threadView.activeMessages.some((m) => m.id === "m-eng-01"), true);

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
  assert.equal(overriddenStore.getContext().seed.roomOverrides?.design?.topic, "Seed topic");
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

function assertSameRefs<T extends object>(before: T, after: T, keys: readonly string[]) {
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
  assert.deepEqual(changedKeys(before, after), ["messagesStore", "activeMessages"]);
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
  assert.equal(store.getContext().messagesByRoom.design!.at(-1)?.text, "hello from test");
});

function assertNotStable<T extends object>(before: T, after: T, keys: readonly string[]) {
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
  for (const key of ["activeThreadParentId", "activeParentMessage", "activeReplies", "threadOpen"]) {
    assert.equal(keys.includes(key as keyof typeof before), true, `changed ${key}`);
  }
  assert.equal(keys.includes("usersView"), false);
  assert.equal(keys.includes("activeMessages"), false);
});

test("profile save updates only user-dependent slices plus toast", () => {
  const { store } = harness();
  const before = store.getView();

  store.actions.saveSettings("Alex Renamed");

  const after = store.getView();
  assert.deepEqual(
    changedKeys(before, after),
    ["toastMessage", "usersStore", "usersView", "currentUser", "activeRoomMembers", "voiceParticipants"],
  );
  assert.equal(after.currentUser.name, "Alex Renamed");
  assert.equal(after.usersView.alex?.name, "Alex Renamed");
  assert.equal(
    after.voiceParticipants["design-critique"]?.find((p) => p.user.id === "alex")?.user.name,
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
      { id: "chat", name: "Chat", initials: "C", tone: "accent", role: "owner", memberCount: 13 },
      { id: "studio", name: "Studio", initials: "S", tone: "success", role: "owner", memberCount: 13 },
    ],
  });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "studio",
    resetSession: true,
    rooms: [{ id: "studio-general", name: "general", kind: "text", topic: "Studio-wide" }],
  });

  let view = store.getView();
  assert.deepEqual(view.workspaceList.map((workspace) => workspace.id), ["chat", "studio"]);
  assert.equal(view.activeWorkspaceId, "studio");
  assert.equal(view.activeWorkspaceName, "Studio");
  assert.deepEqual(view.roomList.map((room) => room.id), ["studio-general"]);
  assert.deepEqual(store.getContext().seed.categories.map((category) => category.label), ["Channels"]);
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
  assert.deepEqual(view.roomList.map((room) => room.id), ["general", "design-review", "dm-maya"]);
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
  store.dispatch({ type: "workspaces/hydrateFromRemote", activeWorkspaceId: "studio", workspaces });
  store.dispatch({
    type: "rooms/replaceActive",
    workspaceId: "studio",
    resetSession: true,
    activeRoomId: "studio-backend",
    rooms: [
      { id: "studio-general", name: "general", kind: "text", topic: "Studio-wide" },
      { id: "studio-backend", name: "backend", kind: "text" },
    ],
  });
  // Explicit history-backed room wins over alphabetical/general default.
  assert.equal(store.getView().activeRoomId, "studio-backend");

  // Returning to chat with reset picks the explicit preferred room.
  store.dispatch({ type: "workspaces/hydrateFromRemote", activeWorkspaceId: "chat", workspaces });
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
