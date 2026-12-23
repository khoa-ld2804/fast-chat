/* Reducer slice for room selection/jumps, workspace and room creation,
 * membership, voice controls, and room-scoped overrides. */
import { isRoomPrefetched } from "../../../../lib/room-load";
import { findDesignRoom, findRoom, type ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import { applySelectRoom, commitRoom, finishJump } from "../helpers/navigation";
import {
  addRoomToCategories,
  initialsFor,
  slugify,
  withUpdatedCategories,
  removeRoomFromCategories,
} from "../helpers/rooms";
import type {
  ChatRoom,
  ChatRoomKind,
  ChatSeed,
  ChatWorkspace,
} from "../../types";

export function reduceRoomWorkspaceEvents(
  ctx: ChatContext,
  event: ChatEvent,
): ChatContext {
  switch (event.type) {
    /* ---------------- rooms + voice ---------------- */
    case "room/select":
      return applySelectRoom(ctx, event.roomId);

    case "room/loadCommit": {
      const base = { ...ctx, pendingRoomId: null };
      if (event.toast !== undefined)
        return finishJump(base, event.roomId, event.toast);
      return commitRoom(base, event.roomId);
    }

    case "room/loadCancel":
      return ctx.pendingRoomId === null ? ctx : { ...ctx, pendingRoomId: null };

    case "room/searchResult": {
      const result = event.result;
      const author = ctx.users[result.authorId]?.name ?? "Unknown member";
      const toast = `Jumped to ${result.roomLabel} · ${author}`;
      const base = { ...ctx, searchOpen: false, threadOpen: false };
      const target = findRoom(ctx.seed, result.roomId);
      if (!target) return base;
      const targetId = target.id;
      if (targetId === ctx.activeRoomId || isRoomPrefetched(targetId)) {
        return finishJump({ ...base, pendingRoomId: null }, targetId, toast);
      }
      return { ...base, pendingRoomId: targetId };
    }

    case "room/workspaceSelect": {
      const ws = ctx.seed.workspaces.find((w) => w.id === event.workspaceId);
      return {
        ...ctx,
        activeWorkspaceId: event.workspaceId,
        toastMessage: ws ? `Switched to ${ws.name}` : ctx.toastMessage,
      };
    }

    case "workspace/create": {
      const name = event.name.trim();
      if (!name) return ctx;
      let id = (event.id?.trim() || slugify(name, "workspace")).trim();
      if (!id) return ctx;
      if (ctx.seed.workspaces.some((w) => w.id === id)) {
        if (event.id) return ctx;
        let suffix = 2;
        while (ctx.seed.workspaces.some((w) => w.id === `${id}-${suffix}`))
          suffix++;
        id = `${id}-${suffix}`;
      }
      const workspace: ChatWorkspace = {
        id,
        name,
        initials: initialsFor(name),
        tone: "neutral",
      };
      return {
        ...ctx,
        seed: { ...ctx.seed, workspaces: [...ctx.seed.workspaces, workspace] },
        activeWorkspaceId: id,
        toastMessage: `Created workspace ${name}`,
      };
    }

    case "room/create": {
      const name = event.name.trim().replace(/^#+/, "").trim();
      if (!name) return ctx;
      const kind: ChatRoomKind = event.kind ?? "text";
      if (!["text", "voice", "dm", "forum", "document"].includes(kind))
        return ctx;
      let id = (event.id?.trim() || slugify(name, "room")).trim();
      if (!id) return ctx;
      if (ctx.seed.rooms.some((r) => r.id === id)) {
        if (event.id) return ctx;
        let suffix = 2;
        while (ctx.seed.rooms.some((r) => r.id === `${id}-${suffix}`)) suffix++;
        id = `${id}-${suffix}`;
      }
      const meId = ctx.seed.currentUser.id;
      const requested = event.memberIds ?? [];
      const memberIds: string[] = [];
      for (const memberId of [meId, ...requested]) {
        if (memberId && !memberIds.includes(memberId)) memberIds.push(memberId);
      }
      const room: ChatRoom = {
        id,
        name,
        kind,
        ...(event.topic ? { topic: event.topic } : {}),
        memberIds,
        memberCount: memberIds.length,
      };
      const nextSeed: ChatSeed = {
        ...ctx.seed,
        rooms: [...ctx.seed.rooms, room],
        categories: addRoomToCategories(ctx.seed.categories, room),
      };
      return {
        ...ctx,
        seed: nextSeed,
        activeRoomId: room.id,
        connectedVoiceRoomId:
          kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
        pendingRoomId: null,
        activeThreadParentId: null,
        replyTarget: null,
        replyTargetId: null,
        detailsOpen: false,
        toastMessage: `Created #${name}`,
      };
    }

    case "room/join": {
      const room = findRoom(ctx.seed, event.roomId);
      if (!room) return ctx;
      const userId = event.userId ?? ctx.seed.currentUser.id;
      if (!room.memberIds || room.memberIds.includes(userId)) return ctx;
      const memberIds = [...room.memberIds, userId];
      const updated: ChatRoom = {
        ...room,
        memberIds,
        memberCount: memberIds.length,
      };
      return {
        ...ctx,
        seed: {
          ...ctx.seed,
          rooms: ctx.seed.rooms.map((r) => (r.id === room.id ? updated : r)),
          categories: withUpdatedCategories(ctx.seed.categories, updated),
        },
        toastMessage:
          userId === ctx.seed.currentUser.id
            ? `Joined #${room.name}`
            : ctx.toastMessage,
      };
    }

    case "room/leaveRoom": {
      const room = findRoom(ctx.seed, event.roomId);
      if (
        !room ||
        !room.memberIds ||
        !room.memberIds.includes(event.userId ?? ctx.seed.currentUser.id)
      ) {
        return ctx;
      }
      const userId = event.userId ?? ctx.seed.currentUser.id;
      const remaining = room.memberIds.filter((id) => id !== userId);
      const removed = remaining.length === 0;
      const updated: ChatRoom = {
        ...room,
        memberIds: remaining,
        memberCount: remaining.length,
      };
      const rooms = removed
        ? ctx.seed.rooms.filter((r) => r.id !== room.id)
        : ctx.seed.rooms.map((r) => (r.id === room.id ? updated : r));
      const categories = removed
        ? removeRoomFromCategories(ctx.seed.categories, room.id)
        : withUpdatedCategories(ctx.seed.categories, updated);
      let messagesByRoom = ctx.messagesByRoom;
      if (
        removed &&
        Object.prototype.hasOwnProperty.call(messagesByRoom, room.id)
      ) {
        const nextMessages = { ...messagesByRoom };
        delete nextMessages[room.id];
        messagesByRoom = nextMessages;
      }
      const seed: ChatSeed = { ...ctx.seed, rooms, categories };
      const leavingSelf = userId === ctx.seed.currentUser.id;
      const leavingCurrent = leavingSelf && ctx.activeRoomId === room.id;
      const fallback = leavingCurrent
        ? (seed.rooms.find((r) => r.id === "design") ?? seed.rooms[0] ?? null)
        : null;
      return {
        ...ctx,
        seed,
        messagesByRoom,
        activeRoomId: leavingCurrent
          ? (fallback?.id ?? null)
          : ctx.activeRoomId,
        pendingRoomId:
          leavingSelf && ctx.pendingRoomId === room.id
            ? null
            : ctx.pendingRoomId,
        activeThreadParentId: leavingCurrent ? null : ctx.activeThreadParentId,
        replyTarget: leavingCurrent ? null : ctx.replyTarget,
        replyTargetId: leavingCurrent ? null : ctx.replyTargetId,
        connectedVoiceRoomId:
          ctx.connectedVoiceRoomId === room.id && leavingSelf
            ? null
            : ctx.connectedVoiceRoomId,
        toastMessage: leavingSelf ? `Left #${room.name}` : ctx.toastMessage,
      };
    }

    case "room/topicSave": {
      const id = ctx.activeRoomId;
      if (!id) return ctx;
      return {
        ...ctx,
        roomOverrides: {
          ...ctx.roomOverrides,
          [id]: { ...ctx.roomOverrides[id], topic: event.topic },
        },
        toastMessage: event.topic
          ? "Channel topic updated"
          : "Channel topic cleared",
      };
    }

    case "room/notifySet": {
      const id = ctx.activeRoomId;
      if (!id) return ctx;
      return {
        ...ctx,
        roomOverrides: {
          ...ctx.roomOverrides,
          [id]: { ...ctx.roomOverrides[id], notify: event.mode },
        },
        toastMessage: `Notifications set to ${event.mode}`,
      };
    }

    case "room/copyLink": {
      if (!ctx.activeRoomId) return ctx;
      if (!findRoom(ctx.seed, ctx.activeRoomId)) return ctx;
      return { ...ctx, toastMessage: "Link copied to clipboard" };
    }

    case "room/leaveChannel": {
      const room = ctx.activeRoomId
        ? findRoom(ctx.seed, ctx.activeRoomId)
        : undefined;
      if (!room) return ctx;
      return {
        ...ctx,
        detailsOpen: false,
        toastMessage:
          room.kind === "dm"
            ? "Conversation closed — preview only"
            : `Left #${room.name} — preview only`,
      };
    }

    case "room/leaveVoice": {
      const leftId = ctx.connectedVoiceRoomId;
      const designRoom = findDesignRoom(ctx.seed);
      return {
        ...ctx,
        pendingRoomId: null,
        connectedVoiceRoomId: null,
        activeRoomId:
          leftId && ctx.activeRoomId === leftId
            ? (designRoom?.id ?? null)
            : ctx.activeRoomId,
        toastMessage: "Left the voice room",
      };
    }

    case "room/toggleMic": {
      const micMuted = !ctx.micMuted;
      return {
        ...ctx,
        micMuted,
        toastMessage: micMuted ? "Microphone muted" : "Microphone on",
      };
    }

    case "room/toggleDeafen": {
      const deafened = !ctx.deafened;
      return {
        ...ctx,
        deafened,
        toastMessage: deafened ? "Audio deafened" : "Audio restored",
      };
    }
  }
  return ctx;
}
