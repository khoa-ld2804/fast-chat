/* Pure workspace/company domain types: identity, channels per workspace,
 * guarded directory operations and outcomes. No Qwik/DOM imports. */
import type {
  WorkspaceGeneralDraft,
  WorkspaceGeneralErrors,
  WorkspaceGeneralSettings,
  WorkspaceState,
} from "../permissions/types";

export type WorkspaceTone = "accent" | "success" | "warning" | "danger" | "neutral";
export type WorkspaceChannelKind = "text" | "voice" | "forum" | "document" | "dm";
/** Channels a member can create from the channel dialog (DMs go through openDirectMessage). */
export type WorkspaceCreateChannelKind = Exclude<WorkspaceChannelKind, "dm">;

/** Persistent workspace/company identity. `initials` mirrors the general-panel icon. */
export interface WorkspaceRecord {
  id: string;
  name: string;
  initials: string;
  tone: WorkspaceTone;
  domain: string;
  inviteCode: string;
  ownerId: string;
  role?: "owner" | "admin" | "member";
  memberCount?: number;
  createdAt: string;
  unread?: boolean;
}

/** Channel owned by exactly one workspace. Ids are globally unique for room merging. */
export interface WorkspaceChannel {
  id: string;
  workspaceId: string;
  name: string;
  kind: WorkspaceChannelKind;
  topic: string;
  category: string;
  /** Empty means open to every member of the workspace. */
  memberIds: string[];
  createdBy: string;
  createdAt: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
}

export interface WorkspaceDirectory {
  schema: 1;
  activeWorkspaceId: string;
  workspaces: WorkspaceRecord[];
  channels: WorkspaceChannel[];
}

export interface WorkspaceGeneralPatch extends WorkspaceGeneralDraft {
  /** Optional icon/initials alias used by rename flows. */
  initials?: string;
}

export interface WorkspaceGeneralResult {
  ok: boolean;
  directory: WorkspaceDirectory;
  error?: string;
  field?: keyof WorkspaceGeneralErrors | "initials";
  changed?: boolean;
  workspace?: WorkspaceRecord;
}

export interface WorkspaceOpResult {
  ok: boolean;
  directory: WorkspaceDirectory;
  error?: string;
  field?: string;
  changed?: boolean;
  workspace?: WorkspaceRecord;
  channel?: WorkspaceChannel;
}

export interface CreateWorkspaceInput {
  name: string;
  initials?: string;
  tone?: WorkspaceTone;
  /** Optional explicit id (tests/imports). Otherwise slugified from name. */
  id?: string;
  domain?: string;
  inviteCode?: string;
  ownerId?: string;
  memberIds?: readonly string[];
  createdAt?: string;
}

export interface CreateChannelInput {
  name: string;
  kind?: WorkspaceCreateChannelKind;
  topic?: string;
  category?: string;
  id?: string;
  memberIds?: readonly string[];
  createdBy?: string;
  createdAt?: string;
}

export interface OpenDirectMessageInput {
  userId: string;
  userName?: string;
  memberIds?: readonly string[];
  createdAt?: string;
}

export interface WorkspaceChannelGroup {
  id: string;
  label: string;
  channels: WorkspaceChannel[];
}

export type WorkspaceGeneralFields = WorkspaceGeneralSettings;
export type WorkspaceAccessState = WorkspaceState;
