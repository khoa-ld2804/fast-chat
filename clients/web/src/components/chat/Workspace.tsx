import { $, component$ } from "@qwik.dev/core";
import { ChannelPanel } from "./ChannelPanel";
import { ChatHeader } from "./ChatHeader";
import { Composer } from "./Composer";
import { EmptyStateView } from "./EmptyStateView";
import { MessageList } from "./MessageList";
import { SearchOverlay } from "./SearchOverlay";
import { SettingsDialog } from "~/preview-settings";
import { Sidebar } from "./Sidebar";
import { ThreadPanel } from "./ThreadPanel";
import { VoiceStage } from "./VoiceStage";
import { WorkspaceRail } from "./WorkspaceRail";
import { Toast } from "./primitives";
import { useChromeActions } from "./workspace/useChromeActions";
import { useConversationActions } from "./workspace/useConversationActions";
import { useNavWarm, useRoomLoadCleanup } from "./workspace/useWorkspaceLifecycle";
import { useRoomActions } from "./workspace/useRoomActions";
import { useWorkspaceModel } from "./workspace/useWorkspaceModel";
import type { WorkspaceProps, WorkspaceTemplate } from "./workspace/types";

export type { WorkspaceProps, WorkspaceTemplate };

export const Workspace = component$<WorkspaceProps>((props) => {
  const model = useWorkspaceModel(props);
  const conversation = useConversationActions(model);
  const roomActions = useRoomActions(model);
  const chrome = useChromeActions(model, conversation, roomActions);
  useNavWarm(model.navWarm);
  useRoomLoadCleanup(model.roomLoadTimer);

  const {
    SEED,
    live,
    workspaceList,
    activeWorkspaceId,
    activeRoomId,
    pendingRoomId,
    connectedVoiceRoomId,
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
    designRoom,
    mayaDmRoom,
  } = model;

  const {
    clearReply,
    sendMessage,
    toggleReaction,
    setReply,
    sendReply,
    openThread,
    showThreadList,
    closeThreads,
    toggleThreads,
    toggleDetails,
    selectThread,
  } = conversation;

  const {
    selectRoom,
    selectWorkspace,
    selectSearchResult,
    saveRoomTopic,
    setRoomNotify,
    copyChannelLink,
    leaveChannel,
    leaveVoice,
    toggleMic,
    toggleDeafen,
  } = roomActions;

  const {
    openSettings,
    syncSettingsSection,
    saveSettings,
    signOut,
    closeSettings,
    openSearch,
    openMentions,
    openSidebar,
    closeSidebar,
    selectFromSidebar,
    threadsFromSidebar,
    mentionsFromSidebar,
    settingsFromSidebar,
    toastFromSettings,
    searchFromSidebar,
  } = chrome;

  const room = activeRoom.value;
  const pendingRoomLabel = pendingRoom.value
    ? pendingRoom.value.kind === "dm"
      ? `@${pendingRoom.value.name}`
      : `#${pendingRoom.value.name}`
    : "";
  const voiceRoom = connectedVoiceRoom.value;
  const showVoice = inVoice.value && voiceRoom !== null;
  const threadPanelOpen = threadOpen.value && room !== null && !showVoice;
  const detailsPanelOpen = detailsOpen.value && room !== null && !showVoice && !threadPanelOpen;

  return (
    <div class="relative flex h-full min-h-0 w-full overflow-hidden bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      {model.navWarm.value ? <span hidden data-nav-ready="true" /> : null}
      {/* Persistent chrome: desktop / tablet. Below md the sidebar becomes an off-canvas drawer. */}
      <div class="hidden h-full shrink-0 md:flex">
        <WorkspaceRail
          workspaces={workspaceList}
          activeWorkspaceId={activeWorkspaceId.value}
          onSelectWorkspace$={selectWorkspace}
          onAddWorkspace$={() => (toastMessage.value = "Workspace creation isn't part of this preview")}
          onOpenSettings$={openSettings}
        />

        <Sidebar
          workspaceName={activeWorkspaceName.value}
          categories={SEED.categories}
          users={usersView.value}
          currentUser={currentUser.value}
          activeRoomId={activeRoomId.value}
          pendingRoomId={pendingRoomId.value}
          connectedVoiceRoomId={connectedVoiceRoomId.value}
          voiceParticipants={voiceParticipants.value}
          threadCount={threadsView.value.length}
          mentionCount={SEED.mentionCount}
          threadActive={threadOpen.value && !showVoice}
          micMuted={micMuted.value}
          deafened={deafened.value}
          onSelectRoom$={selectRoom}
          onOpenSearch$={openSearch}
          onOpenThreads$={showThreadList}
          onOpenMentions$={openMentions}
          onToggleMic$={toggleMic}
          onToggleDeafen$={toggleDeafen}
          onOpenSettings$={openSettings}
          onSignOut$={signOut}
          onToast$={toastFromSettings}
        />
      </div>

      <main
        class="relative flex min-h-0 min-w-0 flex-1 flex-col"
        aria-busy={pendingRoomId.value ? "true" : undefined}
        data-pending-room={pendingRoomId.value ?? undefined}
        style={{
          backgroundImage:
            "radial-gradient(1100px 520px at 84% -14%, color-mix(in oklab, var(--accent) 20%, transparent), transparent 68%), radial-gradient(760px 460px at 0% 112%, color-mix(in oklab, var(--accent-2) 12%, transparent), transparent 72%)",
        }}
      >
        {pendingRoomId.value ? (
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
            participants={voiceParticipants.value[voiceRoom.id] ?? []}
            currentUserId={currentUser.value.id}
            messages={voiceMessages.value}
            users={usersView.value}
            micMuted={micMuted.value}
            deafened={deafened.value}
            onToggleMic$={toggleMic}
            onToggleDeafen$={toggleDeafen}
            onLeave$={leaveVoice}
            onInvite$={() => (toastMessage.value = "Invites aren't part of this preview")}
            onSendChat$={(text, attachment) => {
              const rid = connectedVoiceRoomId.value;
              if (rid) sendMessage(rid, text, attachment);
            }}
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
                threadOpen={threadOpen.value}
                detailsOpen={detailsPanelOpen}
                dmPresence={
                  room.kind === "dm" && room.userId ? usersView.value[room.userId]?.presence : undefined
                }
                onToggleThreads$={toggleThreads}
                onToggleDetails$={toggleDetails}
                onOpenSearch$={openSearch}
                onOpenSidebar$={openSidebar}
              />

              <MessageList
                messages={activeMessages.value}
                users={usersView.value}
                currentUserId={currentUser.value.id}
                roomName={room.name}
                roomKind={room.kind}
                topic={room.topic}
                anchor={live ? "bottom" : "top"}
                onOpenThread$={openThread}
                onReply$={setReply}
                onReact$={toggleReaction}
              />

              <Composer
                roomName={room.name}
                roomKind={room.kind}
                replyTo={replyTarget.value}
                onCancelReply$={clearReply}
                onSend$={(text, attachment) => {
                  const rid = activeRoomId.value;
                  if (rid) sendMessage(rid, text, attachment);
                }}
              />
            </div>

            {threadPanelOpen && (
              <ThreadPanel
                parent={activeParentMessage.value}
                replies={activeReplies.value}
                threads={threadsView.value}
                activeParentId={activeThreadParentId.value}
                roomLabel={room.kind === "dm" ? `@${room.name}` : `#${room.name}`}
                highlightComposer={props.template === "threads"}
                users={usersView.value}
                onClose$={closeThreads}
                onShowList$={showThreadList}
                onSelectThread$={selectThread}
                onSendReply$={(text) => {
                  const pid = activeThreadParentId.value;
                  if (pid) sendReply(pid, text);
                }}
              />
            )}

            {detailsPanelOpen && (
              <ChannelPanel
                room={room}
                members={activeRoomMembers.value}
                currentUserId={currentUser.value.id}
                pinnedCount={room.kind === "dm" ? 0 : SEED.pinnedCount}
                notify={activeRoomNotify.value}
                onClose$={toggleDetails}
                onSaveTopic$={saveRoomTopic}
                onSetNotify$={setRoomNotify}
                onOpenSearch$={openSearch}
                onCopyLink$={copyChannelLink}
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
            onOpenRoom$={selectRoom}
            onOpenSearch$={openSearch}
          />
        )}
      </main>

      {/* Mobile sidebar drawer (below md only) */}
      {sidebarOpen.value && (
        <div class="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick$={closeSidebar}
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
              workspaceName={activeWorkspaceName.value}
              categories={SEED.categories}
              users={usersView.value}
              currentUser={currentUser.value}
              activeRoomId={activeRoomId.value}
              pendingRoomId={pendingRoomId.value}
              connectedVoiceRoomId={connectedVoiceRoomId.value}
              voiceParticipants={voiceParticipants.value}
              threadCount={threadsView.value.length}
              mentionCount={SEED.mentionCount}
              threadActive={threadOpen.value && !showVoice}
              micMuted={micMuted.value}
              deafened={deafened.value}
              onSelectRoom$={selectFromSidebar}
              onOpenSearch$={searchFromSidebar}
              onOpenThreads$={threadsFromSidebar}
              onOpenMentions$={mentionsFromSidebar}
              onToggleMic$={toggleMic}
              onToggleDeafen$={toggleDeafen}
              onOpenSettings$={settingsFromSidebar}
              onSignOut$={signOut}
              onToast$={toastFromSettings}
              onClose$={closeSidebar}
            />
          </div>
        </div>
      )}

      {searchOpen.value && (
        <SearchOverlay
          query={searchQuery.value}
          scope={searchScope.value}
          results={SEED.searchResults}
          users={usersView.value}
          autoFocus={live}
          onQueryChange$={(q) => (searchQuery.value = q)}
          onScopeChange$={(scope) => (searchScope.value = scope)}
          onSelectResult$={selectSearchResult}
          onClose$={() => (searchOpen.value = false)}
        />
      )}

      {settingsOpen.value && (
        <SettingsDialog
          currentUser={currentUser.value}
          initialSection={settingsSection.value}
          onSectionChange$={syncSettingsSection}
          onSave$={saveSettings}
          onClose$={closeSettings}
          onSignOut$={signOut}
          onToast$={toastFromSettings}
        />
      )}

      {toastMessage.value && (
        <Toast
          message={toastMessage.value}
          contained
          onDismiss$={$(() => {
            toastMessage.value = null;
          })}
        />
      )}
    </div>
  );
});
