/* Reducer slice for message lifecycle, unread/read state, attachments,
 * typing, presence, drafts, and connection status. */
import type { ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import { effectiveOverride } from "../helpers/rooms";
import {
  findMessageLocation,
  updateMessageAnywhere,
} from "../helpers/messages";
import { findRoom } from "../../context";
import type { ChatAttachment } from "../../types";

export function reduceMessageLifecycleEvents(
  ctx: ChatContext,
  event: ChatEvent,
): ChatContext {
  switch (event.type) {
    /* ---------------- message lifecycle, read state, typing, presence, drafts ---------------- */
    case "conversation/editMessage": {
      if (!event.text.trim()) return ctx;
      const next = updateMessageAnywhere(ctx, event.messageId, (m) => {
        if (m.deleted || m.text === event.text) return null;
        return { ...m, text: event.text, edited: true };
      });
      return next ?? ctx;
    }

    case "conversation/deleteMessage": {
      const location = findMessageLocation(ctx, event.messageId);
      if (!location || location.message.deleted) return ctx;
      const next = updateMessageAnywhere(ctx, event.messageId, (m) => ({
        ...m,
        text: "",
        deleted: true,
        edited: false,
        pinned: false,
        attachments: undefined,
        reactions: undefined,
        replyTo: null,
      }));
      if (!next) return ctx;
      return { ...next, toastMessage: "Message deleted" };
    }

    case "conversation/togglePin": {
      const location = findMessageLocation(ctx, event.messageId);
      if (!location || location.message.deleted) return ctx;
      const pinned = !location.message.pinned;
      const next = updateMessageAnywhere(ctx, event.messageId, (m) =>
        m.deleted ? null : { ...m, pinned },
      );
      if (!next) return ctx;
      return {
        ...next,
        toastMessage: pinned ? "Message pinned" : "Message unpinned",
      };
    }

    case "conversation/copyMessageLink": {
      if (!findMessageLocation(ctx, event.messageId)) return ctx;
      return { ...ctx, toastMessage: "Message link copied" };
    }

    case "conversation/markRead": {
      const roomId = event.roomId ?? ctx.activeRoomId;
      if (!roomId) return ctx;
      const room = findRoom(ctx.seed, roomId);
      if (!room) return ctx;
      const current = effectiveOverride(room, ctx.roomOverrides[roomId]);
      if (current.unread === 0 && current.mentions === 0) return ctx;
      return {
        ...ctx,
        roomOverrides: {
          ...ctx.roomOverrides,
          [roomId]: { ...ctx.roomOverrides[roomId], unread: 0, mentions: 0 },
        },
      };
    }

    case "conversation/markUnread": {
      const roomId = event.roomId ?? ctx.activeRoomId;
      if (!roomId) return ctx;
      const room = findRoom(ctx.seed, roomId);
      if (!room) return ctx;
      const current = effectiveOverride(room, ctx.roomOverrides[roomId]);
      if (current.unread > 0) return ctx;
      return {
        ...ctx,
        roomOverrides: {
          ...ctx.roomOverrides,
          [roomId]: { ...ctx.roomOverrides[roomId], unread: 1 },
        },
      };
    }

    case "conversation/clearUnread": {
      const nextOverrides = { ...ctx.roomOverrides };
      let changed = false;
      for (const room of ctx.seed.rooms) {
        const current = effectiveOverride(room, ctx.roomOverrides[room.id]);
        if (current.unread === 0 && current.mentions === 0) continue;
        nextOverrides[room.id] = {
          ...ctx.roomOverrides[room.id],
          unread: 0,
          mentions: 0,
        };
        changed = true;
      }
      return changed ? { ...ctx, roomOverrides: nextOverrides } : ctx;
    }

    case "attachment/update": {
      const next = updateMessageAnywhere(ctx, event.messageId, (m) => {
        if (!m.attachments) return null;
        const idx = m.attachments.findIndex((a) => a.id === event.attachmentId);
        if (idx < 0) return null;
        const existing = m.attachments[idx]!;
        const merged: ChatAttachment = { ...existing };
        if (event.patch.kind !== undefined) merged.kind = event.patch.kind;
        if (event.patch.name !== undefined) merged.name = event.patch.name;
        if (event.patch.meta !== undefined) merged.meta = event.patch.meta;
        if (event.patch.duration !== undefined)
          merged.duration = event.patch.duration;
        if (event.patch.status !== undefined)
          merged.status = event.patch.status;
        if (event.patch.progress !== undefined) {
          merged.progress = Math.max(0, Math.min(100, event.patch.progress));
        }
        if (event.patch.sizeBytes !== undefined)
          merged.sizeBytes = event.patch.sizeBytes;
        if (event.patch.contentType !== undefined) {
          merged.contentType = event.patch.contentType;
        }
        let changed = false;
        for (const key of Object.keys(merged) as (keyof ChatAttachment)[]) {
          if (merged[key] !== existing[key]) {
            changed = true;
            break;
          }
        }
        if (!changed) return null;
        const attachments = m.attachments.slice();
        attachments[idx] = merged;
        return { ...m, attachments };
      });
      return next ?? ctx;
    }

    case "typing/set": {
      if (!findRoom(ctx.seed, event.roomId)) return ctx;
      const userId = event.userId ?? ctx.seed.currentUser.id;
      const list = ctx.typingByRoom[event.roomId] ?? [];
      const has = list.includes(userId);
      if (event.typing === has) return ctx;
      const nextList = event.typing
        ? [...list, userId]
        : list.filter((id) => id !== userId);
      const nextTyping = { ...ctx.typingByRoom };
      if (nextList.length > 0) nextTyping[event.roomId] = nextList;
      else delete nextTyping[event.roomId];
      return { ...ctx, typingByRoom: nextTyping };
    }

    case "typing/clearRoom": {
      if (!ctx.typingByRoom[event.roomId]) return ctx;
      const nextTyping = { ...ctx.typingByRoom };
      delete nextTyping[event.roomId];
      return { ...ctx, typingByRoom: nextTyping };
    }

    case "presence/set": {
      const user = ctx.users[event.userId];
      if (!user) return ctx;
      if (
        user.presence === event.presence &&
        (event.statusNote === undefined || user.statusNote === event.statusNote)
      ) {
        return ctx;
      }
      const nextUser = {
        ...user,
        presence: event.presence,
        ...(event.statusNote !== undefined
          ? { statusNote: event.statusNote }
          : {}),
      };
      return { ...ctx, users: { ...ctx.users, [event.userId]: nextUser } };
    }

    case "composer/saveDraft": {
      if (!findRoom(ctx.seed, event.roomId)) return ctx;
      const has = Object.prototype.hasOwnProperty.call(
        ctx.draftsByRoom,
        event.roomId,
      );
      if (has && ctx.draftsByRoom[event.roomId] === event.text) return ctx;
      if (!has && event.text === "") return ctx;
      if (event.text === "") {
        const nextDrafts = { ...ctx.draftsByRoom };
        delete nextDrafts[event.roomId];
        return { ...ctx, draftsByRoom: nextDrafts };
      }
      return {
        ...ctx,
        draftsByRoom: { ...ctx.draftsByRoom, [event.roomId]: event.text },
      };
    }

    case "composer/clearDraft": {
      if (!Object.prototype.hasOwnProperty.call(ctx.draftsByRoom, event.roomId))
        return ctx;
      const nextDrafts = { ...ctx.draftsByRoom };
      delete nextDrafts[event.roomId];
      return { ...ctx, draftsByRoom: nextDrafts };
    }

    case "connection/set":
      return ctx.connectionState === event.state
        ? ctx
        : { ...ctx, connectionState: event.state };
  }
  return ctx;
}
