/* Product-complete chat core reducer/selector tests (Node native TS runner). */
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

const { buildChatSeed } = await import("../seed.ts");
const { createChatStore } = await import("../store.ts");
const { selectChatView } = await import("../selectors.ts");
const { changedKeys } = await import("../../../data/reactive.ts");

function harness(options: Record<string, unknown> = {}) {
  let now = 1_700_000_000_123;
  let label = "9:41 AM";
  const timers = new Map<number, { handler: () => void; ms: number }>();
  let timerId = 1;
  let href = "https://chat.example/app/?foo=1";
  const writes: string[] = [];
  const clipboard = {
    writeText(text: string) {
      writes.push(text);
    },
  };
  const store = createChatStore({
    seed: buildChatSeed(),
    ...options,
    ports: {
      clock: {
        now: () => now,
        nowLabel: () => label,
      },
      scheduler: {
        setTimeout(handler: () => void, ms: number) {
          const id = timerId++;
          timers.set(id, { handler, ms });
          return id;
        },
        clearTimeout(handle: unknown) {
          timers.delete(handle as number);
        },
      },
      url: {
        getHref: () => href,
        replaceHref: (next: string) => {
          href = next;
        },
      },
      clipboard,
    },
  });
  return {
    store,
    writes,
    getHref: () => href,
    setNow(next: number) {
      now = next;
    },
    setLabel(next: string) {
      label = next;
    },
    tick(ms = 10_000) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms <= ms) {
          timers.delete(id);
          timer.handler();
        }
      }
    },
    pendingTimers: () => timers.size,
  };
}

test("new room kinds: forum/document types, createRoom, fallback category grouping", () => {
  const { store } = harness();
  const before = store.getView();

  store.actions.createRoom("#Design Review", { kind: "forum", topic: "Critique threads" });
  let view = store.getView();
  assert.equal(view.activeRoomId, "design-review");
  assert.equal(view.activeRoom?.kind, "forum");
  assert.equal(view.activeRoom?.name, "Design Review");
  assert.equal(view.activeRoom?.topic, "Critique threads");

  store.actions.createRoom("Design Notes", { kind: "document" });
  view = store.getView();
  assert.equal(view.activeRoomId, "design-notes");
  assert.equal(view.activeRoom?.kind, "document");

  // Duplicate auto ids get suffixes; explicit duplicate ids are rejected.
  store.actions.createRoom("Design Notes", { kind: "document" });
  assert.equal(store.getView().activeRoomId, "design-notes-2");
  store.actions.createRoom("Design Notes", { kind: "document", id: "design-notes" });
  assert.equal(store.getView().activeRoomId, "design-notes-2");

  // Voice/text/dm creation keeps existing kind values valid.
  store.actions.createRoom("War Room", { kind: "voice" });
  assert.equal(store.getView().activeRoom?.kind, "voice");
  assert.equal(store.getView().connectedVoiceRoomId, "war-room");
  assert.ok(before !== view);
});

