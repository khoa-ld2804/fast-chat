/* Modal overlays + toast for the workspace composition. */
import { component$, type QRL } from "@qwik.dev/core";
import { SettingsDialog } from "~/preview-settings";
import type { SettingsSectionId } from "~/preview-settings";
import type { SearchResult } from "~/core/search";
import { ChannelBrowserDialog } from "../workspace/sidebar/ChannelBrowserDialog";
import {
  CreateChannelDialog,
  type NewChannelKind,
} from "../workspace/sidebar/CreateChannelDialog";
import { InviteDialog } from "../workspace/sidebar/InviteDialog";
import { NewDmDialog } from "../workspace/sidebar/NewDmDialog";
import { WorkspaceCreateDialog } from "../workspace/sidebar/WorkspaceCreateDialog";
import { WorkspaceMenuDialog } from "../workspace/sidebar/WorkspaceMenuDialog";
import { GlobalSearch } from "../GlobalSearch";
import {
  Toast,
  type ChatRoom,
  type SearchScope,
} from "../primitives";
import type { WorkspaceOverlay, WorkspaceViewState } from "./types";
import { listSeedRooms } from "./view-model";

export interface WorkspaceOverlaysProps {
  view: WorkspaceViewState;
  overlay: WorkspaceOverlay;
  inviteRoom: ChatRoom | null;
  existingChannelNames: string[];
  onShowOverlay$: QRL<(overlay: WorkspaceOverlay) => void>;
  onCloseOverlay$: QRL<() => void>;
  onSelectSearchResult$: QRL<(result: SearchResult) => void>;
  onSearchQueryChange$: QRL<(query: string) => void>;
  onSearchScopeChange$: QRL<(scope: SearchScope) => void>;
  onCloseSearch$: QRL<() => void>;
  onSyncSettingsSection$: QRL<(section: SettingsSectionId) => void>;
  onSaveSettings$: QRL<(name: string) => void>;
  onCloseSettings$: QRL<() => void>;
  onSignOut$: QRL<() => void>;
  onToast$: QRL<(message: string) => void>;
  onDismissToast$: QRL<() => void>;
  onSelectWorkspace$: QRL<(workspaceId: string) => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onOpenRoomFromModal$: QRL<(roomId: string) => void>;
  onJoinRoom$: QRL<(roomId: string) => void>;
  onCreateWorkspace$: QRL<(name: string, initials?: string) => void>;
  onCreateChannel$: QRL<(name: string, topic: string, kind: NewChannelKind) => void>;
  onCreateDm$: QRL<(userId: string) => void>;
}

export const WorkspaceOverlays = component$<WorkspaceOverlaysProps>((props) => {
  const { view, overlay, inviteRoom, existingChannelNames } = props;
  return (
    <>
      {view.searchOpen && (
        <GlobalSearch
          open={true}
          initialQuery={view.searchQuery}
          initialScope={view.searchScope}
          workspaceId={view.activeWorkspaceId}
          users={view.usersView}
          autoFocus={view.live}
          onQueryChange$={props.onSearchQueryChange$}
          onScopeChange$={props.onSearchScopeChange$}
          onSelectResult$={props.onSelectSearchResult$}
          onClose$={props.onCloseSearch$}
        />
      )}

      {view.settingsOpen && (
        <SettingsDialog
          currentUser={view.currentUser}
          initialSection={view.settingsSection}
          onSectionChange$={props.onSyncSettingsSection$}
          onSave$={props.onSaveSettings$}
          onClose$={props.onCloseSettings$}
          onSignOut$={props.onSignOut$}
          onToast$={props.onToast$}
        />
      )}

      {overlay === "workspace-menu" && (
        <WorkspaceMenuDialog
          workspaces={view.workspaceList}
          activeWorkspaceId={view.activeWorkspaceId}
          activeWorkspaceName={view.activeWorkspaceName}
          onSelectWorkspace$={props.onSelectWorkspace$}
          onCreateWorkspace$={() => props.onShowOverlay$("workspace-create")}
          onOpenSettings$={props.onOpenSettings$}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {overlay === "workspace-create" && (
        <WorkspaceCreateDialog
          workspaces={view.workspaceList}
          onCreate$={props.onCreateWorkspace$}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {overlay === "browse" && (
        <ChannelBrowserDialog
          workspaceName={view.activeWorkspaceName}
          rooms={listSeedRooms(view.SEED)}
          currentUser={view.currentUser}
          activeRoomId={view.activeRoomId}
          onOpenRoom$={props.onOpenRoomFromModal$}
          onJoinRoom$={props.onJoinRoom$}
          onCreateChannel$={() => props.onShowOverlay$("create-channel")}
          onCreateDm$={() => props.onShowOverlay$("create-dm")}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {overlay === "create-channel" && (
        <CreateChannelDialog
          workspaceName={view.activeWorkspaceName}
          existingNames={existingChannelNames}
          onCreate$={props.onCreateChannel$}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {overlay === "create-dm" && (
        <NewDmDialog
          workspaceName={view.activeWorkspaceName}
          currentUser={view.currentUser}
          users={view.usersView}
          rooms={listSeedRooms(view.SEED)}
          onOpenRoom$={props.onOpenRoomFromModal$}
          onCreateDm$={props.onCreateDm$}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {overlay === "invite" && inviteRoom && (
        <InviteDialog
          workspaceName={view.activeWorkspaceName}
          room={inviteRoom}
          users={view.usersView}
          currentUserId={view.currentUser.id}
          onToast$={props.onToast$}
          onClose$={props.onCloseOverlay$}
        />
      )}

      {view.toastMessage && (
        <Toast message={view.toastMessage} contained onDismiss$={props.onDismissToast$} />
      )}
    </>
  );
});
