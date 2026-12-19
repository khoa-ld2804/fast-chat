/* Qwik adapter for the framework-agnostic chat store.
 * Keeps the store out of component/UI modules: components receive a plain
 * serializable view-model snapshot plus QRL action callbacks. */

import {
  $,
  isBrowser,
  noSerialize,
  useConstant,
  useOnDocument,
  useStore,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
} from "@qwik.dev/core";
import { changedKeys, createBatcher } from "~/data/reactive";
import { defaultClock, defaultScheduler, type ChatPorts, type ClipboardPort, type UrlPort } from "~/core/chat/ports";
import { buildChatSeed } from "~/core/chat/seed";
import type { ChatView } from "~/core/chat/selectors";
import { createChatStore, type ChatStore, type CreateRoomInput } from "~/core/chat/store";
import type { ChatApi } from "~/core/api/types";
import { attachChatApiSink, type ChatApiSinkHandle } from "~/data/api/chat-sink";
import {
  ensureMockApiSession,
  getMockApi,
  wireMockPreferences,
} from "~/data/api/qwik";
import { isRemoteMode } from "~/data/api/remote-config";
import {
  attachRemoteBridge,
  hydrateChatFromRemote,
  type ChatRemoteBridge,
} from "./remote-bridge";
import type {
  ChannelNotifyMode,
  ChatAttachment,
  ChatInitOptions,
  ChatMessage,
  ChatReplyRef,
  ChatRoom,
  ChatSearchResultView,
  ChatSeed,
  ChatThreadSummaryView,
  ChatUser,
  ChatVoiceParticipant,
  ChatWorkspace,
  ConnectionState,
  EmptyStateRoom,
  SearchScope,
  SettingsSectionId,
} from "~/core/chat/types";

const browserUrlPort: UrlPort = {
  getHref: () => {
    if (typeof window === "undefined") return null;
    try {
      return window.location.href;
    } catch {
      return null;
    }
  },
  replaceHref: (href) => {
    if (typeof window === "undefined") return;
    try {
      window.history.replaceState(null, "", href);
    } catch {
      /* History can be unavailable in sandboxed frames. */
    }
  },
};

const browserClipboardPort: ClipboardPort = {
  writeText: (text) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    return navigator.clipboard.writeText(text);
  },
};

const qwikPorts: ChatPorts = {
  clock: defaultClock,
  scheduler: defaultScheduler,
  url: browserUrlPort,
  clipboard: browserClipboardPort,
};

