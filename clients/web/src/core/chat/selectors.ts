/* Pure derived view data mirroring useWorkspaceModel's computed signals.
 * Each derivation is memoized on only the context fields it actually reads. */

import { memoize } from "../memo";
import type { ChatContext } from "./context";
import { cloneMessage, cloneRoom, cloneThread, cloneUser } from "./seed";
import type { TimerHandle } from "./ports";
import type {
  ChannelNotifyMode,
  ChatCategory,
  ChatMessage,
  ChatRoom,
  ChatSearchResultView,
  ChatSeed,
  ChatThreadSummaryView,
  ChatUser,
  ChatVoiceParticipant,
  ChatWorkspace,
  EmptyStateRoom,
} from "./types";

export interface ChatView {
  SEED: ChatContext["seed"];
  live: boolean;
  roomList: ChatRoom[];
  workspaceList: ChatWorkspace[];
  roomsById: Map<string, ChatRoom>;
  workspacesById: Map<string, ChatWorkspace>;
  meId: string;
  designRoom: ChatRoom | undefined;
  firstVoiceRoom: ChatRoom | undefined;
  mayaDmRoom: ChatRoom | undefined;
  activeWorkspaceId: string;
  activeRoomId: string | null;
  pendingRoomId: string | null;
  roomLoadTimer: TimerHandle | null;
  navWarm: boolean;
  connectedVoiceRoomId: string | null;
  threadOpen: boolean;
  activeThreadParentId: string | null;
  searchOpen: boolean;
  searchQuery: string;
  searchScope: ChatContext["searchScope"];
  settingsOpen: boolean;
  settingsSection: ChatContext["settingsSection"];
  detailsOpen: boolean;
  sidebarOpen: boolean;
  roomOverrides: ChatContext["roomOverrides"];
  micMuted: boolean;
  deafened: boolean;
  replyTarget: ChatContext["replyTarget"];
  replyTargetId: string | null;
  toastMessage: string | null;
  messagesStore: Record<string, ChatMessage[]>;
  repliesStore: Record<string, ChatMessage[]>;
  threadsStore: ChatThreadSummaryView[];
  usersStore: Record<string, ChatUser>;
  usersView: Record<string, ChatUser>;
  currentUser: ChatUser;
  activeWorkspaceName: string;
  activeRoom: ChatRoom | null;
  pendingRoom: ChatRoom | null;
  activeRoomNotify: ChannelNotifyMode;
  activeRoomMembers: ChatUser[];
  connectedVoiceRoom: ChatRoom | null;
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  activeMessages: ChatMessage[];
  voiceMessages: ChatMessage[];
  threadsView: ChatThreadSummaryView[];
  activeParentMessage: ChatMessage | null;
  activeReplies: ChatMessage[];
  inVoice: boolean;
  recentRooms: EmptyStateRoom[];
  voiceMemberIds: Record<string, string[]>;
  searchResults: ChatSearchResultView[];
  threadCount: number;
  mentionCount: number;
  pinnedCount: number;
  /* Product-complete additive slices (stable refs across unrelated dispatches). */
  connectionState: ChatContext["connectionState"];
  draftsByRoom: Record<string, string>;
  activeDraft: string;
  typingByRoom: Record<string, string[]>;
  activeTypingUserIds: string[];
  activeTypingUsers: ChatUser[];
  activePinnedMessages: ChatMessage[];
  activePinnedIds: string[];
  unreadByRoom: Record<string, number>;
  unreadCount: number;
  unreadMentions: number;
}

type RoomOverrides = ChatContext["roomOverrides"];
type MessagesByRoom = Record<string, ChatMessage[]>;
type UsersStore = Record<string, ChatUser>;

/* Stable empty slices so unrelated dispatches don't churn array refs. */
const EMPTY_MESSAGES = Object.freeze([]) as unknown as ChatMessage[];
const EMPTY_USERS = Object.freeze([]) as unknown as ChatUser[];
const EMPTY_STRINGS = Object.freeze([]) as unknown as string[];