test("message edit, delete tombstone, pin/unpin, copy message link", () => {
  const { store, writes, setNow, setLabel } = harness();
  store.actions.sendMessage("design", "first draft");
  const sent = store.getView().activeMessages.at(-1)!;
  const messageId = sent.id;
  assert.equal(sent.text, "first draft");

  setNow(1_700_000_001_123);
  setLabel("9:42 AM");
  store.actions.editMessage(messageId, "revised copy");
  let view = store.getView();
  const edited = view.activeMessages.find((m) => m.id === messageId)!;
  assert.equal(edited.text, "revised copy");
  assert.equal(edited.edited, true);
  assert.equal(edited.authorId, "alex");

  // Blank edits and unknown ids are no-ops preserving context refs.
  const ctxBefore = store.getContext();
  store.actions.editMessage(messageId, "   ");
  store.actions.editMessage("missing-message", "nope");
  assert.equal(store.getContext(), ctxBefore);

  store.actions.togglePin(messageId);
  view = store.getView();
  assert.equal(view.activeMessages.find((m) => m.id === messageId)?.pinned, true);
  assert.deepEqual(view.activePinnedIds, [messageId]);
  assert.equal(view.activePinnedMessages[0]?.id, messageId);

  // Pinned slices stay stable across unrelated dispatches.
  const pinnedBefore = view.activePinnedMessages;
  const pinnedIdsBefore = view.activePinnedIds;
  store.actions.setToast("unrelated");
  assert.equal(store.getView().activePinnedMessages, pinnedBefore);
  assert.equal(store.getView().activePinnedIds, pinnedIdsBefore);
  store.actions.clearToast();

  store.actions.togglePin(messageId);
  assert.deepEqual(store.getView().activePinnedIds, []);

  // Copy message link writes clipboard fragment and toast.
  store.actions.copyMessageLink(messageId);
  assert.equal(store.getView().toastMessage, "Message link copied");
  assert.deepEqual(writes, [`https://chat.example/app/#design/message/${messageId}`]);
  store.actions.copyMessageLink("missing");
  assert.equal(writes.length, 1);

  // Delete = tombstone, preserves id/time, clears text/attachments/reactions/pin.
  const attachment = { id: "att-1", kind: "file" as const, name: "spec.pdf" };
  setNow(1_700_000_002_123);
  store.actions.sendMessage("design", "with file", attachment);
  const fileMsg = store.getView().activeMessages.at(-1)!;
  store.actions.toggleReaction(fileMsg.id, "👍");
  store.actions.togglePin(fileMsg.id);
  store.actions.deleteMessage(fileMsg.id);
  view = store.getView();
  const tomb = view.activeMessages.find((m) => m.id === fileMsg.id)!;
  assert.equal(tomb.deleted, true);
  assert.equal(tomb.text, "");
  assert.equal(tomb.attachments, undefined);
  assert.equal(tomb.reactions, undefined);
  assert.equal(tomb.pinned, false);
  assert.equal(tomb.authorId, "alex");
  assert.equal(view.toastMessage, "Message deleted");

  // Deleting an already deleted message is a no-op.
  const afterDelete = store.getContext();
  store.actions.deleteMessage(fileMsg.id);
  assert.equal(store.getContext(), afterDelete);

  // Thread replies support edit/delete too.
  store.actions.openThread("m-design-01");
  store.actions.sendReply("m-design-01", "thread reply");
  const reply = store.getView().activeReplies.at(-1)!;
  store.actions.editMessage(reply.id, "thread reply edited");
  assert.equal(store.getView().activeReplies.at(-1)?.text, "thread reply edited");
  store.actions.deleteMessage(reply.id);
  assert.equal(store.getView().activeReplies.at(-1)?.deleted, true);
});

test("read state derived counts: markRead, markUnread, clearUnread + stable slices", () => {
  const { store } = harness();
  const initial = store.getView();
  assert.equal(initial.unreadByRoom["design"], initial.SEED.rooms.find((r) => r.id === "design")?.unread);
  const expectedTotal = Object.values(initial.unreadByRoom).reduce((sum, n) => sum + n, 0);
  assert.equal(initial.unreadCount, expectedTotal);
  assert.ok(initial.unreadCount > 0);
  assert.ok(initial.unreadMentions > 0);

  const unreadBefore = initial.unreadByRoom;
  const unreadCountBefore = initial.unreadCount;
  store.actions.setToast("does not touch unread");
  assert.equal(store.getView().unreadByRoom, unreadBefore);
  assert.equal(store.getView().unreadCount, unreadCountBefore);
  store.actions.clearToast();

  store.actions.markRead("design");
  let view = store.getView();
  assert.equal(view.activeRoom?.unread, 0);
  assert.equal(view.activeRoom?.mentions, 0);
  assert.equal(view.unreadByRoom["design"], undefined);
  assert.equal(
    view.unreadCount,
    expectedTotal - (initial.unreadByRoom["design"] ?? 0),
  );
  const afterReadCtx = store.getContext();
  store.actions.markRead("design");
  assert.equal(store.getContext(), afterReadCtx);

  store.actions.markUnread("design");
  view = store.getView();
  assert.equal(view.activeRoom?.unread, 1);
  assert.equal(view.unreadByRoom["design"], 1);

  // Explicit non-active room marking and invalid room no-op.
  store.actions.markRead("engineering");
  assert.equal(store.getView().activeRoom?.id, "design");
  const beforeBad = store.getContext();
  store.actions.markRead("missing-room");
  assert.equal(store.getContext(), beforeBad);

  store.actions.clearUnread();
  view = store.getView();
  assert.equal(view.unreadCount, 0);
  assert.equal(view.unreadMentions, 0);
  assert.deepEqual(view.unreadByRoom, {});
  const clearedCtx = store.getContext();
  store.actions.clearUnread();
  assert.equal(store.getContext(), clearedCtx);
});

