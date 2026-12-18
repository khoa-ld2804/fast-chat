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
  type ChatInitOptions,
  type ChatMessage,
  type ChatRoom,
  type ChatSearchResultView,
  type ChatSeed,
  type ChatThreadSummaryView,
  type SearchScope,
  type SettingsSectionId,
} from "./types";

export interface ChatStoreOptions extends ChatInitOptions {
  seed?: ChatSeed;
  ports?: Partial<ChatPorts>;
}

export interface ChatActions {
  /* conversation */
  clearReply(): void;
  sendMessage(roomId: string, text: string, attachment?: ChatAttachment): void;
  toggleReaction(messageId: string, emoji: string): void;
  setReply(messageId: string): void;
  sendReply(parentId: string, text: string): void;
  openThread(messageId: string): void;
  showThreadList(): void;
  closeThreads(): void;
  toggleThreads(): void;
  toggleDetails(): void;
  selectThread(parentId: string): void;
  /* rooms + voice */
  selectRoom(roomId: string): void;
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

function reduce(ctx: ChatContext, event: ChatEvent, ports: ChatPorts): ChatContext {
  switch (event.type) {
    /* ---------------- conversation ---------------- */
    case "conversation/clearReply":
      return { ...ctx, replyTarget: null, replyTargetId: null };

    case "conversation/sendMessage": {
      const me = ctx.users[ctx.seed.currentUser.id] ?? ctx.seed.currentUser;
      const replyId = ctx.replyTargetId;
      const ref = ctx.replyTarget;
      const message: ChatMessage = {
        id: `m-local-${ports.clock.now().toString(36)}`,
        authorId: me.id,
        time: ports.clock.nowLabel(),
        day: "Today",
        text: event.text,
        replyTo: replyId && ref ? { author: ref.author, text: ref.text } : null,
        attachments: event.attachment ? [event.attachment] : undefined,
      };
      const roomId = event.roomId;
      return {
        ...ctx,
        messagesByRoom: {
          ...ctx.messagesByRoom,
          [roomId]: [...(ctx.messagesByRoom[roomId] ?? []), message],
        },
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
      return {
        ...ctx,
        replyTargetId: event.messageId,
        replyTarget: {
          author: ctx.users[msg.authorId]?.name ?? "Unknown member",
          text: msg.text,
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

  const writeChannelLink = (room: ChatRoom) => {
    try {
      const href = ports.url.getHref();
      if (!href) return;
      const url = new URL(href);
      const link = `${url.origin}${url.pathname}#${room.id}`;
      const result = ports.clipboard.writeText(link);
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      /* URL/clipboard can be unavailable. */
    }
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
    setReply: (messageId) => dispatch({ type: "conversation/setReply", messageId }),
    sendReply: (parentId, text) => dispatch({ type: "conversation/sendReply", parentId, text }),
    openThread: (messageId) => dispatch({ type: "conversation/openThread", messageId }),
    showThreadList: () => dispatch({ type: "conversation/showThreadList" }),
    closeThreads: () => dispatch({ type: "conversation/closeThreads" }),
    toggleThreads: () => dispatch({ type: "conversation/toggleThreads" }),
    toggleDetails: () => dispatch({ type: "conversation/toggleDetails" }),
    selectThread: (parentId) => dispatch({ type: "conversation/selectThread", parentId }),
    selectRoom: (roomId) => dispatch({ type: "room/select", roomId }),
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