interface SeedSlices {
  roomList: ChatRoom[];
  workspaceList: ChatWorkspace[];
  roomsById: Map<string, ChatRoom>;
  workspacesById: Map<string, ChatWorkspace>;
  meId: string;
  designRoom: ChatRoom | undefined;
  firstVoiceRoom: ChatRoom | undefined;
  mayaDmRoom: ChatRoom | undefined;
  recentRooms: EmptyStateRoom[];
}

function computeRecentRooms(rooms: readonly ChatRoom[]): EmptyStateRoom[] {
  const list: EmptyStateRoom[] = rooms
    .filter((r) => ["design", "engineering", "general", "dm-maya"].includes(r.id))
    .slice(0, 4)
    .map((r) => ({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }));
  if (list.length === 0) {
    rooms.slice(0, 4).forEach((r) =>
      list.push({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }),
    );
  }
  return list;
}

/* ---------------- seed-only derivations (key: ctx.seed) ---------------- */

const seedSlicesFor = memoize((seed: ChatSeed): SeedSlices => {
  const roomList = seed.rooms;
  const workspaceList = seed.workspaces;
  const roomsById = new Map(roomList.map((room) => [room.id, room]));
  const workspacesById = new Map(workspaceList.map((ws) => [ws.id, ws]));
  const designRoom = roomsById.get("design") ?? roomList[0];
  const firstVoiceRoom = roomList.find((r) => r.kind === "voice");
  const mayaDmRoom =
    roomList.find((r) => r.kind === "dm" && r.userId === "maya") ??
    roomList.find((r) => r.kind === "dm");
  return {
    roomList,
    workspaceList,
    roomsById,
    workspacesById,
    meId: seed.currentUser.id,
    designRoom,
    firstVoiceRoom,
    mayaDmRoom,
    recentRooms: computeRecentRooms(roomList),
  };
});

/* ---------------- per-field derivations ---------------- */

const usersViewFor = memoize((users: UsersStore): Record<string, ChatUser> => {
  const out: Record<string, ChatUser> = {};
  for (const [id, user] of Object.entries(users)) out[id] = cloneUser(user);
  return out;
});

const currentUserFor = memoize((seed: ChatSeed, users: UsersStore): ChatUser =>
  cloneUser(users[seed.currentUser.id] ?? seed.currentUser),
);

const activeWorkspaceNameFor = memoize((seed: ChatSeed, activeWorkspaceId: string): string => {
  return seedSlicesFor(seed).workspacesById.get(activeWorkspaceId)?.name ?? seed.workspaceName;
});

const activeRoomFor = memoize(
  (seed: ChatSeed, activeRoomId: string | null, roomOverrides: RoomOverrides): ChatRoom | null => {
    if (!activeRoomId) return null;
    const base = seed.rooms.find((r) => r.id === activeRoomId);
    if (!base) return null;
    const room: ChatRoom = cloneRoom(base);
    const override = roomOverrides[activeRoomId];
    if (override) {
      if (override.topic !== undefined) room.topic = override.topic;
      if (override.notify === "none") room.muted = true;
      else if (override.notify === "all" || override.notify === "mentions") room.muted = false;
      if (override.unread !== undefined) room.unread = override.unread;
      if (override.mentions !== undefined) room.mentions = override.mentions;
    }
    return room;
  },
);

const pendingRoomFor = memoize((seed: ChatSeed, pendingRoomId: string | null): ChatRoom | null => {
  if (!pendingRoomId) return null;
  const room = seed.rooms.find((r) => r.id === pendingRoomId);
  return room ? cloneRoom(room) : null;
});

const pinnedMessagesFor = memoize(
  (activeRoomId: string | null, messagesByRoom: MessagesByRoom): ChatMessage[] => {
    if (!activeRoomId) return EMPTY_MESSAGES;
    const list = messagesByRoom[activeRoomId];
    if (!list || list.length === 0) return EMPTY_MESSAGES;
    const pinned = list.filter((m) => m.pinned && !m.deleted);
    return pinned.length > 0 ? pinned.map(cloneMessage) : EMPTY_MESSAGES;
  },
);

