/* Framework-agnostic chat store: pure reducer + sync emitter + timer side effects. */

import { isRoomPrefetched, ROOM_LOAD_MS } from "../../lib/room-load";
import { createInitialContext, findDesignRoom, findRoom, type ChatContext } from "./context";
import { ChatEventEmitter, type ChatEvent, type ChatEventListener } from "./events";
import { resolveChatPorts, type ChatPorts } from "./ports";
import { buildChatSeed } from "./seed";
import { selectChatView, type ChatView } from "./selectors";
import {
  DEFAULT_SEARCH,
  isSettingsSectionId,
  SETTINGS_DEFAULT_SECTION,
  type ChannelNotifyMode,
  type ChatAttachment,
  type ChatCategory,
  type ChatInitOptions,
  type ChatMessage,
  type ChatRoom,
  type ChatRoomKind,
  type ChatSearchResultView,
  type ChatSeed,
  type ChatThreadSummaryView,
  type ChatUser,
  type ChatWorkspace,
  type ConnectionState,
  type RoomOverride,
  type SearchScope,
  type SettingsSectionId,
} from "./types";

export interface ChatStoreOptions extends ChatInitOptions {
  seed?: ChatSeed;
  ports?: Partial<ChatPorts>;
}

export interface CreateRoomInput {
  kind?: ChatRoomKind;
  topic?: string;
  id?: string;
  memberIds?: string[];
}

export interface ChatActions {
  /* conversation */
  clearReply(): void;
  sendMessage(roomId: string, text: string, attachment?: ChatAttachment): void;
  toggleReaction(messageId: string, emoji: string): void;
  setReply(messageId: string, quote?: string): void;
  sendReply(parentId: string, text: string): void;
  openThread(messageId: string): void;
  showThreadList(): void;
  closeThreads(): void;
  toggleThreads(): void;
  toggleDetails(): void;
  selectThread(parentId: string): void;
  editMessage(messageId: string, text: string): void;
  deleteMessage(messageId: string): void;
  togglePin(messageId: string): void;
  copyMessageLink(messageId: string): void;
  markRead(roomId?: string): void;
  markUnread(roomId?: string): void;
  clearUnread(): void;
  updateAttachment(messageId: string, attachmentId: string, patch: Partial<ChatAttachment>): void;
  setTyping(roomId: string, typing: boolean, userId?: string): void;
  clearTyping(roomId: string): void;
  setPresence(userId: string, presence: ChatUser["presence"], statusNote?: string): void;
  saveDraft(roomId: string, text: string): void;
  clearDraft(roomId: string): void;
  setConnectionState(state: ConnectionState): void;
  /* realtime remote apply */
  applyRemoteMessage(roomId: string, message: ChatMessage): void;
  deleteRemoteMessage(roomId: string, messageId: string): void;
  removeLocalMessage(roomId: string, messageId: string): void;
  markLocalMessageFailed(messageId: string): void;
  upsertRemoteRoom(room: ChatRoom): void;
  removeRemoteRoom(roomId: string): void;
  /* rooms + voice */
  selectRoom(roomId: string): void;
  createWorkspace(name: string, id?: string): void;
  createRoom(name: string, options?: CreateRoomInput): void;
  joinRoom(roomId: string, userId?: string): void;
  leaveRoom(roomId: string, userId?: string): void;
  cancelRoomLoad(): void;
  selectSearchResult(result: ChatSearchResultView): void;
  selectWorkspace(workspaceId: string): void;
  saveRoomTopic(topic: string): void;
  setRoomNotify(mode: ChannelNotifyMode): void;
  copyChannelLink(): void;
  leaveChannel(): void;
  leaveVoice(): void;
  toggleMic(): void;
  toggleDeafen(): void;
  /* search */
  openSearch(): void;
  openMentions(): void;
  setSearchQuery(query: string): void;
  setSearchScope(scope: SearchScope): void;
  closeSearch(): void;
  /* settings + chrome */
  openSettings(section?: SettingsSectionId): void;
  closeSettings(): void;
  syncSettingsSection(section: SettingsSectionId): void;
  saveSettings(name: string): void;
  signOut(): void;
  /* sidebar drawer */
  openSidebar(): void;
  closeSidebar(): void;
  selectFromSidebar(roomId: string): void;
  threadsFromSidebar(): void;
  mentionsFromSidebar(): void;
  settingsFromSidebar(section?: SettingsSectionId): void;
  toastFromSettings(message: string): void;
  searchFromSidebar(): void;
  /* toast + lifecycle */
  setToast(message: string): void;
  clearToast(): void;
  dismissToast(): void;
  warmNav(): void;
  syncSettingsFromUrl(initial?: boolean): void;
}

export interface ChatStore {
  getContext(): ChatContext;
  getView(): ChatView;
  select<T>(selector: (ctx: ChatContext) => T): T;
  getEvents(): readonly ChatEvent[];
  dispatch(event: ChatEvent): void;
  subscribe(listener: (ctx: ChatContext, event: ChatEvent | null) => void): () => void;
  onEvent(listener: ChatEventListener): () => void;
  handleKeyDown(key: string, mods?: { metaKey?: boolean; ctrlKey?: boolean }): boolean;
  cancelRoomLoad(): void;
  dispose(): void;
  readonly actions: ChatActions;
}

