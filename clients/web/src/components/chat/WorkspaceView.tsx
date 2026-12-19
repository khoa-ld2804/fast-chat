import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { SettingsDialog } from "~/preview-settings";
import { ChannelPanel } from "./ChannelPanel";
import { ChatHeader } from "./ChatHeader";
import { Composer } from "./Composer";
import { EmptyStateView } from "./EmptyStateView";
import { MessageList } from "./MessageList";
import { GlobalSearch } from "./GlobalSearch";
import type { SearchResult } from "~/core/search";
import { Sidebar } from "./Sidebar";
import { ThreadPanel } from "./ThreadPanel";
import { VoiceStage } from "./VoiceStage";
import { WorkspaceRail } from "./WorkspaceRail";
import {
  Toast,
  type ChannelNotifyMode,
  type ChatAttachment,
  type ChatMessage,
  type ChatReplyRef,
  type ChatRoom,
  type ChatSearchResultView,
  type ChatSeed,
  type ChatThreadSummaryView,
  type ChatUser,
  type ChatVoiceParticipant,
  type ChatWorkspace,
  type ConnectionState,
  type EmptyStateRoom,
  type SearchScope,
  type SettingsSectionId,
} from "./primitives";
import type { WorkspaceTemplate } from "./workspace/types";
import { ChannelBrowserDialog } from "./workspace/sidebar/ChannelBrowserDialog";
import { CreateChannelDialog } from "./workspace/sidebar/CreateChannelDialog";
import { InviteDialog } from "./workspace/sidebar/InviteDialog";
import { NewDmDialog } from "./workspace/sidebar/NewDmDialog";
import { WorkspaceCreateDialog } from "./workspace/sidebar/WorkspaceCreateDialog";
import { WorkspaceMenuDialog } from "./workspace/sidebar/WorkspaceMenuDialog";
import { DocumentRoom } from "./workspace/documents/DocumentRoom";
import { ForumRoom } from "./workspace/forum/ForumRoom";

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
      options: { kind?: import("./primitives").ChatRoomKind; topic?: string; memberIds?: string[] },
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

type WorkspaceOverlay =
  | "workspace-menu"
  | "workspace-create"
  | "browse"
  | "create-channel"
  | "create-dm"
  | "invite"
  | null;

