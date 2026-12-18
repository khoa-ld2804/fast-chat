import { $, component$, type QRL } from "@qwik.dev/core";
import { SettingsDialog } from "~/preview-settings";
import { ChannelPanel } from "./ChannelPanel";
import { ChatHeader } from "./ChatHeader";
import { Composer } from "./Composer";
import { EmptyStateView } from "./EmptyStateView";
import { MessageList } from "./MessageList";
import { SearchOverlay } from "./SearchOverlay";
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
  type EmptyStateRoom,
  type SearchScope,
  type SettingsSectionId,
} from "./primitives";
import type { WorkspaceTemplate } from "./workspace/types";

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
  onSetReply$: QRL<(messageId: string) => void>;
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
}

/** Pure presentational workspace composition: markup + prop injection only. */
export const WorkspaceView = component$<WorkspaceViewProps>((props) => {
  const {
    view,
    template,
    onSelectWorkspace$,
    onSelectRoom$,
    onSelectSearchResult$,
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
  } = view;

  const pendingRoomLabel = pendingRoomInfo
    ? pendingRoomInfo.kind === "dm"
      ? `@${pendingRoomInfo.name}`
      : `#${pendingRoomInfo.name}`
    : "";
  const showVoice = inVoice && voiceRoom !== null;
  const threadPanelOpen = threadOpen && room !== null && !showVoice;
  const detailsPanelOpen = detailsOpen && room !== null && !showVoice && !threadPanelOpen;

  const addWorkspace = $(() => onToast$("Workspace creation isn't part of this preview"));
  const inviteToVoice = $(() => onToast$("Invites aren't part of this preview"));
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
          onAddWorkspace$={addWorkspace}
          onOpenSettings$={onOpenSettings$}
        />

        <Sidebar
          workspaceName={activeWorkspaceName}
          categories={SEED.categories}
          users={usersView}
          currentUser={currentUser}
          activeRoomId={activeRoomId}
          pendingRoomId={pendingRoomId}
          connectedVoiceRoomId={connectedVoiceRoomId}
          voiceParticipants={voiceParticipants}
          threadCount={threadsView.length}
          mentionCount={SEED.mentionCount}
          threadActive={threadOpen && !showVoice}
          micMuted={micMuted}
          deafened={deafened}
          onSelectRoom$={onSelectRoom$}
          onOpenSearch$={onOpenSearch$}
          onOpenThreads$={onShowThreadList$}
          onOpenMentions$={onOpenMentions$}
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
            onInvite$={inviteToVoice}
            onSendChat$={sendVoiceMessage}
          />
        ) : room ? (
          <div class="flex min-h-0 min-w-0 flex-1">
            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatHeader
                name={room.name}
                kind={room.kind}
                topic={room.topic}
                memberCount={room.memberCount}
                pinnedCount={room.kind === "dm" ? 0 : SEED.pinnedCount}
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
              />

              <Composer
                roomName={room.name}
                roomKind={room.kind}
                replyTo={replyTarget}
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
                pinnedCount={room.kind === "dm" ? 0 : SEED.pinnedCount}
                notify={activeRoomNotify}
                onClose$={onToggleDetails$}
                onSaveTopic$={onSaveRoomTopic$}
                onSetNotify$={onSetRoomNotify$}
                onOpenSearch$={onOpenSearch$}
                onCopyLink$={onCopyChannelLink$}
                onLeave$={onLeaveChannel$}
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
            onOpenRoom$={onSelectRoom$}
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
              categories={SEED.categories}
              users={usersView}
              currentUser={currentUser}
              activeRoomId={activeRoomId}
              pendingRoomId={pendingRoomId}
              connectedVoiceRoomId={connectedVoiceRoomId}
              voiceParticipants={voiceParticipants}
              threadCount={threadsView.length}
              mentionCount={SEED.mentionCount}
              threadActive={threadOpen && !showVoice}
              micMuted={micMuted}
              deafened={deafened}
              onSelectRoom$={onSelectFromSidebar$}
              onOpenSearch$={onSearchFromSidebar$}
              onOpenThreads$={onThreadsFromSidebar$}
              onOpenMentions$={onMentionsFromSidebar$}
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
        <SearchOverlay
          query={searchQuery}
          scope={searchScope}
          results={SEED.searchResults}
          users={usersView}
          autoFocus={live}
          onQueryChange$={onSearchQueryChange$}
          onScopeChange$={onSearchScopeChange$}
          onSelectResult$={onSelectSearchResult$}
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

      {toastMessage && (
        <Toast message={toastMessage} contained onDismiss$={onDismissToast$} />
      )}
    </div>
  );
});
