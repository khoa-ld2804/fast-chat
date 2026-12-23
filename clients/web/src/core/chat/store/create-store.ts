/* Chat store lifecycle wrapper: wires initial state, the pure reducer, ports,
 * timer side effects, event emitter, cached view, and the public actions. */
import { ROOM_LOAD_MS } from "../../../lib/room-load";
import { createInitialContext, findRoom, type ChatContext } from "../context";
import { ChatEventEmitter, type ChatEvent } from "../events";
import { resolveChatPorts, type ChatPorts } from "../ports";
import { buildChatSeed } from "../seed";
import { selectChatView, type ChatView } from "../selectors";
import { readSettingsSection } from "./helpers/navigation";
import { findMessageLocation } from "./helpers/messages";
import { reduce } from "./reducers";
import type { ChatActions, ChatStore, ChatStoreOptions } from "./types";
import type { ChatRoom, SettingsSectionId } from "../types";

export function createChatStore(options: ChatStoreOptions = {}): ChatStore {
  const seed = options.seed ?? buildChatSeed();
  const ports = resolveChatPorts(options.ports);
  let state = createInitialContext(seed, options);
  let timerHandle: ReturnType<ChatPorts["scheduler"]["setTimeout"]> | null =
    null;
  let disposed = false;
  const events: ChatEvent[] = [];
  const emitter = new ChatEventEmitter();
  const listeners = new Set<
    (ctx: ChatContext, event: ChatEvent | null) => void
  >();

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
      dispatch(
        toast !== undefined
          ? { type: "room/loadCommit", roomId, toast }
          : { type: "room/loadCommit", roomId },
      );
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
        const room = next.activeRoomId
          ? findRoom(next.seed, next.activeRoomId)
          : undefined;
        if (room) writeChannelLink(room);
        break;
      }
      case "conversation/copyMessageLink": {
        const location = findMessageLocation(next, event.messageId);
        if (location)
          writeLinkFragment(`${location.roomId}/message/${event.messageId}`);
        break;
      }
      case "room/select":
      case "sidebar/selectRoom": {
        clearLoadTimer();
        if (next.pendingRoomId === event.roomId)
          scheduleLoadCommit(event.roomId);
        break;
      }
      case "room/searchResult": {
        const target = findRoom(next.seed, event.result.roomId);
        if (!target) break;
        clearLoadTimer();
        if (next.pendingRoomId === target.id) {
          const author =
            next.users[event.result.authorId]?.name ?? "Unknown member";
          scheduleLoadCommit(
            target.id,
            `Jumped to ${event.result.roomLabel} · ${author}`,
          );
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
    sendReply: (parentId, text) =>
      dispatch({ type: "conversation/sendReply", parentId, text }),
    openThread: (messageId) =>
      dispatch({ type: "conversation/openThread", messageId }),
    showThreadList: () => dispatch({ type: "conversation/showThreadList" }),
    closeThreads: () => dispatch({ type: "conversation/closeThreads" }),
    toggleThreads: () => dispatch({ type: "conversation/toggleThreads" }),
    toggleDetails: () => dispatch({ type: "conversation/toggleDetails" }),
    selectThread: (parentId) =>
      dispatch({ type: "conversation/selectThread", parentId }),
    editMessage: (messageId, text) =>
      dispatch({ type: "conversation/editMessage", messageId, text }),
    deleteMessage: (messageId) =>
      dispatch({ type: "conversation/deleteMessage", messageId }),
    togglePin: (messageId) =>
      dispatch({ type: "conversation/togglePin", messageId }),
    copyMessageLink: (messageId) =>
      dispatch({ type: "conversation/copyMessageLink", messageId }),
    markRead: (roomId) => dispatch({ type: "conversation/markRead", roomId }),
    markUnread: (roomId) =>
      dispatch({ type: "conversation/markUnread", roomId }),
    clearUnread: () => dispatch({ type: "conversation/clearUnread" }),
    updateAttachment: (messageId, attachmentId, patch) =>
      dispatch({ type: "attachment/update", messageId, attachmentId, patch }),
    setTyping: (roomId, typing, userId) =>
      dispatch({ type: "typing/set", roomId, typing, userId }),
    clearTyping: (roomId) => dispatch({ type: "typing/clearRoom", roomId }),
    setPresence: (userId, presence, statusNote) =>
      dispatch({ type: "presence/set", userId, presence, statusNote }),
    saveDraft: (roomId, text) =>
      dispatch({ type: "composer/saveDraft", roomId, text }),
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
    removeRemoteRoom: (roomId) =>
      dispatch({ type: "rooms/removeRemote", roomId }),
    selectRoom: (roomId) => dispatch({ type: "room/select", roomId }),
    createWorkspace: (name, id) =>
      dispatch({ type: "workspace/create", name, id }),
    createRoom: (name, options = {}) =>
      dispatch({
        type: "room/create",
        name,
        kind: options.kind,
        topic: options.topic,
        id: options.id,
        memberIds: options.memberIds,
      }),
    joinRoom: (roomId, userId) =>
      dispatch({ type: "room/join", roomId, userId }),
    leaveRoom: (roomId, userId) =>
      dispatch({ type: "room/leaveRoom", roomId, userId }),
    cancelRoomLoad: () => {
      clearLoadTimer();
      dispatch({ type: "room/loadCancel" });
    },
    selectSearchResult: (result) =>
      dispatch({ type: "room/searchResult", result }),
    selectWorkspace: (workspaceId) =>
      dispatch({ type: "room/workspaceSelect", workspaceId }),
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
    syncSettingsSection: (section) =>
      dispatch({ type: "settings/syncSection", section }),
    saveSettings: (name) => dispatch({ type: "settings/save", name }),
    signOut: () => dispatch({ type: "chrome/signOut" }),
    openSidebar: () => dispatch({ type: "sidebar/open" }),
    closeSidebar: () => dispatch({ type: "sidebar/close" }),
    selectFromSidebar: (roomId) =>
      dispatch({ type: "sidebar/selectRoom", roomId }),
    threadsFromSidebar: () => dispatch({ type: "sidebar/showThreads" }),
    mentionsFromSidebar: () => dispatch({ type: "sidebar/openMentions" }),
    settingsFromSidebar: (section) =>
      dispatch({ type: "sidebar/openSettings", section }),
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
    if (
      cachedView &&
      cachedView.ctx === state &&
      cachedView.timer === timerHandle
    ) {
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
      const prevent =
        (!!mods.metaKey || !!mods.ctrlKey) && key.toLowerCase() === "k";
      dispatch({
        type: "chrome/keyDown",
        key,
        metaKey: mods.metaKey,
        ctrlKey: mods.ctrlKey,
      });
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
