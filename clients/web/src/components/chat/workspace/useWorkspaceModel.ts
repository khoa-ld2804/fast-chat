import {
  useComputed$,
  useConstant,
  useSignal,
  useStore,
} from "@qwik.dev/core";
import { SETTINGS_DEFAULT_SECTION, type SettingsSectionId } from "~/preview-settings";
import type { ChannelNotifyMode } from "./channel/types";
import type { EmptyStateRoom } from "../EmptyStateView";
import { buildSeed } from "../mockView";
import type {
  ChatMessage,
  ChatReplyRef,
  ChatRoom,
  ChatThreadSummaryView,
  ChatUser,
  ChatVoiceParticipant,
  SearchScope,
} from "../primitives";
import { cloneMessage, cloneUser } from "./seed";
import { DEFAULT_SEARCH, type WorkspaceProps } from "./types";

export interface RoomOverride {
  topic?: string;
  notify?: ChannelNotifyMode;
}

/**
 * Workspace owner state: reactive signals/stores plus derived view data.
 * Built once per workspace instance; actions live in `useRoomActions` /
 * `useChromeActions`.
 */
export function useWorkspaceModel(props: WorkspaceProps) {
  // Built lazily inside the component so Qwik's chunk cycle never evaluates
  // the mock seed at module-init time before the data chunk has initialized.
  const SEED = useConstant(() => buildSeed());
  const live = props.template === undefined;
  const roomList = SEED.rooms;
  const workspaceList = SEED.workspaces;
  const voiceMemberIds = SEED.voiceMembers;
  const meId = SEED.currentUser.id;
  const meFallback = SEED.currentUser;
  const workspaceNameFallback = SEED.workspaceName;

  const roomsById = useConstant(() => new Map(roomList.map((room) => [room.id, room])));
  const workspacesById = useConstant(() => new Map(workspaceList.map((ws) => [ws.id, ws])));

  const designRoom = roomsById.get("design") ?? roomList[0];
  const firstVoiceRoom = roomList.find((r) => r.kind === "voice");
  const mayaDmRoom = roomList.find((r) => r.kind === "dm" && r.userId === "maya") ?? roomList.find((r) => r.kind === "dm");

  const initialVoiceRoomId =
    typeof props.initialVoice === "string"
      ? props.initialVoice
      : props.initialVoice
        ? (firstVoiceRoom?.id ?? null)
        : null;

  const initialActiveRoomId: string | null =
    props.initialRoomId !== undefined
      ? props.initialRoomId
      : props.template === "empty"
        ? null
        : props.template === "voice"
          ? (initialVoiceRoomId ?? firstVoiceRoom?.id ?? designRoom?.id ?? null)
          : (designRoom?.id ?? null);

  /* ---------------- reactive state ---------------- */

  const activeWorkspaceId = useSignal(workspaceList[0]?.id ?? "chat");
  const activeRoomId = useSignal<string | null>(initialActiveRoomId);
  /** Target of an in-flight preview room load (channel row pending + main aria-busy). */
  const pendingRoomId = useSignal<string | null>(null);
  const roomLoadTimer = useSignal<number | null>(null);
  const navWarm = useSignal(false);
  const connectedVoiceRoomId = useSignal<string | null>(
    initialVoiceRoomId ?? (props.template === "voice" ? initialActiveRoomId : null),
  );
  const wantsThreads = !!props.initialThreadOpen || props.template === "threads";
  const threadOpen = useSignal(wantsThreads);
  const activeThreadParentId = useSignal<string | null>(
    wantsThreads || props.initialThreadParentId
      ? (props.initialThreadParentId ?? SEED.primaryThreadParentId)
      : null,
  );
  const searchOpen = useSignal(!!props.initialSearchOpen || props.template === "search");
  const searchQuery = useSignal(DEFAULT_SEARCH);
  const searchScope = useSignal<SearchScope>("all");
  const settingsOpen = useSignal(!!props.initialSettingsOpen || props.template === "settings");
  const settingsSection = useSignal<SettingsSectionId>(SETTINGS_DEFAULT_SECTION);
  const detailsOpen = useSignal(false);
  const sidebarOpen = useSignal(false);
  const roomOverrides = useStore<Record<string, RoomOverride>>({});
  const micMuted = useSignal(false);
  const deafened = useSignal(false);
  const replyTarget = useSignal<ChatReplyRef | null>(null);
  const replyTargetId = useSignal<string | null>(null);
  const toastMessage = useSignal<string | null>(props.initialToast ?? null);

  const messagesStore = useStore<Record<string, ChatMessage[]>>(() => {
    const copy: Record<string, ChatMessage[]> = {};
    for (const [rid, list] of Object.entries(SEED.messages)) copy[rid] = list.map(cloneMessage);
    return copy;
  });
  const repliesStore = useStore<Record<string, ChatMessage[]>>(() => {
    const copy: Record<string, ChatMessage[]> = {};
    for (const [pid, list] of Object.entries(SEED.threadReplies)) copy[pid] = list.map(cloneMessage);
    return copy;
  });
  const threadsStore = useStore<ChatThreadSummaryView[]>(() => SEED.threads.map((t) => ({ ...t })));
  const usersStore = useStore<Record<string, ChatUser>>(() => {
    const copy: Record<string, ChatUser> = {};
    for (const [id, u] of Object.entries(SEED.users)) copy[id] = cloneUser(u);
    return copy;
  });

  /* ---------------- derived view data ---------------- */

  const usersView = useComputed$<Record<string, ChatUser>>(() => {
    const out: Record<string, ChatUser> = {};
    for (const id of Object.keys(usersStore)) out[id] = cloneUser(usersStore[id]);
    return out;
  });

  const currentUser = useComputed$<ChatUser>(() => cloneUser(usersStore[meId] ?? meFallback));

  const activeWorkspaceName = useComputed$(() => workspacesById.get(activeWorkspaceId.value)?.name ?? workspaceNameFallback);

  const activeRoom = useComputed$<ChatRoom | null>(() => {
    const id = activeRoomId.value;
    const room = id ? roomsById.get(id) : undefined;
    if (!room) return null;
    const override = roomOverrides[room.id];
    return {
      ...room,
      topic: override?.topic ?? room.topic,
      muted: override?.notify ? override.notify === "none" : room.muted,
    };
  });

  const pendingRoom = useComputed$<ChatRoom | null>(() => {
    const id = pendingRoomId.value;
    return id ? (roomsById.get(id) ?? null) : null;
  });

  const activeRoomNotify = useComputed$<ChannelNotifyMode>(() => {
    const id = activeRoomId.value;
    if (!id) return "all";
    const override = roomOverrides[id];
    if (override?.notify) return override.notify;
    return roomsById.get(id)?.muted ? "none" : "all";
  });

  const activeRoomMembers = useComputed$<ChatUser[]>(() => {
    const room = activeRoom.value;
    if (!room) return [];
    const ids =
      room.memberIds && room.memberIds.length > 0
        ? room.memberIds
        : room.userId
          ? [meId, room.userId]
          : Object.keys(usersStore);
    const out: ChatUser[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const user = usersStore[id];
      if (user) out.push(cloneUser(user));
    }
    return out;
  });

  const connectedVoiceRoom = useComputed$<ChatRoom | null>(() => {
    const id = connectedVoiceRoomId.value;
    if (!id) return null;
    const room = roomsById.get(id);
    return room?.kind === "voice" ? room : null;
  });

  const voiceParticipants = useComputed$<Record<string, ChatVoiceParticipant[]>>(() => {
    const out: Record<string, ChatVoiceParticipant[]> = {};
    for (const [rid, ids] of Object.entries(voiceMemberIds)) {
      const list: ChatVoiceParticipant[] = [];
      for (const uid of ids) {
        const user = usersStore[uid];
        if (!user) continue;
        list.push({
          user: cloneUser(user),
          muted: uid === meId ? micMuted.value : false,
        });
      }
      out[rid] = list;
    }
    return out;
  });

  const activeMessages = useComputed$<ChatMessage[]>(() => {
    const id = activeRoomId.value;
    return id ? (messagesStore[id] ?? []).map(cloneMessage) : [];
  });

  const voiceMessages = useComputed$<ChatMessage[]>(() => {
    const id = connectedVoiceRoomId.value;
    return id ? (messagesStore[id] ?? []).map(cloneMessage) : [];
  });

  const threadsView = useComputed$<ChatThreadSummaryView[]>(() => threadsStore.map((t) => ({ ...t })));

  const activeParentMessage = useComputed$<ChatMessage | null>(() => {
    const pid = activeThreadParentId.value;
    if (!pid) return null;
    for (const id of Object.keys(messagesStore)) {
      const found = messagesStore[id].find((m) => m.id === pid);
      if (found) return cloneMessage(found);
    }
    return null;
  });

  const activeReplies = useComputed$<ChatMessage[]>(() => {
    const pid = activeThreadParentId.value;
    return pid ? (repliesStore[pid] ?? []).map(cloneMessage) : [];
  });

  const inVoice = useComputed$(
    () => connectedVoiceRoomId.value !== null && activeRoomId.value === connectedVoiceRoomId.value,
  );

  const recentRooms = useConstant(() => {
    const list: EmptyStateRoom[] = roomList
      .filter((r) => ["design", "engineering", "general", "dm-maya"].includes(r.id))
      .slice(0, 4)
      .map((r) => ({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }));
    if (list.length === 0) {
      roomList.slice(0, 4).forEach((r) =>
        list.push({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }),
      );
    }
    return list;
  });

  return {
    SEED,
    live,
    roomList,
    workspaceList,
    roomsById,
    workspacesById,
    meId,
    designRoom,
    firstVoiceRoom,
    mayaDmRoom,
    activeWorkspaceId,
    activeRoomId,
    pendingRoomId,
    roomLoadTimer,
    navWarm,
    connectedVoiceRoomId,
    threadOpen,
    activeThreadParentId,
    searchOpen,
    searchQuery,
    searchScope,
    settingsOpen,
    settingsSection,
    detailsOpen,
    sidebarOpen,
    roomOverrides,
    micMuted,
    deafened,
    replyTarget,
    replyTargetId,
    toastMessage,
    messagesStore,
    repliesStore,
    threadsStore,
    usersStore,
    usersView,
    currentUser,
    activeWorkspaceName,
    activeRoom,
    pendingRoom,
    activeRoomNotify,
    activeRoomMembers,
    connectedVoiceRoom,
    voiceParticipants,
    activeMessages,
    voiceMessages,
    threadsView,
    activeParentMessage,
    activeReplies,
    inVoice,
    recentRooms,
  };
}

export type WorkspaceModel = ReturnType<typeof useWorkspaceModel>;
