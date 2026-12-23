/* Workspace composition: owns view signals + handlers, delegates markup. */
import { $, component$, useSignal } from "@qwik.dev/core";
import type { SearchResult } from "~/core/search";
import type { ChatAttachment, ChatUser } from "../primitives";
import { DesktopWorkspaceChrome } from "./DesktopWorkspaceChrome";
import { MobileSidebarDrawer } from "./MobileSidebarDrawer";
import { WorkspaceMain } from "./WorkspaceMain";
import { WorkspaceOverlays } from "./WorkspaceOverlays";
import type { WorkspaceOverlay, WorkspaceViewProps } from "./types";
import {
  buildSidebarCategories,
  findExistingDmRoom,
  formatPendingRoomLabel,
  listExistingChannelNames,
  toSearchResultView,
} from "./view-model";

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
    navWarm,
    activeRoomId,
    activeRoom: room,
    pendingRoom: pendingRoomInfo,
    connectedVoiceRoomId,
    connectedVoiceRoom: voiceRoom,
    threadOpen,
    activeThreadParentId,
    detailsOpen,
    sidebarOpen,
    inVoice,
    usersView,
    currentUser,
    unreadByRoom,
    unreadMentions,
  } = view;

  const categoriesView = buildSidebarCategories(SEED, currentUser, unreadByRoom);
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
  const showOverlay$ = $((next: WorkspaceOverlay) => {
    overlay.value = next;
  });
  const closeOverlay$ = $(() => {
    overlay.value = null;
  });
  const openWorkspaceCreate$ = $(() => {
    overlay.value = "workspace-create";
  });
  const openBrowse$ = $(() => {
    overlay.value = "browse";
  });
  const openCreateChannel$ = $(() => {
    overlay.value = "create-channel";
  });
  const openCreateDm$ = $(() => {
    overlay.value = "create-dm";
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
    const selection = toSearchResultView(result);
    if (!selection) return;
    props.onSelectSearchResult$(selection);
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

  const pendingRoomLabel = formatPendingRoomLabel(pendingRoomInfo);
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
    const existing = findExistingDmRoom(SEED, userId, user);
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
  const existingChannelNames = listExistingChannelNames(SEED);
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
      <DesktopWorkspaceChrome
        view={view}
        categories={categoriesView}
        mentionTotal={mentionTotal}
        showVoice={showVoice}
        onSelectWorkspace$={onSelectWorkspace$}
        onOpenSettings$={onOpenSettings$}
        onAddWorkspace$={openWorkspaceCreate$}
        onSelectRoom$={openRoom}
        onOpenSearch$={onOpenSearch$}
        onShowThreadList$={onShowThreadList$}
        onOpenMentions$={onOpenMentions$}
        onOpenWorkspaceMenu$={openWorkspaceMenu}
        onPresenceChange$={setMyPresence}
        onBrowseChannels$={openBrowse$}
        onCreateChannel$={openCreateChannel$}
        onCreateDm$={openCreateDm$}
        onToggleMic$={onToggleMic$}
        onToggleDeafen$={onToggleDeafen$}
        onSignOut$={onSignOut$}
        onToast$={onToast$}
      />

      <WorkspaceMain
        view={view}
        template={template}
        pendingRoomLabel={pendingRoomLabel}
        showVoice={showVoice}
        threadPanelOpen={threadPanelOpen}
        detailsPanelOpen={detailsPanelOpen}
        onOpenSidebar$={onOpenSidebar$}
        onToggleThreads$={onToggleThreads$}
        onToggleDetails$={onToggleDetails$}
        onOpenSearch$={onOpenSearch$}
        onOpenThread$={onOpenThread$}
        onSetReply$={onSetReply$}
        onToggleReaction$={onToggleReaction$}
        onEditMessage$={editMessage$}
        onDeleteMessage$={deleteMessage$}
        onTogglePin$={togglePin$}
        onCopyMessageLink$={copyMessageLink$}
        onDraftChange$={draftChange$}
        onTypingChange$={typingChange$}
        onClearReply$={onClearReply$}
        onSendRoomMessage$={sendRoomMessage}
        onCloseThreads$={onCloseThreads$}
        onShowThreadList$={onShowThreadList$}
        onSelectThread$={onSelectThread$}
        onSendThreadReply$={sendThreadReply}
        onSaveRoomTopic$={onSaveRoomTopic$}
        onSetRoomNotify$={onSetRoomNotify$}
        onCopyChannelLink$={onCopyChannelLink$}
        onLeaveChannel$={leaveChannel}
        onOpenRoom$={openRoom}
        onLeaveVoice$={onLeaveVoice$}
        onToggleMic$={onToggleMic$}
        onToggleDeafen$={onToggleDeafen$}
        onSendVoiceMessage$={sendVoiceMessage}
        onOpenInvite$={openInvite}
      />

      {/* Mobile sidebar drawer (below md only) */}
      {sidebarOpen && (
        <MobileSidebarDrawer
          view={view}
          categories={categoriesView}
          mentionTotal={mentionTotal}
          showVoice={showVoice}
          onCloseSidebar$={onCloseSidebar$}
          onSelectRoom$={selectFromSidebar}
          onSearchFromSidebar$={onSearchFromSidebar$}
          onThreadsFromSidebar$={onThreadsFromSidebar$}
          onMentionsFromSidebar$={onMentionsFromSidebar$}
          onOpenWorkspaceMenu$={openWorkspaceMenu}
          onPresenceChange$={setMyPresence}
          onBrowseChannels$={openBrowse$}
          onCreateChannel$={openCreateChannel$}
          onCreateDm$={openCreateDm$}
          onToggleMic$={onToggleMic$}
          onToggleDeafen$={onToggleDeafen$}
          onOpenSettings$={onSettingsFromSidebar$}
          onSignOut$={onSignOut$}
          onToast$={onToast$}
        />
      )}

      <WorkspaceOverlays
        view={view}
        overlay={overlay.value}
        inviteRoom={inviteRoom}
        existingChannelNames={existingChannelNames}
        onShowOverlay$={showOverlay$}
        onCloseOverlay$={closeOverlay$}
        onSelectSearchResult$={selectGlobalResult$}
        onSearchQueryChange$={onSearchQueryChange$}
        onSearchScopeChange$={onSearchScopeChange$}
        onCloseSearch$={onCloseSearch$}
        onSyncSettingsSection$={onSyncSettingsSection$}
        onSaveSettings$={onSaveSettings$}
        onCloseSettings$={onCloseSettings$}
        onSignOut$={onSignOut$}
        onToast$={onToast$}
        onDismissToast$={onDismissToast$}
        onSelectWorkspace$={onSelectWorkspace$}
        onOpenSettings$={onOpenSettings$}
        onOpenRoomFromModal$={openRoomFromModal}
        onJoinRoom$={joinRoom}
        onCreateWorkspace$={createWorkspace}
        onCreateChannel$={createChannel}
        onCreateDm$={createDm}
      />
    </div>
  );
});