/** Serializable view-model consumed by WorkspaceView. */
export interface ChatWorkspaceViewData {
  SEED: ChatSeed;
  live: boolean;
  navWarm: boolean;
  workspaceList: ChatWorkspace[];
  activeWorkspaceId: string;
  activeWorkspaceName: string;
  activeRoomId: string | null;
  activeRoom: ChatRoom | null;
  pendingRoomId: string | null;
  pendingRoom: ChatRoom | null;
  connectedVoiceRoomId: string | null;
  connectedVoiceRoom: ChatRoom | null;
  threadOpen: boolean;
  activeThreadParentId: string | null;
  searchOpen: boolean;
  searchQuery: string;
  searchScope: SearchScope;
  settingsOpen: boolean;
  settingsSection: SettingsSectionId;
  detailsOpen: boolean;
  sidebarOpen: boolean;
  micMuted: boolean;
  deafened: boolean;
  replyTarget: ChatReplyRef | null;
  toastMessage: string | null;
  usersView: Record<string, ChatUser>;
  currentUser: ChatUser;
  activeRoomNotify: ChannelNotifyMode;
  activeRoomMembers: ChatUser[];
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  activeMessages: ChatMessage[];
  voiceMessages: ChatMessage[];
  threadsView: ChatThreadSummaryView[];
  activeParentMessage: ChatMessage | null;
  activeReplies: ChatMessage[];
  inVoice: boolean;
  recentRooms: EmptyStateRoom[];
  designRoom: ChatRoom | undefined;
  mayaDmRoom: ChatRoom | undefined;
  /* Product-complete additive slices (connection, drafts, typing, pins, unread). */
  connectionState: ConnectionState;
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

export interface ChatWorkspaceActions {
  onClearReply$: QRL<() => void>;
  onSendMessage$: QRL<(roomId: string, text: string, attachment?: ChatAttachment) => void>;
  onToggleReaction$: QRL<(messageId: string, emoji: string) => void>;
  onSetReply$: QRL<(messageId: string, quote?: string) => void>;
  onSendReply$: QRL<(parentId: string, text: string) => void>;
  onOpenThread$: QRL<(messageId: string) => void>;
  onShowThreadList$: QRL<() => void>;
  onCloseThreads$: QRL<() => void>;
  onToggleThreads$: QRL<() => void>;
  onToggleDetails$: QRL<() => void>;
  onSelectThread$: QRL<(parentId: string) => void>;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onSelectSearchResult$: QRL<(result: ChatSearchResultView) => void>;
  onSelectWorkspace$: QRL<(workspaceId: string) => void>;
  onSaveRoomTopic$: QRL<(topic: string) => void>;
  onSetRoomNotify$: QRL<(mode: ChannelNotifyMode) => void>;
  onCopyChannelLink$: QRL<() => void>;
  onLeaveChannel$: QRL<() => void>;
  onLeaveVoice$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  onOpenMentions$: QRL<() => void>;
  onSearchQueryChange$: QRL<(query: string) => void>;
  onSearchScopeChange$: QRL<(scope: SearchScope) => void>;
  onCloseSearch$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onCloseSettings$: QRL<() => void>;
  onSyncSettingsSection$: QRL<(section: SettingsSectionId) => void>;
  onSaveSettings$: QRL<(name: string) => void>;
  onSignOut$: QRL<() => void>;
  onOpenSidebar$: QRL<() => void>;
  onCloseSidebar$: QRL<() => void>;
  onSelectFromSidebar$: QRL<(roomId: string) => void>;
  onThreadsFromSidebar$: QRL<() => void>;
  onMentionsFromSidebar$: QRL<() => void>;
  onSettingsFromSidebar$: QRL<(section?: SettingsSectionId) => void>;
  onToast$: QRL<(message: string) => void>;
  onDismissToast$: QRL<() => void>;
  onSearchFromSidebar$: QRL<() => void>;
  /* Product-complete actions (messages, presence/typing, workspaces/rooms). */
  onEditMessage$: QRL<(messageId: string, text: string) => void>;
  onDeleteMessage$: QRL<(messageId: string) => void>;
  onTogglePin$: QRL<(messageId: string) => void>;
  onCopyMessageLink$: QRL<(messageId: string) => void>;
  onMarkRead$: QRL<(roomId?: string) => void>;
  onMarkUnread$: QRL<(roomId?: string) => void>;
  onTypingChange$: QRL<(roomId: string, typing: boolean) => void>;
  onSaveDraft$: QRL<(roomId: string, text: string) => void>;
  onClearDraft$: QRL<(roomId: string) => void>;
  onSetConnection$: QRL<(state: ConnectionState) => void>;
  onSetPresence$: QRL<(userId: string, presence: ChatUser["presence"], statusNote?: string) => void>;
  onCreateWorkspace$: QRL<(name: string, initials?: string) => void>;
  onCreateRoom$: QRL<(name: string, options?: CreateRoomInput) => void>;
  onJoinRoom$: QRL<(roomId: string, userId?: string) => void>;
  onLeaveRoom$: QRL<(roomId: string, userId?: string) => void>;
}

export interface ChatWorkspaceAdapter {
  view: ChatWorkspaceViewData;
  actions: ChatWorkspaceActions;
}

/** Optional adapter wiring; `api` enables fire-and-forget mock API mirroring. */
export interface ChatWorkspaceAdapterOptions extends ChatInitOptions {
  api?: ChatApi;
}

function initOptions(props: ChatInitOptions): ChatInitOptions {
  return {
    template: props.template,
    initialRoomId: props.initialRoomId,
    initialThreadOpen: props.initialThreadOpen,
    initialThreadParentId: props.initialThreadParentId,
    initialSearchOpen: props.initialSearchOpen,
    initialVoice: props.initialVoice,
    initialSettingsOpen: props.initialSettingsOpen,
    initialToast: props.initialToast,
  };
}

function createWorkspaceStore(options: ChatInitOptions): ChatStore {
  return createChatStore({ ...options, seed: buildChatSeed(), ports: qwikPorts });
}


function snapshotView(view: ChatView): ChatWorkspaceViewData {
  return {
    SEED: view.SEED,
    live: view.live,
    navWarm: view.navWarm,
    workspaceList: view.workspaceList,
    activeWorkspaceId: view.activeWorkspaceId,
    activeWorkspaceName: view.activeWorkspaceName,
    activeRoomId: view.activeRoomId,
    activeRoom: view.activeRoom,
    pendingRoomId: view.pendingRoomId,
    pendingRoom: view.pendingRoom,
    connectedVoiceRoomId: view.connectedVoiceRoomId,
    connectedVoiceRoom: view.connectedVoiceRoom,
    threadOpen: view.threadOpen,
    activeThreadParentId: view.activeThreadParentId,
    searchOpen: view.searchOpen,
    searchQuery: view.searchQuery,
    searchScope: view.searchScope,
    settingsOpen: view.settingsOpen,
    settingsSection: view.settingsSection,
    detailsOpen: view.detailsOpen,
    sidebarOpen: view.sidebarOpen,
    micMuted: view.micMuted,
    deafened: view.deafened,
    replyTarget: view.replyTarget,
    toastMessage: view.toastMessage,
    usersView: view.usersView,
    currentUser: view.currentUser,
    activeRoomNotify: view.activeRoomNotify,
    activeRoomMembers: view.activeRoomMembers,
    voiceParticipants: view.voiceParticipants,
    activeMessages: view.activeMessages,
    voiceMessages: view.voiceMessages,
    threadsView: view.threadsView,
    activeParentMessage: view.activeParentMessage,
    activeReplies: view.activeReplies,
    inVoice: view.inVoice,
    recentRooms: view.recentRooms,
    designRoom: view.designRoom,
    mayaDmRoom: view.mayaDmRoom,
    connectionState: view.connectionState,
    draftsByRoom: view.draftsByRoom,
    activeDraft: view.activeDraft,
    typingByRoom: view.typingByRoom,
    activeTypingUserIds: view.activeTypingUserIds,
    activeTypingUsers: view.activeTypingUsers,
    activePinnedMessages: view.activePinnedMessages,
    activePinnedIds: view.activePinnedIds,
    unreadByRoom: view.unreadByRoom,
    unreadCount: view.unreadCount,
    unreadMentions: view.unreadMentions,
  };
}

interface StoreRuntime {
  store?: NoSerialize<ChatStore>;
  api?: NoSerialize<ChatApi>;
  bridge?: NoSerialize<ChatRemoteBridge>;
}

/**
 * Per-workspace Qwik controller. SSR renders from an ephemeral store snapshot
 * (serializable plain data); the browser-only visible task creates and owns
 * the live store, wires URL/clipboard ports, keyboard + popstate listeners and
 * nav-warm lifecycle.
 */
export function useChatWorkspace(
  props: ChatInitOptions,
  options: { api?: ChatApi } = {},
): ChatWorkspaceAdapter {
  const initial = useConstant(() => {
    const store = createWorkspaceStore(initOptions(props));
    const data = snapshotView(store.getView());
    store.dispose();
    return data;
  });
  const view = useStore<ChatWorkspaceViewData>(initial);
  const runtime = useStore<StoreRuntime>(
    options.api ? { api: noSerialize(options.api) } : {},
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const store = createWorkspaceStore(initOptions(props));
    // Browser-only wiring: the API is a function graph and must never be
    // stored in serializable state; obtain the singleton inside this task.
    const api = runtime.api ?? getMockApi();
    const remote = isRemoteMode();
    const apiSink: ChatApiSinkHandle | null = remote ? null : attachChatApiSink(store, api);
    let disposed = false;
    runtime.store = noSerialize(store);
    runtime.bridge = undefined;
    void ensureMockApiSession(api).then(() => {
      if (disposed) return;
      wireMockPreferences(api);
    });

    if (remote) {
      void hydrateChatFromRemote(store, api, () => disposed).then((result) => {
        if (disposed || !result) return;
        const bridge = attachRemoteBridge({
          store,
          api,
          userId: result.userId,
          roomIds: result.roomIds,
        });
        runtime.bridge = noSerialize(bridge);
        const activeRoomId = store.getContext().activeRoomId;
        if (activeRoomId) bridge.markRead(activeRoomId);
      });
    }

    // Plain baseline of what the proxy currently holds. The store wraps
    // `initial` in place, so keep a shallow copy of its values.
    let baseline: ChatWorkspaceViewData = { ...initial };
    const target = view as unknown as Record<string, unknown>;
    const commit = () => {
      const next = snapshotView(store.getView());
      const keys = changedKeys(baseline, next);
      if (keys.length === 0) return;
      const source = next as unknown as Record<string, unknown>;
      for (const key of keys) {
        if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
        else delete target[key];
      }
      baseline = next;
    };
    // Coalesce bursts of store dispatches into one proxy update per microtask.
    const batch = createBatcher(commit);
    commit();
    const unsubscribe = store.subscribe(() => batch.schedule());

    const onPopState = () => {
      store.actions.syncSettingsFromUrl();
    };
    window.addEventListener("popstate", onPopState);

    const warm = () => store.actions.warmNav();
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(warm, { timeout: 300 });
    } else {
      timeoutId = window.setTimeout(warm, 80);
    }

    cleanup(() => {
      disposed = true;
      batch.cancel();
      unsubscribe();
      runtime.bridge?.dispose();
      runtime.bridge = undefined;
      apiSink?.dispose();
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.removeEventListener("popstate", onPopState);
      runtime.store = undefined;
      store.dispose();
    });
  });

  useOnDocument(
    "keydown",
    $((e) => {
      const store = runtime.store;
      if (!store) return;
      if (store.handleKeyDown(e.key, { metaKey: e.metaKey, ctrlKey: e.ctrlKey })) {
        e.preventDefault();
      }
    }),
  );

  const actions: ChatWorkspaceActions = {
    onClearReply$: $(() => runtime.store?.actions.clearReply()),
    onSendMessage$: $((roomId: string, text: string, attachment?: ChatAttachment) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.sendMessage(roomId, text, attachment);
        return;
      }
      runtime.store?.actions.sendMessage(roomId, text, attachment);
    }),
    onToggleReaction$: $((messageId: string, emoji: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.toggleReaction(messageId, emoji);
        return;
      }
      runtime.store?.actions.toggleReaction(messageId, emoji);
    }),
    onSetReply$: $((messageId: string, quote?: string) =>
      runtime.store?.actions.setReply(messageId, quote),
    ),
    onSendReply$: $((parentId: string, text: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.sendReply(parentId, text);
        return;
      }
      runtime.store?.actions.sendReply(parentId, text);
    }),
    onOpenThread$: $((messageId: string) => runtime.store?.actions.openThread(messageId)),
    onShowThreadList$: $(() => runtime.store?.actions.showThreadList()),
    onCloseThreads$: $(() => runtime.store?.actions.closeThreads()),
    onToggleThreads$: $(() => runtime.store?.actions.toggleThreads()),
    onToggleDetails$: $(() => runtime.store?.actions.toggleDetails()),
    onSelectThread$: $((parentId: string) => runtime.store?.actions.selectThread(parentId)),
    onSelectRoom$: $((roomId: string) => {
      runtime.store?.actions.selectRoom(roomId);
      void runtime.bridge?.selectRoom(roomId);
    }),
    onSelectSearchResult$: $((result: ChatSearchResultView) => {
      runtime.store?.actions.selectSearchResult(result);
      void runtime.bridge?.selectRoom(result.roomId);
    }),
    onSelectWorkspace$: $((workspaceId: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.selectWorkspace(workspaceId);
        return;
      }
      runtime.store?.actions.selectWorkspace(workspaceId);
    }),
    onSaveRoomTopic$: $((topic: string) => runtime.store?.actions.saveRoomTopic(topic)),
    onSetRoomNotify$: $((mode: ChannelNotifyMode) => runtime.store?.actions.setRoomNotify(mode)),
    onCopyChannelLink$: $(() => runtime.store?.actions.copyChannelLink()),
    onLeaveChannel$: $(() => runtime.store?.actions.leaveChannel()),
    onLeaveVoice$: $(() => runtime.store?.actions.leaveVoice()),
    onToggleMic$: $(() => runtime.store?.actions.toggleMic()),
    onToggleDeafen$: $(() => runtime.store?.actions.toggleDeafen()),
    onOpenSearch$: $(() => runtime.store?.actions.openSearch()),
    onOpenMentions$: $(() => runtime.store?.actions.openMentions()),
    onSearchQueryChange$: $((query: string) => runtime.store?.actions.setSearchQuery(query)),
    onSearchScopeChange$: $((scope: SearchScope) => runtime.store?.actions.setSearchScope(scope)),
    onCloseSearch$: $(() => runtime.store?.actions.closeSearch()),
    onOpenSettings$: $((section?: SettingsSectionId) => runtime.store?.actions.openSettings(section)),
    onCloseSettings$: $(() => runtime.store?.actions.closeSettings()),
    onSyncSettingsSection$: $((section: SettingsSectionId) =>
      runtime.store?.actions.syncSettingsSection(section),
    ),
    onSaveSettings$: $((name: string) => runtime.store?.actions.saveSettings(name)),
    onSignOut$: $(() => runtime.store?.actions.signOut()),
    onOpenSidebar$: $(() => runtime.store?.actions.openSidebar()),
    onCloseSidebar$: $(() => runtime.store?.actions.closeSidebar()),
    onSelectFromSidebar$: $((roomId: string) => {
      runtime.store?.actions.selectFromSidebar(roomId);
      void runtime.bridge?.selectRoom(roomId);
    }),
    onThreadsFromSidebar$: $(() => runtime.store?.actions.threadsFromSidebar()),
    onMentionsFromSidebar$: $(() => runtime.store?.actions.mentionsFromSidebar()),
    onSettingsFromSidebar$: $((section?: SettingsSectionId) =>
      runtime.store?.actions.settingsFromSidebar(section),
    ),
    onToast$: $((message: string) => runtime.store?.actions.toastFromSettings(message)),
    onDismissToast$: $(() => runtime.store?.actions.dismissToast()),
    onSearchFromSidebar$: $(() => runtime.store?.actions.searchFromSidebar()),
    onEditMessage$: $((messageId: string, text: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.editMessage(messageId, text);
        return;
      }
      runtime.store?.actions.editMessage(messageId, text);
    }),
    onDeleteMessage$: $((messageId: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.deleteMessage(messageId);
        return;
      }
      runtime.store?.actions.deleteMessage(messageId);
    }),
    onTogglePin$: $((messageId: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.togglePin(messageId);
        return;
      }
      runtime.store?.actions.togglePin(messageId);
    }),
    onCopyMessageLink$: $((messageId: string) =>
      runtime.store?.actions.copyMessageLink(messageId),
    ),
    onMarkRead$: $((roomId?: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        bridge.markRead(roomId);
        return;
      }
      runtime.store?.actions.markRead(roomId);
    }),
    onMarkUnread$: $((roomId?: string) => runtime.store?.actions.markUnread(roomId)),
    onTypingChange$: $((roomId: string, typing: boolean) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.sendTyping(roomId, typing);
        return;
      }
      runtime.store?.actions.setTyping(roomId, typing);
    }),
    onSaveDraft$: $((roomId: string, text: string) =>
      runtime.store?.actions.saveDraft(roomId, text),
    ),
    onClearDraft$: $((roomId: string) => runtime.store?.actions.clearDraft(roomId)),
    onSetConnection$: $((state: ConnectionState) =>
      runtime.store?.actions.setConnectionState(state),
    ),
    onSetPresence$: $((userId: string, presence: ChatUser["presence"], statusNote?: string) =>
      runtime.store?.actions.setPresence(userId, presence, statusNote),
    ),
    onCreateWorkspace$: $((name: string, initials?: string) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.createWorkspace(name, initials);
        return;
      }
      runtime.store?.actions.createWorkspace(name);
    }),
    onCreateRoom$: $((name: string, options?: CreateRoomInput) => {
      const bridge = runtime.bridge;
      if (bridge) {
        void bridge.createRoom(name, options);
        return;
      }
      runtime.store?.actions.createRoom(name, options);
    }),
    onJoinRoom$: $((roomId: string, userId?: string) =>
      runtime.store?.actions.joinRoom(roomId, userId),
    ),
    onLeaveRoom$: $((roomId: string, userId?: string) =>
      runtime.store?.actions.leaveRoom(roomId, userId),
    ),
  };

  return { view, actions };
}
