/* Public props + serializable view-model contracts for WorkspaceView. */
import type { QRL } from "@qwik.dev/core";
import type { SettingsSectionId } from "~/preview-settings";
import type {
  ChannelNotifyMode,
  ChatAttachment,
  ChatMessage,
  ChatReplyRef,
  ChatRoom,
  ChatRoomKind,
  ChatSearchResultView,
  ChatSeed,
  ChatThreadSummaryView,
  ChatUser,
  ChatVoiceParticipant,
  ChatWorkspace,
  ConnectionState,
  EmptyStateRoom,
  SearchScope,
} from "../primitives";
import type { WorkspaceTemplate } from "../workspace/types";

/** Plain serializable view-model rendered by the workspace composition. */
export interface WorkspaceViewState {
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

export interface WorkspaceViewProps {
  view: WorkspaceViewState;
  template?: WorkspaceTemplate;
  onSelectWorkspace$: QRL<(workspaceId: string) => void>;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onSelectSearchResult$: QRL<(result: ChatSearchResultView) => void>;
  onSaveRoomTopic$: QRL<(topic: string) => void>;
  onSetRoomNotify$: QRL<(mode: ChannelNotifyMode) => void>;
  onCopyChannelLink$: QRL<() => void>;
  onLeaveChannel$: QRL<() => void>;
  onLeaveVoice$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onSelectThread$: QRL<(parentId: string) => void>;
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
  /* Workspace management (optional so the shell degrades cleanly if an action is absent). */
  onCreateWorkspace$?: QRL<(name: string, initials?: string) => void>;
  onCreateRoom$?: QRL<
    (
      name: string,
      options: { kind?: ChatRoomKind; topic?: string; memberIds?: string[] },
    ) => void
  >;
  onJoinRoom$?: QRL<(roomId: string) => void>;
  onLeaveRoom$?: QRL<(roomId: string) => void>;
  /* Product-complete message + presence actions (optional). */
  onEditMessage$?: QRL<(messageId: string, text: string) => void>;
  onDeleteMessage$?: QRL<(messageId: string) => void>;
  onTogglePin$?: QRL<(messageId: string) => void>;
  onCopyMessageLink$?: QRL<(messageId: string) => void>;
  onMarkRead$?: QRL<(roomId?: string) => void>;
  onTypingChange$?: QRL<(roomId: string, typing: boolean) => void>;
  onSaveDraft$?: QRL<(roomId: string, text: string) => void>;
  onClearDraft$?: QRL<(roomId: string) => void>;
  onSetPresence$?: QRL<(userId: string, presence: ChatUser["presence"], statusNote?: string) => void>;
}

export type WorkspaceOverlay =
  | "workspace-menu"
  | "workspace-create"
  | "browse"
  | "create-channel"
  | "create-dm"
  | "invite"
  | null;