const pinnedIdsFor = memoize(
  (activeRoomId: string | null, messagesByRoom: MessagesByRoom): string[] => {
    if (!activeRoomId) return EMPTY_STRINGS;
    const list = messagesByRoom[activeRoomId];
    if (!list || list.length === 0) return EMPTY_STRINGS;
    const ids: string[] = [];
    for (const m of list) if (m.pinned && !m.deleted) ids.push(m.id);
    return ids.length > 0 ? ids : EMPTY_STRINGS;
  },
);

const activeTypingUserIdsFor = memoize(
  (activeRoomId: string | null, typingByRoom: Record<string, string[]>): string[] => {
    if (!activeRoomId) return EMPTY_STRINGS;
    const ids = typingByRoom[activeRoomId];
    return ids && ids.length > 0 ? ids : EMPTY_STRINGS;
  },
);

const typingUsersFor = memoize(
  (
    activeRoomId: string | null,
    typingByRoom: Record<string, string[]>,
    users: UsersStore,
  ): ChatUser[] => {
    if (!activeRoomId) return EMPTY_USERS;
    const ids = typingByRoom[activeRoomId];
    if (!ids || ids.length === 0) return EMPTY_USERS;
    const out: ChatUser[] = [];
    for (const id of ids) {
      const user = users[id];
      if (user) out.push(cloneUser(user));
    }
    return out.length > 0 ? out : EMPTY_USERS;
  },
);

const unreadByRoomFor = memoize(
  (seed: ChatSeed, roomOverrides: RoomOverrides): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const room of seed.rooms) {
      const override = roomOverrides[room.id];
      const unread =
        override?.unread !== undefined ? override.unread : (room.unread ?? 0);
      if (unread > 0) out[room.id] = unread;
    }
    return out;
  },
);

const unreadTotalFor = memoize((unreadByRoom: Record<string, number>): number => {
  let total = 0;
  for (const value of Object.values(unreadByRoom)) total += value;
  return total;
});

const unreadMentionsFor = memoize(
  (seed: ChatSeed, roomOverrides: RoomOverrides): number => {
    let total = 0;
    for (const room of seed.rooms) {
      const override = roomOverrides[room.id];
      const mentions =
        override?.mentions !== undefined ? override.mentions : (room.mentions ?? 0);
      if (mentions > 0) total += mentions;
    }
    return total;
  },
);

const activeRoomNotifyFor = memoize(
  (
    seed: ChatSeed,
    activeRoomId: string | null,
    roomOverrides: RoomOverrides,
  ): ChannelNotifyMode => {
    if (!activeRoomId) return "all";
    const override = roomOverrides[activeRoomId];
    if (override?.notify) return override.notify;
    return seed.rooms.find((r) => r.id === activeRoomId)?.muted ? "none" : "all";
  },
);

const activeRoomMembersFor = memoize(
  (seed: ChatSeed, room: ChatRoom | null, users: UsersStore): ChatUser[] => {
    if (!room) return EMPTY_USERS;
    const meId = seed.currentUser.id;
    const ids =
      room.memberIds && room.memberIds.length > 0
        ? room.memberIds
        : room.userId
          ? [meId, room.userId]
          : Object.keys(users);
    const out: ChatUser[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const user = users[id];
      if (user) out.push(cloneUser(user));
    }
    return out;
  },
);

const connectedVoiceRoomFor = memoize(
  (seed: ChatSeed, connectedVoiceRoomId: string | null): ChatRoom | null => {
    if (!connectedVoiceRoomId) return null;
    const room = seed.rooms.find((r) => r.id === connectedVoiceRoomId);
    return room?.kind === "voice" ? cloneRoom(room) : null;
  },
);

