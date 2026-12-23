/* Public types for the workspace controller facade and its operation helpers. */
import type { ChatApi } from "../../../core/api/types.ts";
import type {
  WorkspaceGeneralSettings,
  WorkspaceState,
} from "../../../core/permissions/types.ts";
import type {
  WorkspaceChannel,
  WorkspaceChannelGroup,
  WorkspaceDirectory,
  WorkspaceRecord,
} from "../../../core/workspace/index.ts";
import type { WorkspaceKeyValueStorage } from "../storage.ts";

export interface WorkspaceSnapshot {
  ready: boolean;
  directory: WorkspaceDirectory;
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  activeWorkspace: WorkspaceRecord;
  general: WorkspaceGeneralSettings;
  channels: WorkspaceChannel[];
  channelGroups: WorkspaceChannelGroup[];
  access: WorkspaceState;
  syncing: boolean;
  syncError: string | null;
}

export interface WorkspaceMutationResult {
  ok: boolean;
  error?: string;
  field?: string;
  changed?: boolean;
  snapshot: WorkspaceSnapshot;
  workspace?: WorkspaceRecord;
  channel?: WorkspaceChannel;
}

export interface WorkspaceControllerOptions {
  storage?: WorkspaceKeyValueStorage | null;
  api?: Pick<ChatApi, "workspaces">["workspaces"];
  /** Resolves once the mock session is ready (browser wiring). */
  ready?: () => Promise<void>;
  /** Injectable ISO clock for deterministic tests. */
  now?: () => string;
}
