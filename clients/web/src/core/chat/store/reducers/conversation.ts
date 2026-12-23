/* Reducer slice for the active conversation and thread timeline: local sends,
 * replies, reactions, and thread/detail panel state. */
import { findDesignRoom, findRoom, type ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import type { ChatPorts } from "../../ports";
import {
  normalizeReplyQuote,
  toggleReactionOnMessage,
} from "../helpers/messages";
import type { ChatMessage, ChatThreadSummaryView } from "../../types";

export function reduceConversationEvents(
  ctx: ChatContext,
  event: ChatEvent,
  ports: ChatPorts,
): ChatContext {
  switch (event.type) {
    /* ---------------- conversation ---------------- */
    case "conversation/clearReply":
      return { ...ctx, replyTarget: null, replyTargetId: null };

    case "conversation/sendMessage": {
      const me = ctx.users[ctx.seed.currentUser.id] ?? ctx.seed.currentUser;
      const replyId = ctx.replyTargetId;
      const ref = ctx.replyTarget;
      const quote = normalizeReplyQuote(ref?.quote);
      const message: ChatMessage = {
        id: `m-local-${ports.clock.now().toString(36)}`,
        authorId: me.id,
        time: ports.clock.nowLabel(),
        day: "Today",
        text: event.text,
        replyTo:
          replyId && ref
            ? {
                author: ref.author,
                text: ref.text,
                ...(quote ? { quote } : {}),
              }
            : null,
        attachments: event.attachment ? [event.attachment] : undefined,
      };
      const roomId = event.roomId;
      let draftsByRoom = ctx.draftsByRoom;
      if (Object.prototype.hasOwnProperty.call(ctx.draftsByRoom, roomId)) {
        const nextDrafts = { ...ctx.draftsByRoom };
        delete nextDrafts[roomId];
        draftsByRoom = nextDrafts;
      }
      let typingByRoom = ctx.typingByRoom;
      const typers = ctx.typingByRoom[roomId];
      if (typers && typers.includes(me.id)) {
        const remaining = typers.filter((id) => id !== me.id);
        const nextTyping = { ...ctx.typingByRoom };
        if (remaining.length > 0) nextTyping[roomId] = remaining;
        else delete nextTyping[roomId];
        typingByRoom = nextTyping;
      }
      return {
        ...ctx,
        messagesByRoom: {
          ...ctx.messagesByRoom,
          [roomId]: [...(ctx.messagesByRoom[roomId] ?? []), message],
        },
        draftsByRoom,
        typingByRoom,
        replyTarget: null,
        replyTargetId: null,
      };
    }

    case "conversation/toggleReaction": {
      for (const rid of Object.keys(ctx.messagesByRoom)) {
        const list = ctx.messagesByRoom[rid]!;
        const idx = list.findIndex((m) => m.id === event.messageId);
        if (idx >= 0) {
          const nextList = list.map((m, i) =>
            i === idx ? toggleReactionOnMessage(m, event.emoji) : m,
          );
          return {
            ...ctx,
            messagesByRoom: { ...ctx.messagesByRoom, [rid]: nextList },
          };
        }
      }
      for (const pid of Object.keys(ctx.repliesByParent)) {
        const list = ctx.repliesByParent[pid]!;
        const idx = list.findIndex((m) => m.id === event.messageId);
        if (idx >= 0) {
          const nextList = list.map((m, i) =>
            i === idx ? toggleReactionOnMessage(m, event.emoji) : m,
          );
          return {
            ...ctx,
            repliesByParent: { ...ctx.repliesByParent, [pid]: nextList },
          };
        }
      }
      return ctx;
    }

    case "conversation/setReply": {
      const roomId = ctx.activeRoomId;
      if (!roomId) return ctx;
      const msg = ctx.messagesByRoom[roomId]?.find(
        (m) => m.id === event.messageId,
      );
      if (!msg) return ctx;
      const quote = normalizeReplyQuote(event.quote);
      return {
        ...ctx,
        replyTargetId: event.messageId,
        replyTarget: {
          author: ctx.users[msg.authorId]?.name ?? "Unknown member",
          text: msg.text,
          ...(quote ? { quote } : {}),
        },
      };
    }

    case "conversation/sendReply": {
      const me = ctx.users[ctx.seed.currentUser.id] ?? ctx.seed.currentUser;
      const parentId = event.parentId;
      const existingReplies = ctx.repliesByParent[parentId] ?? [];
      const reply: ChatMessage = {
        id: `m-thread-local-${ports.clock.now().toString(36)}`,
        authorId: me.id,
        time: ports.clock.nowLabel(),
        day: "Today",
        text: event.text,
      };
      const repliesByParent = {
        ...ctx.repliesByParent,
        [parentId]: [...existingReplies, reply],
      };

      const designRoom = findDesignRoom(ctx.seed);
      let parent: ChatMessage | undefined;
      let parentRoomId = ctx.activeRoomId ?? designRoom?.id ?? "design";
      for (const rid of Object.keys(ctx.messagesByRoom)) {
        const found = ctx.messagesByRoom[rid]!.find((m) => m.id === parentId);
        if (found) {
          parent = found;
          parentRoomId = rid;
          break;
        }
      }

      let messagesByRoom: Record<string, ChatMessage[]>;
      if (parent) {
        const thread = {
          count: existingReplies.length + 1,
          lastAt: reply.time,
          unread: false,
          participantIds: [parent.authorId, me.id],
        };
        messagesByRoom = {
          ...ctx.messagesByRoom,
          [parentRoomId]: ctx.messagesByRoom[parentRoomId]!.map((m) =>
            m.id === parentId ? { ...m, thread } : m,
          ),
        };
      } else {
        const list = ctx.messagesByRoom[parentRoomId] ?? [];
        const summary = ctx.threads.find((t) => t.parentId === parentId);
        messagesByRoom = {
          ...ctx.messagesByRoom,
          [parentRoomId]: [
            ...list,
            {
              id: parentId,
              authorId: summary?.authorId ?? me.id,
              time: summary?.lastAt ?? reply.time,
              day: "Today",
              text: summary?.title ?? "Thread started from the gallery",
              thread: {
                count: existingReplies.length + 1,
                lastAt: reply.time,
                unread: false,
              },
            },
          ],
        };
      }

      const idx = ctx.threads.findIndex((t) => t.parentId === parentId);
      const room = findRoom(ctx.seed, parentRoomId);
      let threads: ChatThreadSummaryView[];
      if (idx >= 0) {
        threads = ctx.threads.map((t, i) =>
          i === idx
            ? {
                ...t,
                count: existingReplies.length + 1,
                lastAt: reply.time,
                lastReplyAuthorId: me.id,
                snippet: event.text,
                unread: false,
              }
            : t,
        );
      } else {
        const entry: ChatThreadSummaryView = {
          id: `thread-local-${ports.clock.now().toString(36)}`,
          parentId,
          roomId: parentRoomId,
          roomName: room?.name ?? parentRoomId,
          title: "New thread",
          authorId: parent?.authorId ?? me.id,
          lastReplyAuthorId: me.id,
          count: 1,
          lastAt: reply.time,
          unread: false,
          snippet: event.text,
        };
        threads = [...ctx.threads, entry];
      }

      return { ...ctx, repliesByParent, messagesByRoom, threads };
    }

    case "conversation/openThread": {
      const idx = ctx.threads.findIndex((t) => t.parentId === event.messageId);
      const threads =
        idx >= 0 && ctx.threads[idx]!.unread
          ? ctx.threads.map((t, i) => (i === idx ? { ...t, unread: false } : t))
          : ctx.threads;
      return {
        ...ctx,
        activeThreadParentId: event.messageId,
        threadOpen: true,
        detailsOpen: false,
        threads,
      };
    }

    case "conversation/showThreadList":
      return {
        ...ctx,
        activeThreadParentId: null,
        threadOpen: true,
        detailsOpen: false,
      };

    case "conversation/closeThreads":
      return { ...ctx, threadOpen: false };

    case "conversation/toggleThreads":
      if (ctx.threadOpen) return { ...ctx, threadOpen: false };
      return {
        ...ctx,
        activeThreadParentId: null,
        threadOpen: true,
        detailsOpen: false,
      };

    case "conversation/toggleDetails": {
      const detailsOpen = !ctx.detailsOpen;
      return {
        ...ctx,
        detailsOpen,
        threadOpen: detailsOpen ? false : ctx.threadOpen,
      };
    }

    case "conversation/selectThread": {
      const thread = ctx.threads.find((t) => t.parentId === event.parentId);
      let next: ChatContext = {
        ...ctx,
        pendingRoomId: null,
        activeThreadParentId: event.parentId,
        threadOpen: true,
      };
      if (thread) {
        next = {
          ...next,
          activeRoomId: thread.roomId,
          replyTarget: null,
          replyTargetId: null,
        };
      }
      if (thread?.unread) {
        next = {
          ...next,
          threads: next.threads.map((t) =>
            t.id === thread.id ? { ...t, unread: false } : t,
          ),
        };
      }
      return next;
    }
  }
  return ctx;
}