const voiceParticipantsFor = memoize(
  (
    seed: ChatSeed,
    users: UsersStore,
    micMuted: boolean,
  ): Record<string, ChatVoiceParticipant[]> => {
    const meId = seed.currentUser.id;
    const out: Record<string, ChatVoiceParticipant[]> = {};
    for (const [rid, ids] of Object.entries(seed.voiceMembers)) {
      const list: ChatVoiceParticipant[] = [];
      for (const uid of ids) {
        const user = users[uid];
        if (!user) continue;
        list.push({
          user: cloneUser(user),
          muted: uid === meId ? micMuted : false,
        });
      }
      out[rid] = list;
    }
    return out;
  },
);

const activeMessagesFor = memoize(
  (activeRoomId: string | null, messagesByRoom: MessagesByRoom): ChatMessage[] => {
    const list = activeRoomId ? messagesByRoom[activeRoomId] : undefined;
    return list && list.length > 0 ? list.map(cloneMessage) : EMPTY_MESSAGES;
  },
);

const voiceMessagesFor = memoize(
  (connectedVoiceRoomId: string | null, messagesByRoom: MessagesByRoom): ChatMessage[] => {
    const list = connectedVoiceRoomId ? messagesByRoom[connectedVoiceRoomId] : undefined;
    return list && list.length > 0 ? list.map(cloneMessage) : EMPTY_MESSAGES;
  },
);

const threadsViewFor = memoize((threads: ChatThreadSummaryView[]): ChatThreadSummaryView[] => {
  return threads.map(cloneThread);
});

const activeParentMessageFor = memoize(
  (parentId: string | null, messagesByRoom: MessagesByRoom): ChatMessage | null => {
    if (!parentId) return null;
    for (const id of Object.keys(messagesByRoom)) {
      const found = messagesByRoom[id]!.find((m) => m.id === parentId);
      if (found) return cloneMessage(found);
    }
    return null;
  },
);

const activeRepliesFor = memoize(
  (parentId: string | null, repliesByParent: MessagesByRoom): ChatMessage[] => {
    const list = parentId ? repliesByParent[parentId] : undefined;
    return list && list.length > 0 ? list.map(cloneMessage) : EMPTY_MESSAGES;
  },
);

/* ---------------- compatibility wrappers (same signatures as before) ---------------- */

export function activeRoomOf(ctx: ChatContext): ChatRoom | null {
  return activeRoomFor(ctx.seed, ctx.activeRoomId, ctx.roomOverrides);
}

export function pendingRoomOf(ctx: ChatContext): ChatRoom | null {
  return pendingRoomFor(ctx.seed, ctx.pendingRoomId);
}

export function activeRoomNotifyOf(ctx: ChatContext): ChannelNotifyMode {
  return activeRoomNotifyFor(ctx.seed, ctx.activeRoomId, ctx.roomOverrides);
}

export function activeRoomMembersOf(ctx: ChatContext): ChatUser[] {
  const room = activeRoomFor(ctx.seed, ctx.activeRoomId, ctx.roomOverrides);
  return activeRoomMembersFor(ctx.seed, room, ctx.users);
}

export function usersViewOf(ctx: ChatContext): Record<string, ChatUser> {
  return usersViewFor(ctx.users);
}

export function connectedVoiceRoomOf(ctx: ChatContext): ChatRoom | null {
  return connectedVoiceRoomFor(ctx.seed, ctx.connectedVoiceRoomId);
}

export function voiceParticipantsOf(ctx: ChatContext): Record<string, ChatVoiceParticipant[]> {
  return voiceParticipantsFor(ctx.seed, ctx.users, ctx.micMuted);
}

export function activeMessagesOf(ctx: ChatContext): ChatMessage[] {
  return activeMessagesFor(ctx.activeRoomId, ctx.messagesByRoom);
}

export function voiceMessagesOf(ctx: ChatContext): ChatMessage[] {
  return voiceMessagesFor(ctx.connectedVoiceRoomId, ctx.messagesByRoom);
}

