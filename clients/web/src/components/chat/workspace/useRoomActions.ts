import { $ } from "@qwik.dev/core";
import { ROOM_LOAD_MS, isRoomPrefetched } from "~/lib/room-load";
import type { ChatSearchResultView } from "../primitives";
import type { ChannelNotifyMode } from "./channel/types";
import type { WorkspaceModel } from "./useWorkspaceModel";

/** Room selection with preview load simulation, search jumps, overrides and voice controls. */
export function useRoomActions(model: WorkspaceModel) {
  const {
    roomsById,
    workspacesById,
    activeRoomId,
    pendingRoomId,
    roomLoadTimer,
    connectedVoiceRoomId,
    sidebarOpen,
    roomOverrides,
    micMuted,
    deafened,
    replyTarget,
    replyTargetId,
    toastMessage,
    usersStore,
    activeRoom,
    activeWorkspaceId,
    threadOpen,
    activeThreadParentId,
    detailsOpen,
    searchOpen,
    designRoom,
  } = model;

  const commitRoom = $((roomId: string) => {
    const room = roomsById.get(roomId);
    if (!room) return;
    activeRoomId.value = room.id;
    activeThreadParentId.value = null;
    replyTarget.value = null;
    replyTargetId.value = null;
    if (room.kind === "voice") connectedVoiceRoomId.value = room.id;
    if (sidebarOpen.value) sidebarOpen.value = false;
  });

  const cancelRoomLoad = $(() => {
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = null;
  });

  const selectRoom = $((roomId: string) => {
    const room = roomsById.get(roomId);
    if (!room) return;
    const targetId = room.id;
    // Clicking the room already open never shows a loader.
    if (targetId === activeRoomId.value) {
      if (roomLoadTimer.value !== null) {
        window.clearTimeout(roomLoadTimer.value);
        roomLoadTimer.value = null;
      }
      pendingRoomId.value = null;
      commitRoom(targetId);
      return;
    }
    // Rapid clicks cancel the previous timer; only the latest target commits.
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = targetId;
    // Preview simulates the fetch (~200ms). Future hover/focus prefetch can
    // call `markRoomPrefetched(id)` so ready rooms switch instantly.
    if (isRoomPrefetched(targetId)) {
      pendingRoomId.value = null;
      commitRoom(targetId);
      return;
    }
    roomLoadTimer.value = window.setTimeout(() => {
      roomLoadTimer.value = null;
      pendingRoomId.value = null;
      commitRoom(targetId);
    }, ROOM_LOAD_MS);
  });

  const selectSearchResult = $((result: ChatSearchResultView) => {
    const target = roomsById.get(result.roomId);
    const author = usersStore[result.authorId]?.name ?? "Unknown member";
    const toast = `Jumped to ${result.roomLabel} · ${author}`;
    searchOpen.value = false;
    threadOpen.value = false;
    if (!target) return;
    const targetId = target.id;
    const finishJump = () => {
      activeRoomId.value = targetId;
      activeThreadParentId.value = null;
      replyTarget.value = null;
      replyTargetId.value = null;
      if (target.kind === "voice") connectedVoiceRoomId.value = targetId;
      if (sidebarOpen.value) sidebarOpen.value = false;
      toastMessage.value = toast;
    };
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    if (targetId === activeRoomId.value) {
      pendingRoomId.value = null;
      finishJump();
      return;
    }
    pendingRoomId.value = targetId;
    if (isRoomPrefetched(targetId)) {
      pendingRoomId.value = null;
      finishJump();
      return;
    }
    roomLoadTimer.value = window.setTimeout(() => {
      roomLoadTimer.value = null;
      pendingRoomId.value = null;
      finishJump();
    }, ROOM_LOAD_MS);
  });

  const selectWorkspace = $((id: string) => {
    activeWorkspaceId.value = id;
    const ws = workspacesById.get(id);
    if (ws) toastMessage.value = `Switched to ${ws.name}`;
  });

  const saveRoomTopic = $((topic: string) => {
    const id = activeRoomId.value;
    if (!id) return;
    roomOverrides[id] = { ...roomOverrides[id], topic };
    toastMessage.value = topic ? "Channel topic updated" : "Channel topic cleared";
  });

  const setRoomNotify = $((mode: ChannelNotifyMode) => {
    const id = activeRoomId.value;
    if (!id) return;
    roomOverrides[id] = { ...roomOverrides[id], notify: mode };
    const room = roomsById.get(id);
    if (mode === "none") {
      toastMessage.value = room?.kind === "dm" ? "Conversation muted" : "Channel muted";
    } else if (mode === "mentions") {
      toastMessage.value = "Only mentions will notify";
    } else {
      toastMessage.value = "All messages will notify";
    }
  });

  const copyChannelLink = $(() => {
    const room = activeRoom.value;
    if (!room) return;
    const link = `${window.location.origin}${window.location.pathname}#${room.id}`;
    if (navigator.clipboard) void navigator.clipboard.writeText(link).catch(() => undefined);
    toastMessage.value = "Link copied to clipboard";
  });

  const leaveChannel = $(() => {
    const room = activeRoom.value;
    if (!room) return;
    detailsOpen.value = false;
    toastMessage.value =
      room.kind === "dm" ? "Conversation closed — preview only" : `Left #${room.name} — preview only`;
  });

  const leaveVoice = $(() => {
    cancelRoomLoad();
    const leftId = connectedVoiceRoomId.value;
    connectedVoiceRoomId.value = null;
    if (leftId && activeRoomId.value === leftId) activeRoomId.value = designRoom?.id ?? null;
    toastMessage.value = "Left the voice room";
  });

  const toggleMic = $(() => {
    micMuted.value = !micMuted.value;
    toastMessage.value = micMuted.value ? "Microphone muted" : "Microphone on";
  });

  const toggleDeafen = $(() => {
    deafened.value = !deafened.value;
    toastMessage.value = deafened.value ? "Audio deafened" : "Audio restored";
  });

  return {
    selectRoom,
    selectSearchResult,
    selectWorkspace,
    saveRoomTopic,
    setRoomNotify,
    copyChannelLink,
    leaveChannel,
    leaveVoice,
    toggleMic,
    toggleDeafen,
  };
}

export type RoomActions = ReturnType<typeof useRoomActions>;
