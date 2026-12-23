/* Reducer slice for remote user/message hydration, live message apply/delete,
 * and local message failure/removal events. */
import type { ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import {
  findMessageLocation,
  updateMessageAnywhere,
} from "../helpers/messages";
import { findRoom } from "../../context";
import type { ChatMessage, ChatUser } from "../../types";

export function reduceRemoteMessageEvents(
  ctx: ChatContext,
  event: ChatEvent,
): ChatContext {
  switch (event.type) {
    case "messages/hydrateFromRemote": {
      const known: Record<string, ChatMessage[]> = {};
      for (const [roomId, list] of Object.entries(event.messagesByRoom)) {
        if (findRoom(ctx.seed, roomId) || list.length > 0) known[roomId] = list;
      }
      const replies = event.repliesByParent ?? {};
      if (
        Object.keys(known).length === 0 &&
        Object.keys(replies).length === 0
      ) {
        return ctx;
      }
      return {
        ...ctx,
        messagesByRoom: { ...ctx.messagesByRoom, ...known },
        ...(Object.keys(replies).length > 0
          ? { repliesByParent: { ...ctx.repliesByParent, ...replies } }
          : {}),
      };
    }

    case "users/hydrateRemote": {
      if (event.users.length === 0) return ctx;
      const users = { ...ctx.users };
      let currentUser = ctx.seed.currentUser;
      for (const incoming of event.users) {
        if (!incoming.id) continue;
        const existing = users[incoming.id];
        const merged: ChatUser = existing
          ? {
              ...existing,
              ...incoming,
              name: incoming.name || existing.name,
              presence: existing.presence ?? incoming.presence,
            }
          : { ...incoming };
        users[incoming.id] = merged;
        if (incoming.id === event.currentUserId) currentUser = merged;
      }
      return {
        ...ctx,
        users,
        seed: { ...ctx.seed, currentUser },
      };
    }

    case "messages/applyRemote": {
      const message = event.message;
      if (!message.id || !event.roomId) return ctx;
      if (message.replyToId) {
        const parentId = message.replyToId;
        const list = ctx.repliesByParent[parentId] ?? [];
        const idx = list.findIndex((m) => m.id === message.id);
        let nextReplies: ChatMessage[];
        let merged: ChatMessage;
        if (idx >= 0) {
          nextReplies = list.slice();
          const prev = nextReplies[idx]!;
          merged = {
            ...prev,
            ...message,
            ...(message.reactions
              ? {}
              : prev.reactions
                ? { reactions: prev.reactions }
                : {}),
            ...(prev.pinned && message.pinned === undefined
              ? { pinned: true }
              : {}),
          };
          nextReplies[idx] = merged;
        } else {
          if (message.deleted) return ctx;
          nextReplies = [...list, message];
        }
        let messagesByRoom = ctx.messagesByRoom;
        for (const rid of Object.keys(ctx.messagesByRoom)) {
          const roomList = ctx.messagesByRoom[rid]!;
          const pIdx = roomList.findIndex((m) => m.id === parentId);
          if (pIdx < 0) continue;
          const nextRoomList = roomList.slice();
          const parent = nextRoomList[pIdx]!;
          const participants = new Set(
            parent.thread?.participantIds ?? [parent.authorId],
          );
          participants.add(message.authorId);
          nextRoomList[pIdx] = {
            ...parent,
            thread: {
              count: nextReplies.filter((r) => !r.deleted).length,
              lastAt: message.time,
              unread: parent.thread?.unread ?? false,
              participantIds: [...participants],
            },
          };
          messagesByRoom = { ...ctx.messagesByRoom, [rid]: nextRoomList };
          break;
        }
        return {
          ...ctx,
          messagesByRoom,
          repliesByParent: { ...ctx.repliesByParent, [parentId]: nextReplies },
        };
      }
      const list = ctx.messagesByRoom[event.roomId] ?? [];
      const idx = list.findIndex((m) => m.id === message.id);
      let nextList: ChatMessage[];
      if (idx >= 0) {
        nextList = list.slice();
        const prev = nextList[idx]!;
        nextList[idx] = {
          ...prev,
          ...message,
          ...(message.reactions
            ? {}
            : prev.reactions
              ? { reactions: prev.reactions }
              : {}),
          ...(message.attachments
            ? {}
            : prev.attachments
              ? { attachments: prev.attachments }
              : {}),
          ...(prev.pinned && message.pinned === undefined
            ? { pinned: true }
            : {}),
        };
      } else {
        if (message.deleted) return ctx;
        nextList = [...list, message];
      }
      return {
        ...ctx,
        messagesByRoom: { ...ctx.messagesByRoom, [event.roomId]: nextList },
      };
    }

    case "messages/removeLocal": {
      const removeFrom = (list: ChatMessage[]): ChatMessage[] | null => {
        const idx = list.findIndex((m) => m.id === event.messageId);
        if (idx < 0) return null;
        return [...list.slice(0, idx), ...list.slice(idx + 1)];
      };
      const top = ctx.messagesByRoom[event.roomId];
      if (top) {
        const filtered = removeFrom(top);
        if (filtered) {
          return {
            ...ctx,
            messagesByRoom: { ...ctx.messagesByRoom, [event.roomId]: filtered },
          };
        }
      }
      for (const [parentId, list] of Object.entries(ctx.repliesByParent)) {
        const filtered = removeFrom(list);
        if (filtered) {
          return {
            ...ctx,
            repliesByParent: { ...ctx.repliesByParent, [parentId]: filtered },
          };
        }
      }
      return ctx;
    }

    case "messages/markLocalFailed": {
      const next = updateMessageAnywhere(ctx, event.messageId, (m) =>
        m.failed ? null : { ...m, pending: false, failed: true },
      );
      return next ?? ctx;
    }

    case "messages/deleteRemote": {
      if (!findMessageLocation(ctx, event.messageId)) return ctx;
      const next = updateMessageAnywhere(ctx, event.messageId, (m) => {
        if (m.deleted) return null;
        return {
          ...m,
          text: "",
          deleted: true,
          edited: false,
          pinned: false,
          attachments: undefined,
          reactions: undefined,
          replyTo: null,
        };
      });
      return next ?? ctx;
    }
  }
  return ctx;
}