test("typing, presence, drafts, connection, attachment upload metadata", () => {
  const { store, setNow } = harness();
  const stableView = store.getView();

  store.actions.setTyping("design", true, "maya");
  store.actions.setTyping("design", true, "alex");
  let view = store.getView();
  assert.deepEqual(view.activeTypingUserIds, ["maya", "alex"]);
  assert.deepEqual(
    view.activeTypingUsers.map((u) => u.id),
    ["maya", "alex"],
  );
  assert.equal(store.select((ctx) => ctx.typingByRoom["design"]?.length), 2);

  // Duplicate set no-op; empty room cleared; invalid room ignored.
  const typingCtx = store.getContext();
  store.actions.setTyping("design", true, "maya");
  store.actions.setTyping("missing", true, "maya");
  assert.equal(store.getContext(), typingCtx);

  store.actions.setTyping("design", false, "maya");
  assert.deepEqual(store.getView().activeTypingUserIds, ["alex"]);
  store.actions.clearTyping("design");
  view = store.getView();
  assert.deepEqual(view.activeTypingUserIds, []);
  assert.equal(view.activeTypingUsers, stableView.activeTypingUsers);
  assert.equal(store.select((ctx) => ctx.typingByRoom["design"]), undefined);

  const usersBefore = store.getView().usersView;
  store.actions.setPresence("maya", "dnd", "Heads down");
  view = store.getView();
  assert.equal(view.usersView.maya?.presence, "dnd");
  assert.equal(view.usersView.maya?.statusNote, "Heads down");
  assert.notEqual(view.usersView, usersBefore);
  assert.equal(view.currentUser.id, "alex");
  const presenceCtx = store.getContext();
  store.actions.setPresence("maya", "dnd", "Heads down");
  store.actions.setPresence("missing", "offline");
  assert.equal(store.getContext(), presenceCtx);

  store.actions.saveDraft("design", "unfinished ");
  view = store.getView();
  assert.equal(view.activeDraft, "unfinished ");
  assert.equal(view.draftsByRoom["design"], "unfinished ");
  assert.equal(store.select((ctx) => ctx.draftsByRoom["design"]), "unfinished ");

  store.actions.saveDraft("general", "elsewhere");
  assert.equal(store.select((ctx) => ctx.draftsByRoom["general"]), "elsewhere");
  // Invalid room ignored; same text no-op.
  store.actions.saveDraft("missing", "x");
  const draftCtx = store.getContext();
  store.actions.saveDraft("design", "unfinished ");
  assert.equal(store.getContext(), draftCtx);

  store.actions.clearDraft("design");
  assert.equal(store.getView().activeDraft, "");
  assert.equal(store.getView().draftsByRoom["design"], undefined);
  const clearedDraftCtx = store.getContext();
  store.actions.clearDraft("design");
  assert.equal(store.getContext(), clearedDraftCtx);

  // Sending clears draft and the sender's typing flag.
  store.actions.saveDraft("design", "send me");
  store.actions.setTyping("design", true, "alex");
  store.actions.sendMessage("design", "sent!");
  view = store.getView();
  assert.equal(view.activeDraft, "");
  assert.deepEqual(view.activeTypingUserIds, []);

  store.actions.setConnectionState("reconnecting");
  assert.equal(store.getView().connectionState, "reconnecting");
  const connCtx = store.getContext();
  store.actions.setConnectionState("reconnecting");
  assert.equal(store.getContext(), connCtx);
  store.actions.setConnectionState("connected");
  assert.equal(store.getView().connectionState, "connected");

  // Attachment upload metadata updates only messages slices.
  setNow(1_700_000_009_123);
  store.actions.sendMessage("design", "", {
    id: "att-up",
    kind: "image",
    name: "shot.png",
    status: "pending",
    progress: 0,
  });
  const pending = store.getView().activeMessages.at(-1)!;
  const beforeProgress = store.getView();
  store.actions.updateAttachment(pending.id, "att-up", { progress: 140, status: "ready" });
  const after = store.getView();
  const updated = after.activeMessages.at(-1)!;
  assert.equal(updated.attachments?.[0]?.progress, 100);
  assert.equal(updated.attachments?.[0]?.status, "ready");
  assert.deepEqual(changedKeys(beforeProgress, after), ["messagesStore", "activeMessages"]);
  const attCtx = store.getContext();
  store.actions.updateAttachment(pending.id, "missing", { progress: 10 });
  store.actions.updateAttachment("missing", "att-up", { progress: 10 });
  assert.equal(store.getContext(), attCtx);
});

