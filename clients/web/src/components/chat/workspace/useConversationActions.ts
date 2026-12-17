import { $ } from "@qwik.dev/core";
import { clockNow, type ChatAttachment, type ChatMessage } from "../primitives";
import type { WorkspaceModel } from "./useWorkspaceModel";

/** Message sending, reactions, replies and thread/details panel toggles. */
export function useConversationActions(model: WorkspaceModel) {
  const {
    SEED,
    meId,
    activeRoomId,
    designRoom,
    roomsById,
    pendingRoomId,
    roomLoadTimer,
    threadOpen,
    activeThreadParentId,
    detailsOpen,
    replyTarget,
    replyTargetId,
    messagesStore,
    repliesStore,
    threadsStore,
    usersStore,
  } = model;

  const meFallback = SEED.currentUser;

  const clearReply = $(() => {
    replyTarget.value = null;
    replyTargetId.value = null;
  });

  const sendMessage = $((roomId: string, text: string, attachment?: ChatAttachment) => {
    const me = usersStore[meId] ?? meFallback;
    const replyId = replyTargetId.value;
    const ref = replyTarget.value;
    const message: ChatMessage = {
      id: `m-local-${Date.now().toString(36)}`,
      authorId: me.id,
      time: clockNow(),
      day: "Today",
      text,
      replyTo: replyId && ref ? { author: ref.author, text: ref.text } : null,
      attachments: attachment ? [attachment] : undefined,
    };
    messagesStore[roomId] = [...(messagesStore[roomId] ?? []), message];
    replyTarget.value = null;
    replyTargetId.value = null;
  });

  const toggleReaction = $((messageId: string, emoji: string) => {
    const toggle = (msg: ChatMessage) => {
      const reactions = (msg.reactions ?? []).map((r) => ({ ...r }));
      const existing = reactions.find((r) => r.emoji === emoji);
      if (!existing) {
        reactions.push({ emoji, count: 1, mine: true });
      } else if (existing.mine) {
        existing.count -= 1;
        existing.mine = false;
        if (existing.count <= 0) reactions.splice(reactions.indexOf(existing), 1);
      } else {
        existing.count += 1;
        existing.mine = true;
      }
      msg.reactions = reactions;
    };
    for (const rid of Object.keys(messagesStore)) {
      const index = messagesStore[rid].findIndex((m) => m.id === messageId);
      if (index >= 0) {
        toggle(messagesStore[rid][index]);
        return;
      }
    }
    for (const pid of Object.keys(repliesStore)) {
      const index = repliesStore[pid].findIndex((m) => m.id === messageId);
      if (index >= 0) {
        toggle(repliesStore[pid][index]);
        return;
      }
    }
  });

  const setReply = $((messageId: string) => {
    const roomId = activeRoomId.value;
    if (!roomId) return;
    const msg = messagesStore[roomId]?.find((m) => m.id === messageId);
    if (!msg) return;
    replyTargetId.value = messageId;
    replyTarget.value = {
      author: usersStore[msg.authorId]?.name ?? "Unknown member",
      text: msg.text,
    };
  });

  const sendReply = $((parentId: string, text: string) => {
    const me = usersStore[meId] ?? meFallback;
    const existingReplies = repliesStore[parentId] ?? [];
    const reply: ChatMessage = {
      id: `m-thread-local-${Date.now().toString(36)}`,
      authorId: me.id,
      time: clockNow(),
      day: "Today",
      text,
    };
    repliesStore[parentId] = [...existingReplies, reply];

    let parent: ChatMessage | undefined;
    let parentRoomId = activeRoomId.value ?? designRoom?.id ?? "design";
    for (const rid of Object.keys(messagesStore)) {
      const found = messagesStore[rid].find((m) => m.id === parentId);
      if (found) {
        parent = found;
        parentRoomId = rid;
        break;
      }
    }
    if (parent) {
      parent.thread = {
        count: existingReplies.length + 1,
        lastAt: reply.time,
        unread: false,
        participantIds: [parent.authorId, me.id],
      };
    } else {
      const list = messagesStore[parentRoomId] ?? [];
      const summary = threadsStore.find((t) => t.parentId === parentId);
      messagesStore[parentRoomId] = [
        ...list,
        {
          id: parentId,
          authorId: summary?.authorId ?? me.id,
          time: summary?.lastAt ?? reply.time,
          day: "Today",
          text: summary?.title ?? "Thread started from the gallery",
          thread: { count: existingReplies.length + 1, lastAt: reply.time, unread: false },
        },
      ];
    }

    const idx = threadsStore.findIndex((t) => t.parentId === parentId);
    const room = roomsById.get(parentRoomId);
    if (idx >= 0) {
      threadsStore[idx].count = existingReplies.length + 1;
      threadsStore[idx].lastAt = reply.time;
      threadsStore[idx].lastReplyAuthorId = me.id;
      threadsStore[idx].snippet = text;
      threadsStore[idx].unread = false;
    } else {
      threadsStore.push({
        id: `thread-local-${Date.now().toString(36)}`,
        parentId,
        roomId: parentRoomId,
        roomName: room?.name ?? parentRoomId,
        title: "New thread",
        authorId: parent?.authorId ?? me.id,
        lastReplyAuthorId: me.id,
        count: 1,
        lastAt: reply.time,
        unread: false,
        snippet: text,
      });
    }
  });

  const openThread = $((messageId: string) => {
    activeThreadParentId.value = messageId;
    threadOpen.value = true;
    detailsOpen.value = false;
    const idx = threadsStore.findIndex((t) => t.parentId === messageId);
    if (idx >= 0 && threadsStore[idx].unread) threadsStore[idx].unread = false;
  });

  const showThreadList = $(() => {
    activeThreadParentId.value = null;
    threadOpen.value = true;
    detailsOpen.value = false;
  });

  const closeThreads = $(() => {
    threadOpen.value = false;
  });

  const toggleThreads = $(() => {
    if (threadOpen.value) {
      threadOpen.value = false;
    } else {
      activeThreadParentId.value = null;
      threadOpen.value = true;
      detailsOpen.value = false;
    }
  });

  const toggleDetails = $(() => {
    detailsOpen.value = !detailsOpen.value;
    if (detailsOpen.value) threadOpen.value = false;
  });

  const selectThread = $((parentId: string) => {
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = null;
    const thread = threadsStore.find((t) => t.parentId === parentId);
    if (thread) {
      activeRoomId.value = thread.roomId;
      replyTarget.value = null;
      replyTargetId.value = null;
    }
    activeThreadParentId.value = parentId;
    threadOpen.value = true;
    if (thread?.unread) thread.unread = false;
  });

  return {
    clearReply,
    sendMessage,
    toggleReaction,
    setReply,
    sendReply,
    openThread,
    showThreadList,
    closeThreads,
    toggleThreads,
    toggleDetails,
    selectThread,
  };
}

export type ConversationActions = ReturnType<typeof useConversationActions>;
