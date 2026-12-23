/* Desktop / tablet persistent chrome: workspace rail + sidebar. */
import { component$, type QRL } from "@qwik.dev/core";
import type { SettingsSectionId } from "~/preview-settings";
import type { ChatCategory, ChatUser } from "../primitives";
import { Sidebar } from "../Sidebar";
import { WorkspaceRail } from "../WorkspaceRail";
import type { WorkspaceViewState } from "./types";

export interface DesktopWorkspaceChromeProps {
  view: WorkspaceViewState;
  categories: ChatCategory[];
  mentionTotal: number;
  showVoice: boolean;
  onSelectWorkspace$: QRL<(workspaceId: string) => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onAddWorkspace$: QRL<() => void>;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onOpenSearch$: QRL<() => void>;
  onShowThreadList$: QRL<() => void>;
  onOpenMentions$: QRL<() => void>;
  onOpenWorkspaceMenu$: QRL<() => void>;
  onPresenceChange$: QRL<(presence: ChatUser["presence"], statusNote: string) => void>;
  onBrowseChannels$: QRL<() => void>;
  onCreateChannel$: QRL<() => void>;
  onCreateDm$: QRL<() => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onSignOut$: QRL<() => void>;
  onToast$: QRL<(message: string) => void>;
}

export const DesktopWorkspaceChrome = component$<DesktopWorkspaceChromeProps>((props) => {
  const { view, categories, mentionTotal, showVoice } = props;
  return (
    <div class="hidden h-full shrink-0 md:flex">
      <WorkspaceRail
        workspaces={view.workspaceList}
        activeWorkspaceId={view.activeWorkspaceId}
        onSelectWorkspace$={props.onSelectWorkspace$}
        onAddWorkspace$={props.onAddWorkspace$}
        onOpenSettings$={props.onOpenSettings$}
      />

      <Sidebar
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
        onOpenSearch$={props.onOpenSearch$}
        onOpenThreads$={props.onShowThreadList$}
        onOpenMentions$={props.onOpenMentions$}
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
      />
    </div>
  );
});