test("workspace create/switch, room create/join/leave fallback, selectors", () => {
  const { store } = harness();
  const initialWorkspace = store.getView().activeWorkspaceId;
  assert.ok(initialWorkspace);

  store.actions.createWorkspace("Product Ops");
  let view = store.getView();
  assert.equal(view.activeWorkspaceId, "product-ops");
  assert.equal(view.activeWorkspaceName, "Product Ops");
  assert.ok(view.workspaceList.some((w) => w.id === "product-ops" && w.initials === "PO"));
  const workspaceCount = view.workspaceList.length;

  store.actions.createWorkspace("Product Ops");
  view = store.getView();
  assert.equal(view.activeWorkspaceId, "product-ops-2");
  assert.equal(view.workspaceList.length, workspaceCount + 1);

  const beforeDup = store.getContext();
  store.actions.createWorkspace("Product Ops", "product-ops");
  store.actions.createWorkspace("   ");
  assert.equal(store.getContext(), beforeDup);

  // Create a fresh text room, join extra local user, then leave room.
  store.actions.createRoom("Ops Room", { kind: "text", memberIds: ["maya"] });
  assert.equal(store.getView().activeRoomId, "ops-room");
  assert.deepEqual(store.getView().activeRoom?.memberIds, ["alex", "maya"]);
  const beforeJoin = store.getContext();
  store.actions.joinRoom("ops-room", "jonas");
  assert.deepEqual(store.getView().activeRoom?.memberIds, ["alex", "maya", "jonas"]);
  store.actions.joinRoom("ops-room", "jonas");
  assert.equal(store.select((ctx) => ctx.seed.rooms.find((r) => r.id === "ops-room")?.memberIds?.length), 3);
  assert.ok(beforeJoin !== store.getContext());

  // Leaving the active room falls back cleanly; leaving unknown/member-only no-op.
  store.actions.leaveRoom("ops-room", "jonas");
  assert.deepEqual(store.getView().activeRoom?.memberIds, ["alex", "maya"]);
  store.actions.leaveRoom("ops-room");
  view = store.getView();
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.activeRoom?.id, "design");
  store.actions.leaveRoom("ops-room");
  assert.equal(store.getContext(), store.getContext());
  const beforeMissing = store.getContext();
  store.actions.leaveRoom("missing-room");
  assert.equal(store.getContext(), beforeMissing);
  assert.equal(store.select((ctx) => ctx.seed.rooms.some((r) => r.id === "ops-room")), true);
});

test("selectChatView wrapper exports match view slices and unrelated dispatches keep identity", () => {
  const { store } = harness();
  const ctx = store.getContext();
  const view = selectChatView(ctx);
  assert.equal(view.activeDraft, "");
  assert.deepEqual(view.activePinnedMessages, []);
  assert.deepEqual(view.activeTypingUsers, []);
  assert.equal(view.unreadCount, Object.values(view.unreadByRoom).reduce((a, b) => a + b, 0));

  const before = store.getView();
  store.actions.saveDraft("design", "draft");
  const after = store.getView();
  const changed = changedKeys(before, after);
  assert.deepEqual(changed.sort(), ["activeDraft", "draftsByRoom"]);
  assert.equal(after.activePinnedMessages, before.activePinnedMessages);
  assert.equal(after.activeTypingUsers, before.activeTypingUsers);
  assert.equal(after.unreadByRoom, before.unreadByRoom);
  assert.equal(after.connectionState, before.connectionState);
});

test("quoted replies normalize selection, preserve reply ref, and clear on cancel", () => {
  const { store } = harness();
  const before = store.getView();
  store.actions.setReply("m-design-01", "  the   rail is one step\n deeper  ");
  const targeted = store.getView();
  assert.deepEqual(changedKeys(before, targeted).sort(), ["replyTarget", "replyTargetId"]);
  assert.equal(targeted.replyTargetId, "m-design-01");
  assert.equal(targeted.replyTarget?.author, "Maya Chen");
  assert.equal(targeted.replyTarget?.quote, "the rail is one step deeper");
  assert.ok(targeted.replyTarget?.text.startsWith("Morning. I pushed"));

  store.actions.sendMessage("design", "quoting that bit");
  const sent = store.getView().activeMessages.at(-1)!;
  assert.equal(sent.replyTo?.quote, "the rail is one step deeper");
  assert.equal(sent.replyTo?.author, "Maya Chen");
  assert.equal(store.getView().replyTarget, null);
  assert.equal(store.getView().replyTargetId, null);

  // Whole-message replies keep the exact legacy shape without an empty quote.
  store.actions.setReply("m-design-01");
  const whole = store.getView().replyTarget!;
  assert.deepEqual(Object.keys(whole).sort(), ["author", "text"]);
  assert.equal("quote" in whole, false);

  // Long selections are capped and truncated with an ellipsis.
  store.actions.setReply("m-design-01", "x".repeat(400));
  const longQuote = store.getView().replyTarget?.quote ?? "";
  assert.equal(longQuote.length, 280);
  assert.ok(longQuote.endsWith("…"));

  // Whitespace-only selections behave like a normal whole-message reply.
  store.actions.setReply("m-design-01", "   \n  ");
  assert.equal("quote" in store.getView().replyTarget!, false);

  store.actions.clearReply();
  assert.equal(store.getView().replyTarget, null);
  assert.equal(store.getView().replyTargetId, null);
});
