/* Main workspace content region: voice, forum, document, chat, empty state. */
import { component$, type QRL } from "@qwik.dev/core";
import type { ChannelNotifyMode, ChatAttachment } from "../primitives";
import { ChannelPanel } from "../ChannelPanel";
import { ChatHeader } from "../ChatHeader";
import { Composer } from "../Composer";
import { EmptyStateView } from "../EmptyStateView";
import { MessageList } from "../MessageList";
import { ThreadPanel } from "../ThreadPanel";
import { VoiceStage } from "../VoiceStage";
import { DocumentRoom } from "../workspace/documents/DocumentRoom";
import { ForumRoom } from "../workspace/forum/ForumRoom";
import type { WorkspaceTemplate } from "../workspace/types";
import type { WorkspaceViewState } from "./types";

export interface WorkspaceMainProps {
  view: WorkspaceViewState;
  template?: WorkspaceTemplate;
  pendingRoomLabel: string;
  showVoice: boolean;
  threadPanelOpen: boolean;
  detailsPanelOpen: boolean;
  onOpenSidebar$: QRL<() => void>;
  onToggleThreads$: QRL<() => void>;
  onToggleDetails$: QRL<() => void>;
  onOpenSearch$: QRL<() => void>;
  onOpenThread$: QRL<(messageId: string) => void>;
  onSetReply$: QRL<(messageId: string, quote?: string) => void>;
  onToggleReaction$: QRL<(messageId: string, emoji: string) => void>;
  onEditMessage$: QRL<(messageId: string, text: string) => void>;
  onDeleteMessage$: QRL<(messageId: string) => void>;
  onTogglePin$: QRL<(messageId: string) => void>;
  onCopyMessageLink$: QRL<(messageId: string) => void>;
  onDraftChange$: QRL<(text: string) => void>;
  onTypingChange$: QRL<(typing: boolean) => void>;
  onClearReply$: QRL<() => void>;
  onSendRoomMessage$: QRL<(text: string, attachment?: ChatAttachment) => void>;
  onCloseThreads$: QRL<() => void>;
  onShowThreadList$: QRL<() => void>;
  onSelectThread$: QRL<(parentId: string) => void>;
  onSendThreadReply$: QRL<(text: string) => void>;
  onSaveRoomTopic$: QRL<(topic: string) => void>;
  onSetRoomNotify$: QRL<(mode: ChannelNotifyMode) => void>;
  onCopyChannelLink$: QRL<() => void>;
  onLeaveChannel$: QRL<() => void>;
  onOpenRoom$: QRL<(roomId: string) => void>;
  onLeaveVoice$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onSendVoiceMessage$: QRL<(text: string, attachment?: ChatAttachment) => void>;
  onOpenInvite$: QRL<(target: "panel" | "voice") => void>;
}

export const WorkspaceMain = component$<WorkspaceMainProps>((props) => {
  const { view, pendingRoomLabel, showVoice, threadPanelOpen, detailsPanelOpen } = props;
  const {
    activeRoom: room,
    pendingRoomId,
    connectedVoiceRoom: voiceRoom,
    threadOpen,
    activeThreadParentId,
    activePinnedIds,
    activeRoomNotify,
    activeRoomMembers,
    currentUser,
    usersView,
    voiceParticipants,
    activeMessages,
    voiceMessages,
    threadsView,
    activeParentMessage,
    activeReplies,
    recentRooms,
    designRoom,
    mayaDmRoom,
    activeDraft,
    activeTypingUsers,
    connectionState,
    replyTarget,
  } = view;
  return (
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
          micMuted={view.micMuted}
          deafened={view.deafened}
          onToggleMic$={props.onToggleMic$}
          onToggleDeafen$={props.onToggleDeafen$}
          onLeave$={props.onLeaveVoice$}
          onInvite$={() => props.onOpenInvite$("voice")}
          onSendChat$={props.onSendVoiceMessage$}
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
              onToggleThreads$={props.onToggleThreads$}
              onToggleDetails$={props.onToggleDetails$}
              onOpenSearch$={props.onOpenSearch$}
              onOpenSidebar$={props.onOpenSidebar$}
            />

            <MessageList
              messages={activeMessages}
              users={usersView}
              currentUserId={currentUser.id}
              roomName={room.name}
              roomKind={room.kind}
              topic={room.topic}
              anchor={view.live ? "bottom" : "top"}
              onOpenThread$={props.onOpenThread$}
              onReply$={props.onSetReply$}
              onReact$={props.onToggleReaction$}
              onEdit$={props.onEditMessage$}
              onDelete$={props.onDeleteMessage$}
              onPin$={props.onTogglePin$}
              onCopyLink$={props.onCopyMessageLink$}
              typingUsers={activeTypingUsers}
              connectionState={connectionState}
            />

            <Composer
              roomName={room.name}
              roomKind={room.kind}
              roomId={room.id}
              replyTo={replyTarget}
              draft={activeDraft}
              onDraftChange$={props.onDraftChange$}
              onTypingChange$={props.onTypingChange$}
              onCancelReply$={props.onClearReply$}
              onSend$={props.onSendRoomMessage$}
            />
          </div>

          {threadPanelOpen && (
            <ThreadPanel
              parent={activeParentMessage}
              replies={activeReplies}
              threads={threadsView}
              activeParentId={activeThreadParentId}
              roomLabel={room.kind === "dm" ? `@${room.name}` : `#${room.name}`}
              highlightComposer={props.template === "threads"}
              users={usersView}
              onClose$={props.onCloseThreads$}
              onShowList$={props.onShowThreadList$}
              onSelectThread$={props.onSelectThread$}
              onSendReply$={props.onSendThreadReply$}
            />
          )}

          {detailsPanelOpen && (
            <ChannelPanel
              room={room}
              members={activeRoomMembers}
              currentUserId={currentUser.id}
              pinnedCount={room.kind === "dm" ? 0 : activePinnedIds.length}
              notify={activeRoomNotify}
              onClose$={props.onToggleDetails$}
              onSaveTopic$={props.onSaveRoomTopic$}
              onSetNotify$={props.onSetRoomNotify$}
              onOpenSearch$={props.onOpenSearch$}
              onCopyLink$={props.onCopyChannelLink$}
              onInvite$={() => props.onOpenInvite$("panel")}
              onLeave$={props.onLeaveChannel$}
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
          onOpenRoom$={props.onOpenRoom$}
          onOpenSearch$={props.onOpenSearch$}
        />
      )}
    </main>
  );
});