/** Pure presentational workspace composition: markup + prop injection only. */
export const WorkspaceView = component$<WorkspaceViewProps>((props) => {
  const {
    view,
    template,
    onSelectWorkspace$,
    onSelectRoom$,
    onMarkRead$,
      onSaveRoomTopic$,
    onSetRoomNotify$,
    onCopyChannelLink$,
    onLeaveChannel$,
    onLeaveVoice$,
    onToggleMic$,
    onToggleDeafen$,
    onSelectThread$,
    onClearReply$,
    onSendMessage$,
    onToggleReaction$,
    onSetReply$,
    onSendReply$,
    onOpenThread$,
    onShowThreadList$,
    onCloseThreads$,
    onToggleThreads$,
    onToggleDetails$,
    onOpenSearch$,
    onOpenMentions$,
    onSearchQueryChange$,
    onSearchScopeChange$,
    onCloseSearch$,
    onOpenSettings$,
    onCloseSettings$,
    onSyncSettingsSection$,
    onSaveSettings$,
    onSignOut$,
    onOpenSidebar$,
    onCloseSidebar$,
    onSelectFromSidebar$,
    onThreadsFromSidebar$,
    onMentionsFromSidebar$,
    onSettingsFromSidebar$,
    onToast$,
    onDismissToast$,
    onSearchFromSidebar$,
  } = props;
  const {
    SEED,
    live,
    navWarm,
    workspaceList,
    activeWorkspaceId,
    activeWorkspaceName,
    activeRoomId,
    activeRoom: room,
    pendingRoomId,
    pendingRoom: pendingRoomInfo,
    connectedVoiceRoomId,
    connectedVoiceRoom: voiceRoom,
    threadOpen,
    activeThreadParentId,
    searchOpen,
    searchQuery,
    searchScope,
    settingsOpen,
    settingsSection,
    detailsOpen,
    sidebarOpen,
    micMuted,
    deafened,
    replyTarget,
    toastMessage,
    usersView,
    currentUser,
    activeRoomNotify,
    activeRoomMembers,
    voiceParticipants,
    activeMessages,
    voiceMessages,
    threadsView,
    activeParentMessage,
    activeReplies,
    inVoice,
    recentRooms,
    designRoom,
    mayaDmRoom,
    connectionState,
    activeDraft,
    activeTypingUsers,
    activePinnedIds,
    unreadByRoom,
    unreadMentions,
  } = view;

  const categoriesView = SEED.categories
    .map((category) => ({
      ...category,
      rooms: category.rooms
        .filter(
          (candidate) =>
            !candidate.memberIds || candidate.memberIds.includes(currentUser.id),
        )
        .map((candidate) => {
          const unread = unreadByRoom[candidate.id] ?? 0;
          return {
            ...candidate,
            unread,
            mentions: unread > 0 ? candidate.mentions : 0,
          };
        }),
    }))
    .filter((category) => category.rooms.length > 0);
  const mentionTotal = unreadMentions ?? SEED.mentionCount;

  const overlay = useSignal<WorkspaceOverlay>(null);
  const inviteTarget = useSignal<"panel" | "voice">("panel");

  const openRoom = $((roomId: string) => {
    onSelectRoom$(roomId);
    onMarkRead$?.(roomId);
  });
  const typingChange$ = $((typing: boolean) => {
    if (!activeRoomId) return;
    props.onTypingChange$?.(activeRoomId, typing);
  });
  const openWorkspaceMenu = $(() => {
    overlay.value = "workspace-menu";
  });
  const setMyPresence = $((presence: ChatUser["presence"], statusNote: string) => {
    props.onSetPresence$?.(currentUser.id, presence, statusNote);
  });
  const draftChange$ = $((text: string) => {
    if (!activeRoomId) return;
    props.onSaveDraft$?.(activeRoomId, text);
  });
  const copyMessageLink$ = $((messageId: string) => {
    props.onCopyMessageLink$?.(messageId);
  });
  const selectGlobalResult$ = $((result: SearchResult) => {
    if (!result.roomId) return;
    props.onSelectSearchResult$({
      id: result.id,
      roomId: result.roomId,
      roomLabel: result.roomLabel ?? result.meta ?? "",
      authorId: result.authorId ?? "",
      text: result.text ?? result.snippet ?? result.title,
      time: result.time ?? "",
    });
  });
  const togglePin$ = $((messageId: string) => {
    props.onTogglePin$?.(messageId);
  });
  const deleteMessage$ = $((messageId: string) => {
    props.onDeleteMessage$?.(messageId);
  });
  const editMessage$ = $((messageId: string, text: string) => {
    props.onEditMessage$?.(messageId, text);
  });

  const pendingRoomLabel = pendingRoomInfo
    ? pendingRoomInfo.kind === "dm"
      ? `@${pendingRoomInfo.name}`
      : `#${pendingRoomInfo.name}`
    : "";
  const showVoice = inVoice && voiceRoom !== null;
  const threadPanelOpen = threadOpen && room !== null && !showVoice;
  const detailsPanelOpen = detailsOpen && room !== null && !showVoice && !threadPanelOpen;

  const openRoomFromModal = $((roomId: string) => {
    overlay.value = null;
    onSelectRoom$(roomId);
    onMarkRead$?.(roomId);
  });
  const selectFromSidebar = $((roomId: string) => {
    onSelectFromSidebar$(roomId);
    onMarkRead$?.(roomId);
  });
  const createWorkspace = $((name: string, initials?: string) => {
    overlay.value = null;
    if (props.onCreateWorkspace$) {
      props.onCreateWorkspace$(name, initials);
    } else {
      onToast$(`Workspace creation isn't wired yet — ${name}`);
    }
  });
  const createChannel = $((name: string, topic: string, kind: "text" | "voice" | "forum" | "document") => {
    overlay.value = null;
    if (props.onCreateRoom$) {
      props.onCreateRoom$(name, { kind, topic });
    } else {
      onToast$(`Channel creation isn't wired yet — #${name}`);
    }
  });
  const createDm = $((userId: string) => {
    overlay.value = null;
    const user = usersView[userId];
    if (!user) return;
    const existing = SEED.categories
      .flatMap((category) => category.rooms)
      .find(
        (candidate) =>
          candidate.kind === "dm" &&
          (candidate.userId === userId ||
            (candidate.memberIds?.includes(userId) && candidate.name === user.name)),
      );
    if (existing) {
      onSelectRoom$(existing.id);
      onMarkRead$?.(existing.id);
      return;
    }
    if (props.onCreateRoom$) {
      props.onCreateRoom$(user.name, {
        kind: "dm",
        memberIds: [currentUser.id, userId],
      });
    } else {
      onToast$(`Direct messages aren't wired yet — ${user.name}`);
    }
  });
  const joinRoom = $((roomId: string) => {
    if (props.onJoinRoom$) props.onJoinRoom$(roomId);
    overlay.value = null;
    onSelectRoom$(roomId);
    onMarkRead$?.(roomId);
  });
  const leaveChannel = $(() => {
    if (!activeRoomId) return;
    if (props.onLeaveRoom$) props.onLeaveRoom$(activeRoomId);
    else onLeaveChannel$();
  });
  const openInvite = $((target: "panel" | "voice") => {
    inviteTarget.value = target;
    overlay.value = "invite";
  });
  const inviteRoom = inviteTarget.value === "voice" ? voiceRoom ?? room : room;
  const existingChannelNames = SEED.categories
    .flatMap((category) => category.rooms)
    .filter((candidate) => candidate.kind !== "dm")
    .map((candidate) => candidate.name);
  const sendVoiceMessage = $((text: string, attachment?: ChatAttachment) => {
    if (connectedVoiceRoomId) onSendMessage$(connectedVoiceRoomId, text, attachment);
  });
  const sendRoomMessage = $((text: string, attachment?: ChatAttachment) => {
    if (activeRoomId) onSendMessage$(activeRoomId, text, attachment);
  });
  const sendThreadReply = $((text: string) => {
    if (activeThreadParentId) onSendReply$(activeThreadParentId, text);
  });

  return (
    <div class="relative flex h-full min-h-0 w-full overflow-hidden bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      {navWarm ? <span hidden data-nav-ready="true" /> : null}
      {/* Persistent chrome: desktop / tablet. Below md the sidebar becomes an off-canvas drawer. */}
      <div class="hidden h-full shrink-0 md:flex">
        <WorkspaceRail
          workspaces={workspaceList}
          activeWorkspaceId={activeWorkspaceId}
          onSelectWorkspace$={onSelectWorkspace$}
          onAddWorkspace$={$(() => {
            overlay.value = "workspace-create";
          })}
          onOpenSettings$={onOpenSettings$}
        />

        <Sidebar
          workspaceName={activeWorkspaceName}
          categories={categoriesView}
          users={usersView}
          currentUser={currentUser}
          activeRoomId={activeRoomId}
          pendingRoomId={pendingRoomId}
          connectedVoiceRoomId={connectedVoiceRoomId}
          voiceParticipants={voiceParticipants}
          threadCount={threadsView.length}
          mentionCount={mentionTotal}
          threadActive={threadOpen && !showVoice}
          micMuted={micMuted}
          deafened={deafened}
          onSelectRoom$={openRoom}
          onOpenSearch$={onOpenSearch$}
          onOpenThreads$={onShowThreadList$}
          onOpenMentions$={onOpenMentions$}
          onOpenWorkspaces$={openWorkspaceMenu}
          onPresenceChange$={setMyPresence}
          onBrowseChannels$={$(() => {
            overlay.value = "browse";
          })}
          onCreateChannel$={$(() => {
            overlay.value = "create-channel";
          })}
          onCreateDm$={$(() => {
            overlay.value = "create-dm";
          })}
          onToggleMic$={onToggleMic$}
          onToggleDeafen$={onToggleDeafen$}
          onOpenSettings$={onOpenSettings$}
          onSignOut$={onSignOut$}
          onToast$={onToast$}
        />
      </div>

      <main
        class="relative flex min-h-0 min-w-0 flex-1 flex-col"
        aria-busy={pendingRoomId ? "true" : undefined}
        data-pending-room={pendingRoomId ?? undefined}
        style={{
          backgroundImage:
            "radial-gradient(1100px 520px at 84% -14%, color-mix(in oklab, var(--accent) 20%, transparent), transparent 68%), radial-gradient(760px 460px at 0% 112%, color-mix(in oklab, var(--accent-2) 12%, transparent), transparent 72%)",
        }}
      >
        {pendingRoomId ? (
          <div
            role="status"
            aria-live="polite"
            data-room-loading-cue="true"
            class="pointer-events-none absolute left-1/2 top-[calc(var(--header-h)+10px)] z-40 -translate-x-1/2"
          >
            <span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
              <span
                aria-hidden="true"
                class="inline-flex h-3 min-w-3 shrink-0 items-center justify-center text-[var(--accent-text)]"
              >
                <span class="room-pending-spinner block size-2.5 rounded-full border-[1.5px] border-current border-t-transparent" />
                <span class="room-pending-dots hidden leading-none">…</span>
              </span>
              <span>Loading {pendingRoomLabel}</span>
            </span>
          </div>
        ) : null}
        {showVoice && voiceRoom ? (
          <VoiceStage
            roomName={voiceRoom.name}
            participants={voiceParticipants[voiceRoom.id] ?? []}
            currentUserId={currentUser.id}
            messages={voiceMessages}
            users={usersView}
            micMuted={micMuted}
            deafened={deafened}
            onToggleMic$={onToggleMic$}
            onToggleDeafen$={onToggleDeafen$}
            onLeave$={onLeaveVoice$}
            onInvite$={$(() => openInvite("voice"))}
            onSendChat$={sendVoiceMessage}
          />
        ) : room && room.kind === "forum" ? (
          <ForumRoom
            roomId={room.id}
            roomLabel={room.name}
            viewerId={currentUser.id}
            viewerName={currentUser.name}
          />
        ) : room && room.kind === "document" ? (
          <DocumentRoom roomId={room.id} viewerName={currentUser.name} canEdit />
        ) : room ? (
          <div class="flex min-h-0 min-w-0 flex-1">
            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatHeader
                name={room.name}
                kind={room.kind}
                topic={room.topic}
                memberCount={room.memberCount}
                pinnedCount={room.kind === "dm" ? 0 : activePinnedIds.length}
                threadOpen={threadOpen}
                detailsOpen={detailsPanelOpen}
                dmPresence={
                  room.kind === "dm" && room.userId ? usersView[room.userId]?.presence : undefined
                }
                onToggleThreads$={onToggleThreads$}
                onToggleDetails$={onToggleDetails$}
                onOpenSearch$={onOpenSearch$}
                onOpenSidebar$={onOpenSidebar$}
              />

              <MessageList
                messages={activeMessages}
                users={usersView}
                currentUserId={currentUser.id}
                roomName={room.name}
                roomKind={room.kind}
                topic={room.topic}
                anchor={live ? "bottom" : "top"}
                onOpenThread$={onOpenThread$}
                onReply$={onSetReply$}
                onReact$={onToggleReaction$}
                onEdit$={editMessage$}
                onDelete$={deleteMessage$}
                onPin$={togglePin$}
                onCopyLink$={copyMessageLink$}
                typingUsers={activeTypingUsers}
                connectionState={connectionState}
              />

              <Composer
                roomName={room.name}
                roomKind={room.kind}
                roomId={room.id}
                replyTo={replyTarget}
                draft={activeDraft}
                onDraftChange$={draftChange$}
                onTypingChange$={typingChange$}
                onCancelReply$={onClearReply$}
                onSend$={sendRoomMessage}
              />
            </div>

            {threadPanelOpen && (
              <ThreadPanel
                parent={activeParentMessage}
                replies={activeReplies}
                threads={threadsView}
                activeParentId={activeThreadParentId}
                roomLabel={room.kind === "dm" ? `@${room.name}` : `#${room.name}`}
                highlightComposer={template === "threads"}
                users={usersView}
                onClose$={onCloseThreads$}
                onShowList$={onShowThreadList$}
                onSelectThread$={onSelectThread$}
                onSendReply$={sendThreadReply}
              />
            )}

            {detailsPanelOpen && (
              <ChannelPanel
                room={room}
                members={activeRoomMembers}
                currentUserId={currentUser.id}
                pinnedCount={room.kind === "dm" ? 0 : activePinnedIds.length}
                notify={activeRoomNotify}
                onClose$={onToggleDetails$}
                onSaveTopic$={onSaveRoomTopic$}
                onSetNotify$={onSetRoomNotify$}
                onOpenSearch$={onOpenSearch$}
                onCopyLink$={onCopyChannelLink$}
                onInvite$={$(() => openInvite("panel"))}
                onLeave$={leaveChannel}
              />
            )}
          </div>
        ) : (
          <EmptyStateView
            primaryRoom={
              designRoom
                ? { id: designRoom.id, name: designRoom.name, kind: designRoom.kind, unread: designRoom.unread }
                : undefined
            }
            dmRoom={
              mayaDmRoom
                ? { id: mayaDmRoom.id, name: mayaDmRoom.name, kind: mayaDmRoom.kind, unread: mayaDmRoom.unread }
                : undefined
            }
            recentRooms={recentRooms}
            onOpenRoom$={openRoom}
            onOpenSearch$={onOpenSearch$}
          />
        )}
      </main>

      {/* Mobile sidebar drawer (below md only) */}
      {sidebarOpen && (
        <div class="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick$={onCloseSidebar$}
            class="ui-overlay absolute inset-0 block h-full w-full bg-[var(--overlay)] focus-visible:outline-none"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            class="ui-drawer absolute inset-y-0 left-0 flex w-[min(84vw,300px)] max-w-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-2)]"
          >
            <Sidebar
              drawer
              workspaceName={activeWorkspaceName}
              categories={categoriesView}
              users={usersView}
              currentUser={currentUser}
              activeRoomId={activeRoomId}
              pendingRoomId={pendingRoomId}
              connectedVoiceRoomId={connectedVoiceRoomId}
              voiceParticipants={voiceParticipants}
              threadCount={threadsView.length}
              mentionCount={mentionTotal}
              threadActive={threadOpen && !showVoice}
              micMuted={micMuted}
              deafened={deafened}
              onSelectRoom$={selectFromSidebar}
              onOpenSearch$={onSearchFromSidebar$}
              onOpenThreads$={onThreadsFromSidebar$}
              onOpenMentions$={onMentionsFromSidebar$}
              onOpenWorkspaces$={openWorkspaceMenu}
              onPresenceChange$={setMyPresence}
              onBrowseChannels$={$(() => {
                overlay.value = "browse";
              })}
              onCreateChannel$={$(() => {
                overlay.value = "create-channel";
              })}
              onCreateDm$={$(() => {
                overlay.value = "create-dm";
              })}
              onToggleMic$={onToggleMic$}
              onToggleDeafen$={onToggleDeafen$}
              onOpenSettings$={onSettingsFromSidebar$}
              onSignOut$={onSignOut$}
              onToast$={onToast$}
              onClose$={onCloseSidebar$}
            />
          </div>
        </div>
      )}

      {searchOpen && (
        <GlobalSearch
          open={true}
          initialQuery={searchQuery}
          initialScope={searchScope}
          workspaceId={activeWorkspaceId}
          users={usersView}
          autoFocus={live}
          onQueryChange$={onSearchQueryChange$}
          onScopeChange$={onSearchScopeChange$}
          onSelectResult$={selectGlobalResult$}
          onClose$={onCloseSearch$}
        />
      )}

      {settingsOpen && (
        <SettingsDialog
          currentUser={currentUser}
          initialSection={settingsSection}
          onSectionChange$={onSyncSettingsSection$}
          onSave$={onSaveSettings$}
          onClose$={onCloseSettings$}
          onSignOut$={onSignOut$}
          onToast$={onToast$}
        />
      )}

      {overlay.value === "workspace-menu" && (
        <WorkspaceMenuDialog
          workspaces={workspaceList}
          activeWorkspaceId={activeWorkspaceId}
          activeWorkspaceName={activeWorkspaceName}
          onSelectWorkspace$={onSelectWorkspace$}
          onCreateWorkspace$={$(() => {
            overlay.value = "workspace-create";
          })}
          onOpenSettings$={onOpenSettings$}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {overlay.value === "workspace-create" && (
        <WorkspaceCreateDialog
          workspaces={workspaceList}
          onCreate$={createWorkspace}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {overlay.value === "browse" && (
        <ChannelBrowserDialog
          workspaceName={activeWorkspaceName}
          rooms={SEED.categories.flatMap((category) => category.rooms)}
          currentUser={currentUser}
          activeRoomId={activeRoomId}
          onOpenRoom$={openRoomFromModal}
          onJoinRoom$={joinRoom}
          onCreateChannel$={$(() => {
            overlay.value = "create-channel";
          })}
          onCreateDm$={$(() => {
            overlay.value = "create-dm";
          })}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {overlay.value === "create-channel" && (
        <CreateChannelDialog
          workspaceName={activeWorkspaceName}
          existingNames={existingChannelNames}
          onCreate$={createChannel}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {overlay.value === "create-dm" && (
        <NewDmDialog
          workspaceName={activeWorkspaceName}
          currentUser={currentUser}
          users={usersView}
          rooms={SEED.categories.flatMap((category) => category.rooms)}
          onOpenRoom$={openRoomFromModal}
          onCreateDm$={createDm}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {overlay.value === "invite" && inviteRoom && (
        <InviteDialog
          workspaceName={activeWorkspaceName}
          room={inviteRoom}
          users={usersView}
          currentUserId={currentUser.id}
          onToast$={onToast$}
          onClose$={$(() => {
            overlay.value = null;
          })}
        />
      )}

      {toastMessage && (
        <Toast message={toastMessage} contained onDismiss$={onDismissToast$} />
      )}
    </div>
  );
});