export function threadsViewOf(ctx: ChatContext): ChatThreadSummaryView[] {
  return threadsViewFor(ctx.threads);
}

export function activeParentMessageOf(ctx: ChatContext): ChatMessage | null {
  return activeParentMessageFor(ctx.activeThreadParentId, ctx.messagesByRoom);
}

export function activeRepliesOf(ctx: ChatContext): ChatMessage[] {
  return activeRepliesFor(ctx.activeThreadParentId, ctx.repliesByParent);
}

export function recentRoomsOf(ctx: ChatContext): EmptyStateRoom[] {
  return seedSlicesFor(ctx.seed).recentRooms;
}

export function activePinnedMessagesOf(ctx: ChatContext): ChatMessage[] {
  return pinnedMessagesFor(ctx.activeRoomId, ctx.messagesByRoom);
}

export function activePinnedIdsOf(ctx: ChatContext): string[] {
  return pinnedIdsFor(ctx.activeRoomId, ctx.messagesByRoom);
}

export function unreadByRoomOf(ctx: ChatContext): Record<string, number> {
  return unreadByRoomFor(ctx.seed, ctx.roomOverrides);
}

export function unreadCountOf(ctx: ChatContext): number {
  return unreadTotalFor(unreadByRoomFor(ctx.seed, ctx.roomOverrides));
}

export function unreadMentionsOf(ctx: ChatContext): number {
  return unreadMentionsFor(ctx.seed, ctx.roomOverrides);
}

export function typingUserIdsOf(ctx: ChatContext, roomId: string | null = ctx.activeRoomId): string[] {
  return activeTypingUserIdsFor(roomId, ctx.typingByRoom);
}

export function typingUsersOf(
  ctx: ChatContext,
  roomId: string | null = ctx.activeRoomId,
): ChatUser[] {
  return typingUsersFor(roomId, ctx.typingByRoom, ctx.users);
}

export function draftOf(ctx: ChatContext, roomId: string | null = ctx.activeRoomId): string {
  return roomId ? (ctx.draftsByRoom[roomId] ?? "") : "";
}

/** Group rooms by their category label (fallback: Direct Messages / Channels). */
export function groupRoomsByCategory(rooms: readonly ChatRoom[]): ChatCategory[] {
  const order: string[] = [];
  const byLabel = new Map<string, ChatRoom[]>();
  for (const room of rooms) {
    const label = room.kind === "dm" ? "Direct Messages" : "Channels";
    if (!byLabel.has(label)) {
      byLabel.set(label, []);
      order.push(label);
    }
    byLabel.get(label)!.push(room);
  }
  return order.map((label, i) => ({ id: `cat-${i}`, label, rooms: byLabel.get(label) ?? [] }));
}