function readSettingsSection(ports: ChatPorts): SettingsSectionId | null {
  try {
    const href = ports.url.getHref();
    if (!href) return null;
    const id = new URL(href).searchParams.get("settings");
    return isSettingsSectionId(id) ? id : null;
  } catch {
    return null;
  }
}

function commitRoom(ctx: ChatContext, roomId: string): ChatContext {
  const room = findRoom(ctx.seed, roomId);
  if (!room) return ctx;
  return {
    ...ctx,
    activeRoomId: room.id,
    activeThreadParentId: null,
    replyTarget: null,
    replyTargetId: null,
    connectedVoiceRoomId: room.kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
    sidebarOpen: ctx.sidebarOpen ? false : ctx.sidebarOpen,
  };
}

function finishJump(ctx: ChatContext, roomId: string, toast: string): ChatContext {
  const room = findRoom(ctx.seed, roomId);
  if (!room) return ctx;
  return {
    ...ctx,
    pendingRoomId: null,
    activeRoomId: room.id,
    activeThreadParentId: null,
    replyTarget: null,
    replyTargetId: null,
    connectedVoiceRoomId: room.kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
    sidebarOpen: ctx.sidebarOpen ? false : ctx.sidebarOpen,
    toastMessage: toast,
  };
}

function applySelectRoom(ctx: ChatContext, roomId: string): ChatContext {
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

function toggleReactionOnMessage(msg: ChatMessage, emoji: string): ChatMessage {
  const reactions = (msg.reactions ?? []).map((r) => ({ ...r }));
  const existing = reactions.find((r) => r.emoji === emoji);
  if (!existing) {
    reactions.push({ emoji, count: 1, mine: true });
  } else if (existing.mine) {
    existing.count -= 1;
    existing.mine = false;
    if (existing.count <= 0) {
      const idx = reactions.indexOf(existing);
      if (idx >= 0) reactions.splice(idx, 1);
    }
  } else {
    existing.count += 1;
    existing.mine = true;
  }
  return { ...msg, reactions };
}

function applyKeyDown(ctx: ChatContext, event: { key: string; metaKey?: boolean; ctrlKey?: boolean }): ChatContext {
  if (!ctx.live) return ctx;
  const mod = !!event.metaKey || !!event.ctrlKey;
  if (mod && event.key.toLowerCase() === "k") {
    if (ctx.settingsOpen) return ctx;
    if (ctx.searchOpen) return { ...ctx, searchOpen: false };
    return { ...ctx, searchQuery: DEFAULT_SEARCH, searchScope: "all", searchOpen: true };
  }
  if (event.key === "Escape") {
    if (ctx.sidebarOpen) return { ...ctx, sidebarOpen: false };
    if (ctx.settingsOpen) return ctx;
    if (ctx.searchOpen) return { ...ctx, searchOpen: false };
    if (ctx.detailsOpen) return { ...ctx, detailsOpen: false };
    if (ctx.threadOpen) return { ...ctx, threadOpen: false };
    if (ctx.replyTarget) return { ...ctx, replyTarget: null, replyTargetId: null };
  }
  return ctx;
}

function openSettingsState(ctx: ChatContext, section?: SettingsSectionId): ChatContext {
  const next = isSettingsSectionId(section) ? section : SETTINGS_DEFAULT_SECTION;
  return {
    ...ctx,
    settingsSection: next,
    settingsOpen: true,
    searchOpen: false,
  };
}

function findMessageLocation(
  ctx: ChatContext,
  messageId: string,
): { message: ChatMessage; roomId: string; inReplies: boolean } | null {
  for (const roomId of Object.keys(ctx.messagesByRoom)) {
    const found = ctx.messagesByRoom[roomId]!.find((m) => m.id === messageId);
    if (found) return { message: found, roomId, inReplies: false };
  }
  for (const parentId of Object.keys(ctx.repliesByParent)) {
    const found = ctx.repliesByParent[parentId]!.find((m) => m.id === messageId);
    if (found) {
      for (const roomId of Object.keys(ctx.messagesByRoom)) {
        if (ctx.messagesByRoom[roomId]!.some((m) => m.id === parentId)) {
          return { message: found, roomId, inReplies: true };
        }
      }
      return { message: found, roomId: ctx.activeRoomId ?? "", inReplies: true };
    }
  }
  return null;
}

function updateMessageAnywhere(
  ctx: ChatContext,
  messageId: string,
  updater: (message: ChatMessage) => ChatMessage | null,
): ChatContext | null {
  for (const roomId of Object.keys(ctx.messagesByRoom)) {
    const list = ctx.messagesByRoom[roomId]!;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) continue;
    const nextMessage = updater(list[idx]!);
    if (!nextMessage || nextMessage === list[idx]) return null;
    const nextList = list.slice();
    nextList[idx] = nextMessage;
    return {
      ...ctx,
      messagesByRoom: { ...ctx.messagesByRoom, [roomId]: nextList },
    };
  }
  for (const parentId of Object.keys(ctx.repliesByParent)) {
    const list = ctx.repliesByParent[parentId]!;
    const idx = list.findIndex((m) => m.id === messageId);
    if (idx < 0) continue;
    const nextMessage = updater(list[idx]!);
    if (!nextMessage || nextMessage === list[idx]) return null;
    const nextList = list.slice();
    nextList[idx] = nextMessage;
    return {
      ...ctx,
      repliesByParent: { ...ctx.repliesByParent, [parentId]: nextList },
    };
  }
  return null;
}

