import { $, component$, isBrowser, useContextProvider } from "@qwik.dev/core";
import { useSendMode } from "~/data/appearance/qwik";
import { authActions } from "~/data/auth/qwik";
import { useChatWorkspace } from "~/data/chat/qwik";
import { SendModeContext } from "./Composer";
import { WorkspaceView } from "./WorkspaceView";
import type { WorkspaceProps, WorkspaceTemplate } from "./workspace/types";

export type { WorkspaceProps, WorkspaceTemplate };

/** Thin workspace container: adapter state/actions + send-mode context -> view. */
export const Workspace = component$<WorkspaceProps>((props) => {
  const workspace = useChatWorkspace(props);
  const sendMode = useSendMode();
  useContextProvider(SendModeContext, sendMode);
  const { actions } = workspace;

  /** End both the preview workspace state and the real mock auth session. */
  const signOut$ = $(() => {
    actions.onSignOut$();
    authActions().logout();
    if (isBrowser) window.location.assign("/login/");
  });

  return (
    <WorkspaceView
      view={workspace.view}
      template={props.template}
      onSelectWorkspace$={actions.onSelectWorkspace$}
      onSelectRoom$={actions.onSelectRoom$}
      onSelectSearchResult$={actions.onSelectSearchResult$}
      onSaveRoomTopic$={actions.onSaveRoomTopic$}
      onSetRoomNotify$={actions.onSetRoomNotify$}
      onCopyChannelLink$={actions.onCopyChannelLink$}
      onLeaveChannel$={actions.onLeaveChannel$}
      onLeaveVoice$={actions.onLeaveVoice$}
      onToggleMic$={actions.onToggleMic$}
      onToggleDeafen$={actions.onToggleDeafen$}
      onSelectThread$={actions.onSelectThread$}
      onClearReply$={actions.onClearReply$}
      onSendMessage$={actions.onSendMessage$}
      onToggleReaction$={actions.onToggleReaction$}
      onSetReply$={actions.onSetReply$}
      onSendReply$={actions.onSendReply$}
      onOpenThread$={actions.onOpenThread$}
      onShowThreadList$={actions.onShowThreadList$}
      onCloseThreads$={actions.onCloseThreads$}
      onToggleThreads$={actions.onToggleThreads$}
      onToggleDetails$={actions.onToggleDetails$}
      onOpenSearch$={actions.onOpenSearch$}
      onOpenMentions$={actions.onOpenMentions$}
      onSearchQueryChange$={actions.onSearchQueryChange$}
      onSearchScopeChange$={actions.onSearchScopeChange$}
      onCloseSearch$={actions.onCloseSearch$}
      onOpenSettings$={actions.onOpenSettings$}
      onCloseSettings$={actions.onCloseSettings$}
      onSyncSettingsSection$={actions.onSyncSettingsSection$}
      onSaveSettings$={actions.onSaveSettings$}
      onSignOut$={signOut$}
      onOpenSidebar$={actions.onOpenSidebar$}
      onCloseSidebar$={actions.onCloseSidebar$}
      onSelectFromSidebar$={actions.onSelectFromSidebar$}
      onThreadsFromSidebar$={actions.onThreadsFromSidebar$}
      onMentionsFromSidebar$={actions.onMentionsFromSidebar$}
      onSettingsFromSidebar$={actions.onSettingsFromSidebar$}
      onToast$={actions.onToast$}
      onDismissToast$={actions.onDismissToast$}
      onSearchFromSidebar$={actions.onSearchFromSidebar$}
      onCreateWorkspace$={actions.onCreateWorkspace$}
      onCreateRoom$={actions.onCreateRoom$}
      onJoinRoom$={actions.onJoinRoom$}
      onLeaveRoom$={actions.onLeaveRoom$}
      onEditMessage$={actions.onEditMessage$}
      onDeleteMessage$={actions.onDeleteMessage$}
      onTogglePin$={actions.onTogglePin$}
      onCopyMessageLink$={actions.onCopyMessageLink$}
      onMarkRead$={actions.onMarkRead$}
      onTypingChange$={actions.onTypingChange$}
      onSaveDraft$={actions.onSaveDraft$}
      onClearDraft$={actions.onClearDraft$}
      onSetPresence$={actions.onSetPresence$}
    />
  );
});
