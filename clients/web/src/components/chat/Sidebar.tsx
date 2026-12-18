import { component$, type QRL } from "@qwik.dev/core";
import type { SettingsSectionId } from "~/preview-settings";
import {
  cx,
  type ChatCategory,
  type ChatUser,
  type ChatVoiceParticipant,
} from "./primitives";
import { SidebarCategories } from "./workspace/sidebar/SidebarCategories";
import { SidebarFooter } from "./workspace/sidebar/SidebarFooter";
import { SidebarHeader } from "./workspace/sidebar/SidebarHeader";

export interface SidebarProps {
  workspaceName: string;
  categories: ChatCategory[];
  users: Record<string, ChatUser>;
  currentUser: ChatUser;
  activeRoomId: string | null;
  /** Target room currently loading (preview fetch simulation); shows a pending row. */
  pendingRoomId?: string | null;
  connectedVoiceRoomId: string | null;
  voiceParticipants: Record<string, ChatVoiceParticipant[]>;
  threadCount: number;
  mentionCount: number;
  threadActive: boolean;
  micMuted: boolean;
  deafened: boolean;
  onSelectRoom$: QRL<(roomId: string) => void>;
  onOpenSearch$: QRL<() => void>;
  onOpenThreads$: QRL<() => void>;
  onOpenMentions$: QRL<() => void>;
  onOpenWorkspaces$?: QRL<() => void>;
  onBrowseChannels$?: QRL<() => void>;
  onCreateChannel$?: QRL<() => void>;
  onCreateDm$?: QRL<() => void>;
  onPresenceChange$?: QRL<(presence: ChatUser["presence"], statusNote: string) => void>;
  onToggleMic$: QRL<() => void>;
  onToggleDeafen$: QRL<() => void>;
  onOpenSettings$: QRL<(section?: SettingsSectionId) => void>;
  onSignOut$: QRL<() => void>;
  onToast$?: QRL<(message: string) => void>;
  /** Rendered inside the mobile off-canvas drawer: fills its container and enlarges touch targets. */
  drawer?: boolean;
  /** Drawer-only close affordance next to the workspace masthead. */
  onClose$?: QRL<() => void>;
}

export const Sidebar = component$<SidebarProps>((props) => {
  return (
    <aside
      aria-label="Workspace navigation"
      class={cx(
        "chat-sidebar flex h-full shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-1)]",
        props.drawer ? "w-full overscroll-contain" : "w-[var(--sidebar-w)]",
      )}
      style={{
        backgroundImage:
          "linear-gradient(180deg, color-mix(in oklab, var(--accent) 10%, var(--surface-1)) 0%, var(--surface-1) 240px)",
      }}
    >
      <SidebarHeader
        workspaceName={props.workspaceName}
        drawer={props.drawer}
        onClose$={props.onClose$}
        onOpenSearch$={props.onOpenSearch$}
        threadCount={props.threadCount}
        mentionCount={props.mentionCount}
        threadActive={props.threadActive}
        onOpenThreads$={props.onOpenThreads$}
        onOpenMentions$={props.onOpenMentions$}
        onOpenWorkspaces$={props.onOpenWorkspaces$}
        onBrowseChannels$={props.onBrowseChannels$}
        onCreateChannel$={props.onCreateChannel$}
        onCreateDm$={props.onCreateDm$}
      />

      <SidebarCategories
        categories={props.categories}
        drawer={props.drawer}
        users={props.users}
        activeRoomId={props.activeRoomId}
        pendingRoomId={props.pendingRoomId}
        connectedVoiceRoomId={props.connectedVoiceRoomId}
        voiceParticipants={props.voiceParticipants}
        onSelectRoom$={props.onSelectRoom$}
      />

      <SidebarFooter
        currentUser={props.currentUser}
        drawer={props.drawer}
        micMuted={props.micMuted}
        deafened={props.deafened}
        onToggleMic$={props.onToggleMic$}
        onToggleDeafen$={props.onToggleDeafen$}
        onOpenSettings$={props.onOpenSettings$}
        onSignOut$={props.onSignOut$}
        onToast$={props.onToast$}
        onOpenWorkspaces$={props.onOpenWorkspaces$}
        onPresenceChange$={props.onPresenceChange$}
      />
    </aside>
  );
});