function slugify(value: string, fallback: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

function initialsFor(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return `${words[0]![0] ?? ""}${words[1]![0] ?? ""}`.toUpperCase();
}

function effectiveOverride(
  room: ChatRoom,
  override: RoomOverride | undefined,
): { unread: number; mentions: number } {
  return {
    unread: override?.unread !== undefined ? override.unread : (room.unread ?? 0),
    mentions: override?.mentions !== undefined ? override.mentions : (room.mentions ?? 0),
  };
}

function categoryLabelForKind(kind: ChatRoomKind): string {
  if (kind === "dm") return "Direct Messages";
  if (kind === "forum") return "Forums";
  if (kind === "document") return "Documents";
  return "Channels";
}

function categoriesForRooms(rooms: readonly ChatRoom[]): ChatCategory[] {
  const byLabel = new Map<string, ChatRoom[]>();
  for (const room of rooms) {
    const label = categoryLabelForKind(room.kind);
    const list = byLabel.get(label);
    if (list) list.push(room);
    else byLabel.set(label, [room]);
  }
  const order = ["Channels", "Forums", "Documents", "Direct Messages"];
  const categories: ChatCategory[] = [];
  for (const label of order) {
    const matching = byLabel.get(label);
    if (!matching || matching.length === 0) continue;
    categories.push({
      id: `cat-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      label,
      rooms: matching,
    });
  }
  return categories;
}

function addRoomToCategories(
  categories: ChatCategory[],
  room: ChatRoom,
): ChatCategory[] {
  const label = categoryLabelForKind(room.kind);
  const idx = categories.findIndex((c) => c.label === label);
  if (idx >= 0) {
    return categories.map((c, i) => (i === idx ? { ...c, rooms: [...c.rooms, room] } : c));
  }
  return [...categories, { id: `cat-${categories.length}`, label, rooms: [room] }];
}

function withUpdatedCategories(
  categories: ChatCategory[],
  room: ChatRoom,
): ChatCategory[] {
  return categories.map((category) => {
    if (!category.rooms.some((r) => r.id === room.id)) return category;
    return {
      ...category,
      rooms: category.rooms.map((r) => (r.id === room.id ? room : r)),
    };
  });
}

function removeRoomFromCategories(
  categories: ChatCategory[],
  roomId: string,
): ChatCategory[] {
  return categories.map((category) => {
    if (!category.rooms.some((r) => r.id === roomId)) return category;
    return { ...category, rooms: category.rooms.filter((r) => r.id !== roomId) };
  });
}

function normalizeReplyQuote(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length > 280 ? `${clean.slice(0, 279).trimEnd()}…` : clean;
}

function reduce(ctx: ChatContext, event: ChatEvent, ports: ChatPorts): ChatContext {
  switch (event.type) {
    case "workspaces/hydrateFromRemote": {
      const seen = new Set<string>();
      const workspaces: ChatWorkspace[] = [];
      for (const workspace of event.workspaces) {
        if (workspaces.length >= 50) break;
        if (!workspace.id || seen.has(workspace.id)) continue;
        seen.add(workspace.id);
        workspaces.push(workspace);
      }
      if (workspaces.length === 0) return ctx;
      const requested = event.activeWorkspaceId;
      const existing = ctx.activeWorkspaceId;
      const activeId = workspaces.some((workspace) => workspace.id === requested)
        ? requested!
        : workspaces.some((workspace) => workspace.id === existing)
          ? existing
          : workspaces[0]!.id;
      const active = workspaces.find((workspace) => workspace.id === activeId)!;
      return {
        ...ctx,
        activeWorkspaceId: activeId,
        seed: { ...ctx.seed, workspaces, workspaceName: active.name },
      };
    }

    case "rooms/replaceActive": {
      if (event.workspaceId !== ctx.activeWorkspaceId) return ctx;
      const seen = new Set<string>();
      const rooms = event.rooms.filter((room) => {
        if (!room.id || seen.has(room.id)) return false;
        seen.add(room.id);
        return true;
      });
      const categories = categoriesForRooms(rooms);
      const roomIds = new Set(rooms.map((room) => room.id));
      const defaultRoomId =
        rooms.find((room) => room.id === "general")?.id ??
        rooms.find((room) => room.id === "design")?.id ??
        rooms[0]?.id ??
        null;
      const activeRoomId =
        event.activeRoomId && roomIds.has(event.activeRoomId)
          ? event.activeRoomId
          : ctx.activeRoomId && roomIds.has(ctx.activeRoomId) && !event.resetSession
            ? ctx.activeRoomId
            : defaultRoomId;
      const reset = event.resetSession === true;
      const seed = {
        ...ctx.seed,
        rooms,
        categories,
        ...(reset
          ? {
              messages: {},
              threadReplies: {},
              threads: [],
              threadCount: 0,
              mentionCount: 0,
              pinnedCount: 0,
              primaryThreadParentId: null,
            }
          : {}),
      };
      if (!reset) {
        return {
          ...ctx,
          seed,
          activeRoomId,
          ...(activeRoomId ? {} : { pendingRoomId: null }),
        };
      }
      return {
        ...ctx,
        seed,
        activeRoomId,
        pendingRoomId: null,
        connectedVoiceRoomId: null,
        threadOpen: false,
        activeThreadParentId: null,
        replyTarget: null,
        replyTargetId: null,
        detailsOpen: false,
        roomOverrides: {},
        messagesByRoom: {},
        repliesByParent: {},
        threads: [],
        typingByRoom: {},
        draftsByRoom: {},
      };
    }

    case "rooms/hydrateFromRemote": {
      const incoming = new Map(event.rooms.map((room) => [room.id, room]));
      if (incoming.size === 0) return ctx;
      const seen = new Set<string>();
      const categories = ctx.seed.categories.map((cat) => ({
        ...cat,
        rooms: cat.rooms.map((room) => {
          const remote = incoming.get(room.id);
          if (!remote) return room;
          seen.add(room.id);
          return { ...room, name: remote.name, kind: remote.kind, ...(remote.topic ? { topic: remote.topic } : {}) };
        }),
      }));
      const missing = event.rooms.filter((room) => !seen.has(room.id));
      if (missing.length > 0) {
        for (const room of missing) {
          const label = room.kind === "forum" ? "Forums" : room.kind === "document" ? "Documents" : room.kind === "dm" ? "Direct Messages" : "Channels";
          let cat = categories.find((c) => c.label.toLowerCase() === label.toLowerCase());
          if (!cat) {
            cat = { id: `cat-remote-${label.toLowerCase().replace(/\s+/g, "-")}`, label, rooms: [] };
            categories.push(cat);
          }
          cat.rooms.push(room);
        }
      }
      const rooms = ctx.seed.rooms.map((room) => {
        const remote = incoming.get(room.id);
        return remote
          ? { ...room, name: remote.name, kind: remote.kind, ...(remote.topic ? { topic: remote.topic } : {}) }
          : room;
      });
      for (const room of missing) {
        if (!rooms.some((r) => r.id === room.id)) rooms.push(room);
      }
      return {
        ...ctx,
        seed: { ...ctx.seed, rooms, categories },
      };
    }

    case "messages/hydrateFromRemote": {
      const known: Record<string, ChatMessage[]> = {};
      for (const [roomId, list] of Object.entries(event.messagesByRoom)) {
        if (findRoom(ctx.seed, roomId) || list.length > 0) known[roomId] = list;
      }
      const replies = event.repliesByParent ?? {};
      if (Object.keys(known).length === 0 && Object.keys(replies).length === 0) {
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
            ...(message.reactions ? {} : prev.reactions ? { reactions: prev.reactions } : {}),
            ...(prev.pinned && message.pinned === undefined ? { pinned: true } : {}),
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
          const participants = new Set(parent.thread?.participantIds ?? [parent.authorId]);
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
          ...(message.reactions ? {} : prev.reactions ? { reactions: prev.reactions } : {}),
          ...(message.attachments ? {} : prev.attachments ? { attachments: prev.attachments } : {}),
          ...(prev.pinned && message.pinned === undefined ? { pinned: true } : {}),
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

    case "rooms/upsertRemote": {
      const room = event.room;
      if (!room.id) return ctx;
      const existing = findRoom(ctx.seed, room.id);
      if (existing) {
        const update = (r: ChatRoom): ChatRoom =>
          r.id === room.id
            ? {
                ...r,
                name: room.name || r.name,
                kind: room.kind,
                ...(room.topic !== undefined ? { topic: room.topic } : {}),
              }
            : r;
        return {
          ...ctx,
          seed: {
            ...ctx.seed,
            rooms: ctx.seed.rooms.map(update),
            categories: ctx.seed.categories.map((c) => ({ ...c, rooms: c.rooms.map(update) })),
          },
        };
      }
      const label = categoryLabelForKind(room.kind);
      const categories = ctx.seed.categories.some((c) => c.label === label)
        ? ctx.seed.categories.map((c) =>
            c.label === label ? { ...c, rooms: [...c.rooms, room] } : c,
          )
        : [...ctx.seed.categories, { id: `cat-remote-${label.toLowerCase()}`, label, rooms: [room] }];
      return {
        ...ctx,
        seed: {
          ...ctx.seed,
          rooms: [...ctx.seed.rooms.filter((r) => r.id !== room.id), room],
          categories,
        },
      };
    }

    case "rooms/removeRemote": {
      const roomId = event.roomId;
      const existed =
        ctx.seed.rooms.some((r) => r.id === roomId) ||
        ctx.seed.categories.some((c) => c.rooms.some((r) => r.id === roomId));
      if (!existed) return ctx;
      const messagesByRoom = { ...ctx.messagesByRoom };
      delete messagesByRoom[roomId];
      const seed = {
        ...ctx.seed,
        rooms: ctx.seed.rooms.filter((r) => r.id !== roomId),
        categories: ctx.seed.categories.map((c) => ({
          ...c,
          rooms: c.rooms.filter((r) => r.id !== roomId),
        })),
      };
      const activeRoomId =
        ctx.activeRoomId === roomId ? (findDesignRoom(seed)?.id ?? null) : ctx.activeRoomId;
      return { ...ctx, seed, messagesByRoom, activeRoomId };
    }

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
            ? { author: ref.author, text: ref.text, ...(quote ? { quote } : {}) }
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
      const msg = ctx.messagesByRoom[roomId]?.find((m) => m.id === event.messageId);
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
              thread: { count: existingReplies.length + 1, lastAt: reply.time, unread: false },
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
      return { ...ctx, activeThreadParentId: null, threadOpen: true, detailsOpen: false };

    case "conversation/closeThreads":
      return { ...ctx, threadOpen: false };

    case "conversation/toggleThreads":
      if (ctx.threadOpen) return { ...ctx, threadOpen: false };
      return { ...ctx, activeThreadParentId: null, threadOpen: true, detailsOpen: false };

    case "conversation/toggleDetails": {
      const detailsOpen = !ctx.detailsOpen;
      return { ...ctx, detailsOpen, threadOpen: detailsOpen ? false : ctx.threadOpen };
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
          threads: next.threads.map((t) => (t.id === thread.id ? { ...t, unread: false } : t)),
        };
      }
      return next;
    }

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
      return { ...next, toastMessage: pinned ? "Message pinned" : "Message unpinned" };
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
        nextOverrides[room.id] = { ...ctx.roomOverrides[room.id], unread: 0, mentions: 0 };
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
        if (event.patch.duration !== undefined) merged.duration = event.patch.duration;
        if (event.patch.status !== undefined) merged.status = event.patch.status;
        if (event.patch.progress !== undefined) {
          merged.progress = Math.max(0, Math.min(100, event.patch.progress));
        }
        if (event.patch.sizeBytes !== undefined) merged.sizeBytes = event.patch.sizeBytes;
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
      const nextList = event.typing ? [...list, userId] : list.filter((id) => id !== userId);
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
        ...(event.statusNote !== undefined ? { statusNote: event.statusNote } : {}),
      };
      return { ...ctx, users: { ...ctx.users, [event.userId]: nextUser } };
    }

    case "composer/saveDraft": {
      if (!findRoom(ctx.seed, event.roomId)) return ctx;
      const has = Object.prototype.hasOwnProperty.call(ctx.draftsByRoom, event.roomId);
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
      if (!Object.prototype.hasOwnProperty.call(ctx.draftsByRoom, event.roomId)) return ctx;
      const nextDrafts = { ...ctx.draftsByRoom };
      delete nextDrafts[event.roomId];
      return { ...ctx, draftsByRoom: nextDrafts };
    }

    case "connection/set":
      return ctx.connectionState === event.state
        ? ctx
        : { ...ctx, connectionState: event.state };

    /* ---------------- rooms + voice ---------------- */
    case "room/select":
      return applySelectRoom(ctx, event.roomId);

    case "room/loadCommit": {
      const base = { ...ctx, pendingRoomId: null };
      if (event.toast !== undefined) return finishJump(base, event.roomId, event.toast);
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
        while (ctx.seed.workspaces.some((w) => w.id === `${id}-${suffix}`)) suffix++;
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
      if (!["text", "voice", "dm", "forum", "document"].includes(kind)) return ctx;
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
        connectedVoiceRoomId: kind === "voice" ? room.id : ctx.connectedVoiceRoomId,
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
          userId === ctx.seed.currentUser.id ? `Joined #${room.name}` : ctx.toastMessage,
      };
    }

    case "room/leaveRoom": {
      const room = findRoom(ctx.seed, event.roomId);
      if (!room || !room.memberIds || !room.memberIds.includes(event.userId ?? ctx.seed.currentUser.id)) {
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
      if (removed && Object.prototype.hasOwnProperty.call(messagesByRoom, room.id)) {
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
        activeRoomId: leavingCurrent ? (fallback?.id ?? null) : ctx.activeRoomId,
        pendingRoomId: leavingSelf && ctx.pendingRoomId === room.id ? null : ctx.pendingRoomId,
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
        toastMessage: event.topic ? "Channel topic updated" : "Channel topic cleared",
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
      const room = ctx.activeRoomId ? findRoom(ctx.seed, ctx.activeRoomId) : undefined;
      if (!room) return ctx;
      return {
        ...ctx,
        detailsOpen: false,
        toastMessage:
          room.kind === "dm" ? "Conversation closed — preview only" : `Left #${room.name} — preview only`,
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
          leftId && ctx.activeRoomId === leftId ? (designRoom?.id ?? null) : ctx.activeRoomId,
        toastMessage: "Left the voice room",
      };
    }

    case "room/toggleMic": {
      const micMuted = !ctx.micMuted;
      return { ...ctx, micMuted, toastMessage: micMuted ? "Microphone muted" : "Microphone on" };
    }

    case "room/toggleDeafen": {
      const deafened = !ctx.deafened;
      return { ...ctx, deafened, toastMessage: deafened ? "Audio deafened" : "Audio restored" };
    }

    /* ---------------- search ---------------- */
    case "search/open":
      return { ...ctx, searchQuery: DEFAULT_SEARCH, searchScope: "all", searchOpen: true };

    case "search/openMentions":
      return { ...ctx, searchQuery: "", searchScope: "messages", searchOpen: true };

    case "search/setQuery":
      return { ...ctx, searchQuery: event.query };

    case "search/setScope":
      return { ...ctx, searchScope: event.scope };

    case "search/close":
      return { ...ctx, searchOpen: false };

    /* ---------------- settings + chrome ---------------- */
    case "settings/open":
      return openSettingsState(ctx, event.section);

    case "settings/close":
      return { ...ctx, settingsOpen: false };

    case "settings/syncSection":
      return { ...ctx, settingsSection: event.section };

    case "settings/save": {
      const meId = ctx.seed.currentUser.id;
      const me = ctx.users[meId];
      return {
        ...ctx,
        users: me ? { ...ctx.users, [meId]: { ...me, name: event.name } } : ctx.users,
        toastMessage: "Profile saved",
      };
    }

    case "settings/fromUrl": {
      if (!ctx.live || !event.section) return ctx;
      return {
        ...ctx,
        settingsSection: event.section,
        settingsOpen: true,
        searchOpen: event.initial ? false : ctx.searchOpen,
      };
    }

    case "chrome/signOut":
      return { ...ctx, settingsOpen: false, toastMessage: "Signed out — demo only" };

    case "chrome/keyDown":
      return applyKeyDown(ctx, event);

    /* ---------------- mobile sidebar drawer ---------------- */
    case "sidebar/open":
      return { ...ctx, sidebarOpen: true };

    case "sidebar/close":
      return { ...ctx, sidebarOpen: false };

    case "sidebar/selectRoom":
      return applySelectRoom(ctx, event.roomId);

    case "sidebar/showThreads":
      return { ...ctx, sidebarOpen: false, activeThreadParentId: null, threadOpen: true, detailsOpen: false };

    case "sidebar/openMentions":
      return {
        ...ctx,
        sidebarOpen: false,
        searchQuery: "",
        searchScope: "messages",
        searchOpen: true,
      };

    case "sidebar/openSettings":
      return { ...openSettingsState(ctx, event.section), sidebarOpen: false };

    case "sidebar/openSearch":
      return {
        ...ctx,
        sidebarOpen: false,
        searchQuery: DEFAULT_SEARCH,
        searchScope: "all",
        searchOpen: true,
      };

    /* ---------------- toast + lifecycle ---------------- */
    case "toast/set":
      return { ...ctx, toastMessage: event.message };

    case "toast/clear":
    case "toast/dismiss":
      return ctx.toastMessage === null ? ctx : { ...ctx, toastMessage: null };

    case "nav/warm":
      return ctx.navWarm ? ctx : { ...ctx, navWarm: true };
  }
}

export function createChatStore(options: ChatStoreOptions = {}): ChatStore {
  const seed = options.seed ?? buildChatSeed();
  const ports = resolveChatPorts(options.ports);
  let state = createInitialContext(seed, options);
  let timerHandle: ReturnType<ChatPorts["scheduler"]["setTimeout"]> | null = null;
  let disposed = false;
  const events: ChatEvent[] = [];
  const emitter = new ChatEventEmitter();
  const listeners = new Set<(ctx: ChatContext, event: ChatEvent | null) => void>();

  const clearLoadTimer = () => {
    if (timerHandle !== null) {
      ports.scheduler.clearTimeout(timerHandle);
      timerHandle = null;
    }
  };

  const syncSettingsUrl = (section: SettingsSectionId | null) => {
    if (!state.live) return;
    try {
      const href = ports.url.getHref();
      if (!href) return;
      const url = new URL(href);
      if (section) {
        url.searchParams.set("settings", section);
      } else if (url.searchParams.has("settings")) {
        url.searchParams.delete("settings");
      } else {
        return;
      }
      ports.url.replaceHref(url.toString());
    } catch {
      /* History can be unavailable in sandboxed frames. */
    }
  };

  const writeLinkFragment = (fragment: string) => {
    try {
      const href = ports.url.getHref();
      if (!href) return;
      const url = new URL(href);
      const link = `${url.origin}${url.pathname}#${fragment}`;
      const result = ports.clipboard.writeText(link);
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      /* URL/clipboard can be unavailable. */
    }
  };

  const writeChannelLink = (room: ChatRoom) => {
    writeLinkFragment(room.id);
  };

  const scheduleLoadCommit = (roomId: string, toast?: string) => {
    timerHandle = ports.scheduler.setTimeout(() => {
      timerHandle = null;
      if (disposed) return;
      dispatch(toast !== undefined ? { type: "room/loadCommit", roomId, toast } : { type: "room/loadCommit", roomId });
    }, ROOM_LOAD_MS);
  };

  const dispatch = (event: ChatEvent): void => {
    if (disposed) return;
    const prev = state;
    const next = reduce(prev, event, ports);
    if (next === prev) return;
    state = next;

    switch (event.type) {
      case "settings/open":
      case "settings/syncSection":
      case "sidebar/openSettings":
        syncSettingsUrl(next.settingsSection);
        break;
      case "settings/close":
      case "chrome/signOut":
        syncSettingsUrl(null);
        break;
      case "room/copyLink": {
        const room = next.activeRoomId ? findRoom(next.seed, next.activeRoomId) : undefined;
        if (room) writeChannelLink(room);
        break;
      }
      case "conversation/copyMessageLink": {
        const location = findMessageLocation(next, event.messageId);
        if (location) writeLinkFragment(`${location.roomId}/message/${event.messageId}`);
        break;
      }
      case "room/select":
      case "sidebar/selectRoom": {
        clearLoadTimer();
        if (next.pendingRoomId === event.roomId) scheduleLoadCommit(event.roomId);
        break;
      }
      case "room/searchResult": {
        const target = findRoom(next.seed, event.result.roomId);
        if (!target) break;
        clearLoadTimer();
        if (next.pendingRoomId === target.id) {
          const author = next.users[event.result.authorId]?.name ?? "Unknown member";
          scheduleLoadCommit(target.id, `Jumped to ${event.result.roomLabel} · ${author}`);
        }
        break;
      }
      case "conversation/selectThread":
      case "room/leaveVoice":
      case "room/loadCommit":
      case "room/create":
      case "room/leaveRoom":
        clearLoadTimer();
        break;
    }

    events.push(event);
    emitter.emit(event);
    for (const listener of [...listeners]) listener(state, event);
  };

  const actions: ChatActions = {
    clearReply: () => dispatch({ type: "conversation/clearReply" }),
    sendMessage: (roomId, text, attachment) =>
      dispatch({ type: "conversation/sendMessage", roomId, text, attachment }),
    toggleReaction: (messageId, emoji) =>
      dispatch({ type: "conversation/toggleReaction", messageId, emoji }),
    setReply: (messageId, quote) =>
      dispatch({ type: "conversation/setReply", messageId, quote }),
    sendReply: (parentId, text) => dispatch({ type: "conversation/sendReply", parentId, text }),
    openThread: (messageId) => dispatch({ type: "conversation/openThread", messageId }),
    showThreadList: () => dispatch({ type: "conversation/showThreadList" }),
    closeThreads: () => dispatch({ type: "conversation/closeThreads" }),
    toggleThreads: () => dispatch({ type: "conversation/toggleThreads" }),
    toggleDetails: () => dispatch({ type: "conversation/toggleDetails" }),
    selectThread: (parentId) => dispatch({ type: "conversation/selectThread", parentId }),
    editMessage: (messageId, text) =>
      dispatch({ type: "conversation/editMessage", messageId, text }),
    deleteMessage: (messageId) => dispatch({ type: "conversation/deleteMessage", messageId }),
    togglePin: (messageId) => dispatch({ type: "conversation/togglePin", messageId }),
    copyMessageLink: (messageId) =>
      dispatch({ type: "conversation/copyMessageLink", messageId }),
    markRead: (roomId) => dispatch({ type: "conversation/markRead", roomId }),
    markUnread: (roomId) => dispatch({ type: "conversation/markUnread", roomId }),
    clearUnread: () => dispatch({ type: "conversation/clearUnread" }),
    updateAttachment: (messageId, attachmentId, patch) =>
      dispatch({ type: "attachment/update", messageId, attachmentId, patch }),
    setTyping: (roomId, typing, userId) =>
      dispatch({ type: "typing/set", roomId, typing, userId }),
    clearTyping: (roomId) => dispatch({ type: "typing/clearRoom", roomId }),
    setPresence: (userId, presence, statusNote) =>
      dispatch({ type: "presence/set", userId, presence, statusNote }),
    saveDraft: (roomId, text) => dispatch({ type: "composer/saveDraft", roomId, text }),
    clearDraft: (roomId) => dispatch({ type: "composer/clearDraft", roomId }),
    setConnectionState: (state) => dispatch({ type: "connection/set", state }),
    applyRemoteMessage: (roomId, message) =>
      dispatch({ type: "messages/applyRemote", roomId, message }),
    deleteRemoteMessage: (roomId, messageId) =>
      dispatch({ type: "messages/deleteRemote", roomId, messageId }),
    removeLocalMessage: (roomId, messageId) =>
      dispatch({ type: "messages/removeLocal", roomId, messageId }),
    markLocalMessageFailed: (messageId) =>
      dispatch({ type: "messages/markLocalFailed", messageId }),
    upsertRemoteRoom: (room) => dispatch({ type: "rooms/upsertRemote", room }),
    removeRemoteRoom: (roomId) => dispatch({ type: "rooms/removeRemote", roomId }),
    selectRoom: (roomId) => dispatch({ type: "room/select", roomId }),
    createWorkspace: (name, id) => dispatch({ type: "workspace/create", name, id }),
    createRoom: (name, options = {}) =>
      dispatch({
        type: "room/create",
        name,
        kind: options.kind,
        topic: options.topic,
        id: options.id,
        memberIds: options.memberIds,
      }),
    joinRoom: (roomId, userId) => dispatch({ type: "room/join", roomId, userId }),
    leaveRoom: (roomId, userId) => dispatch({ type: "room/leaveRoom", roomId, userId }),
    cancelRoomLoad: () => {
      clearLoadTimer();
      dispatch({ type: "room/loadCancel" });
    },
    selectSearchResult: (result) => dispatch({ type: "room/searchResult", result }),
    selectWorkspace: (workspaceId) => dispatch({ type: "room/workspaceSelect", workspaceId }),
    saveRoomTopic: (topic) => dispatch({ type: "room/topicSave", topic }),
    setRoomNotify: (mode) => dispatch({ type: "room/notifySet", mode }),
    copyChannelLink: () => dispatch({ type: "room/copyLink" }),
    leaveChannel: () => dispatch({ type: "room/leaveChannel" }),
    leaveVoice: () => dispatch({ type: "room/leaveVoice" }),
    toggleMic: () => dispatch({ type: "room/toggleMic" }),
    toggleDeafen: () => dispatch({ type: "room/toggleDeafen" }),
    openSearch: () => dispatch({ type: "search/open" }),
    openMentions: () => dispatch({ type: "search/openMentions" }),
    setSearchQuery: (query) => dispatch({ type: "search/setQuery", query }),
    setSearchScope: (scope) => dispatch({ type: "search/setScope", scope }),
    closeSearch: () => dispatch({ type: "search/close" }),
    openSettings: (section) => dispatch({ type: "settings/open", section }),
    closeSettings: () => dispatch({ type: "settings/close" }),
    syncSettingsSection: (section) => dispatch({ type: "settings/syncSection", section }),
    saveSettings: (name) => dispatch({ type: "settings/save", name }),
    signOut: () => dispatch({ type: "chrome/signOut" }),
    openSidebar: () => dispatch({ type: "sidebar/open" }),
    closeSidebar: () => dispatch({ type: "sidebar/close" }),
    selectFromSidebar: (roomId) => dispatch({ type: "sidebar/selectRoom", roomId }),
    threadsFromSidebar: () => dispatch({ type: "sidebar/showThreads" }),
    mentionsFromSidebar: () => dispatch({ type: "sidebar/openMentions" }),
    settingsFromSidebar: (section) => dispatch({ type: "sidebar/openSettings", section }),
    toastFromSettings: (message) => dispatch({ type: "toast/set", message }),
    searchFromSidebar: () => dispatch({ type: "sidebar/openSearch" }),
    setToast: (message) => dispatch({ type: "toast/set", message }),
    clearToast: () => dispatch({ type: "toast/clear" }),
    dismissToast: () => dispatch({ type: "toast/dismiss" }),
    warmNav: () => dispatch({ type: "nav/warm" }),
    syncSettingsFromUrl: (initial = false) => {
      if (!state.live) return;
      const section = readSettingsSection(ports);
      if (!section) return;
      dispatch({ type: "settings/fromUrl", section, initial });
    },
  };

  // Per-store cached view: repeated reads without dispatch return the same
  // object/slices; memoized selectors keep unchanged slices stable across
  // dispatches even though `state` is a fresh context object.
  let cachedView: {
    ctx: ChatContext;
    timer: ReturnType<ChatPorts["scheduler"]["setTimeout"]> | null;
    view: ChatView;
  } | null = null;
  const getView = (): ChatView => {
    if (cachedView && cachedView.ctx === state && cachedView.timer === timerHandle) {
      return cachedView.view;
    }
    const view = selectChatView(state, { roomLoadTimer: timerHandle });
    cachedView = { ctx: state, timer: timerHandle, view };
    return view;
  };

  const store: ChatStore = {
    getContext: () => state,
    getView,
    select: (selector) => selector(state),
    getEvents: () => events,
    dispatch,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    onEvent: (listener) => emitter.on(listener),
    handleKeyDown: (key, mods = {}) => {
      const prevent = (!!mods.metaKey || !!mods.ctrlKey) && key.toLowerCase() === "k";
      dispatch({ type: "chrome/keyDown", key, metaKey: mods.metaKey, ctrlKey: mods.ctrlKey });
      return prevent;
    },
    cancelRoomLoad: actions.cancelRoomLoad,
    dispose: () => {
      disposed = true;
      clearLoadTimer();
      listeners.clear();
      emitter.clear();
      cachedView = null;
    },
    actions,
  };

  // Deep-link ?settings=<section> (live route only, SSR-safe via URL port).
  if (state.live) {
    const section = readSettingsSection(ports);
    if (section) dispatch({ type: "settings/fromUrl", section, initial: true });
  }

  return store;
}
