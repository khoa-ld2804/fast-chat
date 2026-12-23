/* Room navigation, keyboard shortcut, and settings-panel state transitions. */
import { isRoomPrefetched } from "../../../../lib/room-load";
import { findRoom, type ChatContext } from "../../context";
import type { ChatPorts } from "../../ports";
import {
  DEFAULT_SEARCH,
  isSettingsSectionId,
  SETTINGS_DEFAULT_SECTION,
  type SettingsSectionId,
} from "../../types";

export function readSettingsSection(
  ports: ChatPorts,
): SettingsSectionId | null {
  try {
    const href = ports.url.getHref();
    if (!href) return null;
    const id = new URL(href).searchParams.get("settings");
    return isSettingsSectionId(id) ? id : null;
  } catch {
    return null;
  }
}

export function commitRoom(ctx: ChatContext, roomId: string): ChatContext {
  const room = findRoom(ctx.seed, roomId);
  if (!room) return ctx;
  return {
    ...ctx,
    activeRoomId: room.id,
    activeThreadParentId: null,
    replyTarget: null,
    replyTargetId: null,
    connectedVoiceRoomId:
      room.kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
    sidebarOpen: ctx.sidebarOpen ? false : ctx.sidebarOpen,
  };
}

export function finishJump(
  ctx: ChatContext,
  roomId: string,
  toast: string,
): ChatContext {
  const room = findRoom(ctx.seed, roomId);
  if (!room) return ctx;
  return {
    ...ctx,
    pendingRoomId: null,
    activeRoomId: room.id,
    activeThreadParentId: null,
    replyTarget: null,
    replyTargetId: null,
    connectedVoiceRoomId:
      room.kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
    sidebarOpen: ctx.sidebarOpen ? false : ctx.sidebarOpen,
    toastMessage: toast,
  };
}

export function applySelectRoom(ctx: ChatContext, roomId: string): ChatContext {
  const room = findRoom(ctx.seed, roomId);
  if (!room) return ctx;
  const targetId = room.id;
  if (targetId === ctx.activeRoomId) {
    return commitRoom({ ...ctx, pendingRoomId: null }, targetId);
  }
  if (isRoomPrefetched(targetId)) {
    return commitRoom({ ...ctx, pendingRoomId: null }, targetId);
  }
  return { ...ctx, pendingRoomId: targetId };
}
export function applyKeyDown(
  ctx: ChatContext,
  event: { key: string; metaKey?: boolean; ctrlKey?: boolean },
): ChatContext {
  if (!ctx.live) return ctx;
  const mod = !!event.metaKey || !!event.ctrlKey;
  if (mod && event.key.toLowerCase() === "k") {
    if (ctx.settingsOpen) return ctx;
    if (ctx.searchOpen) return { ...ctx, searchOpen: false };
    return {
      ...ctx,
      searchQuery: DEFAULT_SEARCH,
      searchScope: "all",
      searchOpen: true,
    };
  }
  if (event.key === "Escape") {
    if (ctx.sidebarOpen) return { ...ctx, sidebarOpen: false };
    if (ctx.settingsOpen) return ctx;
    if (ctx.searchOpen) return { ...ctx, searchOpen: false };
    if (ctx.detailsOpen) return { ...ctx, detailsOpen: false };
    if (ctx.threadOpen) return { ...ctx, threadOpen: false };
    if (ctx.replyTarget)
      return { ...ctx, replyTarget: null, replyTargetId: null };
  }
  return ctx;
}

export function openSettingsState(
  ctx: ChatContext,
  section?: SettingsSectionId,
): ChatContext {
  const next = isSettingsSectionId(section)
    ? section
    : SETTINGS_DEFAULT_SECTION;
  return {
    ...ctx,
    settingsSection: next,
    settingsOpen: true,
    searchOpen: false,
  };
}