export function selectChatView(
  ctx: ChatContext,
  opts: { roomLoadTimer?: TimerHandle | null; navWarm?: boolean } = {},
): ChatView {
  const seed = ctx.seed;
  const slices = seedSlicesFor(seed);
  const usersStore = ctx.users;
  const usersView = usersViewFor(usersStore);
  const currentUser = currentUserFor(seed, usersStore);
  const activeRoom = activeRoomFor(seed, ctx.activeRoomId, ctx.roomOverrides);
  const pendingRoom = pendingRoomFor(seed, ctx.pendingRoomId);
  const activeRoomNotify = activeRoomNotifyFor(seed, ctx.activeRoomId, ctx.roomOverrides);
  const activeRoomMembers = activeRoomMembersFor(seed, activeRoom, usersStore);
  const connectedVoiceRoom = connectedVoiceRoomFor(seed, ctx.connectedVoiceRoomId);
  const voiceParticipants = voiceParticipantsFor(seed, usersStore, ctx.micMuted);
  const activeMessages = activeMessagesFor(ctx.activeRoomId, ctx.messagesByRoom);
  const voiceMessages = ctx.connectedVoiceRoomId
    ? voiceMessagesFor(ctx.connectedVoiceRoomId, ctx.messagesByRoom)
    : EMPTY_MESSAGES;
  const threadsView = threadsViewFor(ctx.threads);
  const activeParentMessage = ctx.activeThreadParentId
    ? activeParentMessageFor(ctx.activeThreadParentId, ctx.messagesByRoom)
    : null;
  const activeReplies = ctx.activeThreadParentId
    ? activeRepliesFor(ctx.activeThreadParentId, ctx.repliesByParent)
    : EMPTY_MESSAGES;
  const inVoice = ctx.connectedVoiceRoomId !== null && ctx.activeRoomId === ctx.connectedVoiceRoomId;
  const recentRooms = slices.recentRooms;
  const activeWorkspaceName = activeWorkspaceNameFor(seed, ctx.activeWorkspaceId);
  const activePinnedMessages = pinnedMessagesFor(ctx.activeRoomId, ctx.messagesByRoom);
  const activePinnedIds = pinnedIdsFor(ctx.activeRoomId, ctx.messagesByRoom);
  const activeTypingUserIds = activeTypingUserIdsFor(ctx.activeRoomId, ctx.typingByRoom);
  const activeTypingUsers = typingUsersFor(ctx.activeRoomId, ctx.typingByRoom, usersStore);
  const unreadByRoom = unreadByRoomFor(seed, ctx.roomOverrides);
  const unreadCount = unreadTotalFor(unreadByRoom);
  const unreadMentions = unreadMentionsFor(seed, ctx.roomOverrides);
  const activeDraft = ctx.activeRoomId ? (ctx.draftsByRoom[ctx.activeRoomId] ?? "") : "";

  return {
    SEED: seed,
    live: ctx.live,
    roomList: slices.roomList,
    workspaceList: slices.workspaceList,
    roomsById: slices.roomsById,
    workspacesById: slices.workspacesById,
    meId: slices.meId,
    designRoom: slices.designRoom,
    firstVoiceRoom: slices.firstVoiceRoom,
    mayaDmRoom: slices.mayaDmRoom,
    activeWorkspaceId: ctx.activeWorkspaceId,
    activeRoomId: ctx.activeRoomId,
    pendingRoomId: ctx.pendingRoomId,
    roomLoadTimer: opts.roomLoadTimer ?? null,
    navWarm: opts.navWarm ?? ctx.navWarm,
    connectedVoiceRoomId: ctx.connectedVoiceRoomId,
    threadOpen: ctx.threadOpen,
    activeThreadParentId: ctx.activeThreadParentId,
    searchOpen: ctx.searchOpen,
    searchQuery: ctx.searchQuery,
    searchScope: ctx.searchScope,
    settingsOpen: ctx.settingsOpen,
    settingsSection: ctx.settingsSection,
    detailsOpen: ctx.detailsOpen,
    sidebarOpen: ctx.sidebarOpen,
    roomOverrides: ctx.roomOverrides,
    micMuted: ctx.micMuted,
    deafened: ctx.deafened,
    replyTarget: ctx.replyTarget,
    replyTargetId: ctx.replyTargetId,
    toastMessage: ctx.toastMessage,
    messagesStore: ctx.messagesByRoom,
    repliesStore: ctx.repliesByParent,
    threadsStore: ctx.threads,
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
    voiceMemberIds: seed.voiceMembers,
    searchResults: seed.searchResults,
    threadCount: seed.threadCount,
    mentionCount: seed.mentionCount,
    pinnedCount: seed.pinnedCount,
    connectionState: ctx.connectionState,
    draftsByRoom: ctx.draftsByRoom,
    activeDraft,
    typingByRoom: ctx.typingByRoom,
    activeTypingUserIds,
    activeTypingUsers,
    activePinnedMessages,
    activePinnedIds,
    unreadByRoom,
    unreadCount,
    unreadMentions,
  };
}
