/* Mobile off-canvas navigation drawer (below md only). */
import { component$, type QRL } from "@qwik.dev/core";
import type { SettingsSectionId } from "~/preview-settings";
import type { ChatCategory, ChatUser } from "../primitives";
import { Sidebar } from "../Sidebar";
import type { WorkspaceViewState } from "./types";

export interface MobileSidebarDrawerProps {
  view: WorkspaceViewState;
  categories: ChatCategory[];
  mentionTotal: number;
  showVoice: boolean;
  onCloseSidebar$: QRL<() => void>;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onSearchFromSidebar$: QRL<() => void>;
  onThreadsFromSidebar$: QRL<() => void>;
  onMentionsFromSidebar$: QRL<() => void>;
  onOpenWorkspaceMenu$: QRL<() => void>;
  onPresenceChange$: QRL<(presence: ChatUser["presence"], statusNote: string) => void>;
  onBrowseChannels$: QRL<() => void>;
  onCreateChannel$: QRL<() => void>;
  onCreateDm$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$: QRL<(message: string) => void>;
}

export const MobileSidebarDrawer = component$<MobileSidebarDrawerProps>((props) => {
  const { view, categories, mentionTotal, showVoice } = props;
  return (
    <div class="fixed inset-0 z-50 md:hidden">
      <button
        type="button"
        aria-label="Close navigation"
        onClick$={props.onCloseSidebar$}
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
          workspaceName={view.activeWorkspaceName}
          categories={categories}
          users={view.usersView}
          currentUser={view.currentUser}
          activeRoomId={view.activeRoomId}
          pendingRoomId={view.pendingRoomId}
          connectedVoiceRoomId={view.connectedVoiceRoomId}
          voiceParticipants={view.voiceParticipants}
          threadCount={view.threadsView.length}
          mentionCount={mentionTotal}
          threadActive={view.threadOpen && !showVoice}
          micMuted={view.micMuted}
          deafened={view.deafened}
          onSelectRoom$={props.onSelectRoom$}
          onOpenSearch$={props.onSearchFromSidebar$}
          onOpenThreads$={props.onThreadsFromSidebar$}
          onOpenMentions$={props.onMentionsFromSidebar$}
          onOpenWorkspaces$={props.onOpenWorkspaceMenu$}
          onPresenceChange$={props.onPresenceChange$}
          onBrowseChannels$={props.onBrowseChannels$}
          onCreateChannel$={props.onCreateChannel$}
          onCreateDm$={props.onCreateDm$}
          onToggleMic$={props.onToggleMic$}
          onToggleDeafen$={props.onToggleDeafen$}
          onOpenSettings$={props.onOpenSettings$}
          onSignOut$={props.onSignOut$}
          onToast$={props.onToast$}
          onClose$={props.onCloseSidebar$}
        />
      </div>
    </div>
  );
});
