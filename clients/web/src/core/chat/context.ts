/* Immutable-ish workspace state shape + initial resolution from seed/options. */

import { cloneMessage, cloneSeed, cloneThread, cloneUser } from "./seed";
import {
  DEFAULT_SEARCH,
  SETTINGS_DEFAULT_SECTION,
  type ChatInitOptions,
  type ChatMessage,
  type ChatReplyRef,
  type ChatRoom,
  type ChatSeed,
  type ChatThreadSummaryView,
  type ChatUser,
  type ConnectionState,
  type RoomOverride,
  type SearchScope,
  type SettingsSectionId,
} from "./types";

export interface ChatContext {
  seed: ChatSeed;
  live: boolean;
  navWarm: boolean;
  activeWorkspaceId: string;
  activeRoomId: string | null;
  pendingRoomId: string | null;
  connectedVoiceRoomId: string | null;
  threadOpen: boolean;
  activeThreadParentId: string | null;
  searchOpen: boolean;
  searchQuery: string;
  searchScope: SearchScope;
  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  detailsOpen: boolean;
  sidebarOpen: boolean;
  roomOverrides: Record<string, RoomOverride>;
  messagesByRoom: Record<string, ChatMessage[]>;
  repliesByParent: Record<string, ChatMessage[]>;
  threads: ChatThreadSummaryView[];
  users: Record<string, ChatUser>;
  micMuted: boolean;
  deafened: boolean;
  replyTarget: ChatReplyRef | null;
  replyTargetId: string | null;
  toastMessage: string | null;
  connectionState: ConnectionState;
  draftsByRoom: Record<string, string>;
  typingByRoom: Record<string, string[]>;
}

/** Resolve initial workspace state exactly like useWorkspaceModel. */
export function createInitialContext(seedInput: ChatSeed, options: ChatInitOptions = {}): ChatContext {
  const seed = cloneSeed(seedInput);
  const live = options.template === undefined;
  const roomList = seed.rooms;
  const roomsById = new Map(roomList.map((room) => [room.id, room]));
  const designRoom = roomsById.get("design") ?? roomList[0];
  const firstVoiceRoom = roomList.find((r) => r.kind === "voice");

  const initialVoiceRoomId =
    typeof options.initialVoice === "string"
      ? options.initialVoice
      : options.initialVoice
        ? (firstVoiceRoom?.id ?? null)
        : null;

  const initialActiveRoomId: string | null =
    options.initialRoomId !== undefined
      ? options.initialRoomId
      : options.template === "empty"
        ? null
        : options.template === "voice"
          ? (initialVoiceRoomId ?? firstVoiceRoom?.id ?? designRoom?.id ?? null)
          : (designRoom?.id ?? null);

  const activeWorkspaceId = seed.workspaces[0]?.id ?? "chat";
  const wantsThreads = !!options.initialThreadOpen || options.template === "threads";

  return {
    seed,
    live,
    navWarm: false,
    activeWorkspaceId,
    activeRoomId: initialActiveRoomId,
    pendingRoomId: null,
    connectedVoiceRoomId:
      initialVoiceRoomId ?? (options.template === "voice" ? initialActiveRoomId : null),
    threadOpen: wantsThreads,
    activeThreadParentId:
      wantsThreads || options.initialThreadParentId
        ? (options.initialThreadParentId ?? seed.primaryThreadParentId)
        : null,
    searchOpen: !!options.initialSearchOpen || options.template === "search",
    searchQuery: DEFAULT_SEARCH,
    searchScope: "all",
    settingsOpen: !!options.initialSettingsOpen || options.template === "settings",
    settingsSection: SETTINGS_DEFAULT_SECTION,
    detailsOpen: false,
    sidebarOpen: false,
    roomOverrides: { ...(seed.roomOverrides ?? {}) },
    messagesByRoom: Object.fromEntries(
      Object.entries(seed.messages).map(([rid, list]) => [rid, list.map(cloneMessage)]),
    ),
    repliesByParent: Object.fromEntries(
      Object.entries(seed.threadReplies).map(([pid, list]) => [pid, list.map(cloneMessage)]),
    ),
    threads: seed.threads.map(cloneThread),
    users: Object.fromEntries(Object.entries(seed.users).map(([id, u]) => [id, cloneUser(u)])),
    micMuted: false,
    deafened: false,
    replyTarget: null,
    replyTargetId: null,
    toastMessage: options.initialToast ?? null,
    connectionState: "connected",
    draftsByRoom: {},
    typingByRoom: {},
  };
}

export function findRoom(seed: ChatSeed, roomId: string): ChatRoom | undefined {
  return seed.rooms.find((r) => r.id === roomId);
}

export function findDesignRoom(seed: ChatSeed): ChatRoom | undefined {
  return findRoom(seed, "design") ?? seed.rooms[0];
}
