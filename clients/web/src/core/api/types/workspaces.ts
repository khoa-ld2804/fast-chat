/* Workspace directory, channel, and access contracts. */

import type { WorkspaceState } from "../../permissions/types";
import type { MemberRole } from "./common";

export type WorkspaceTone =
  | "accent"
  | "success"
  | "warning"
  | "danger"
  | "neutral";
export type WorkspaceChannelKind =
  | "text"
  | "voice"
  | "forum"
  | "document"
  | "dm";

export interface Workspace {
  id: string;
  name: string;
  initials: string;
  tone: WorkspaceTone;
  domain: string;
  inviteCode: string;
  ownerId: string;
  createdAt: string;
  /** Caller's workspace role from WorkspaceService (owner/admin/member). */
  role?: MemberRole;
  memberCount?: number;
  unread?: boolean;
}

export interface WorkspaceChannel {
  id: string;
  workspaceId: string;
  name: string;
  kind: WorkspaceChannelKind;
  topic: string;
  category: string;
  memberIds: string[];
  createdBy: string;
  createdAt: string;
  unread?: number;
  mentions?: number;
  muted?: boolean;
}

export interface WorkspaceDirectoryView {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  channels: WorkspaceChannel[];
  /** Mock convenience: per-workspace member/role/invite/audit state (permissions shape). */
  access?: Record<string, WorkspaceState>;
}

export interface GetWorkspaceAccessRequest {
  workspaceId: string;
}

export interface UpdateWorkspaceAccessRequest {
  workspaceId: string;
  state: WorkspaceState;
}

export interface WorkspaceAccessResponse {
  workspaceId: string;
  state: WorkspaceState;
}

export interface WorkspaceMutationResponse extends WorkspaceDirectoryView {
  workspace?: Workspace;
  channel?: WorkspaceChannel;
  created?: boolean;
}

export interface SelectWorkspaceRequest {
  workspaceId: string;
}

export interface CreateWorkspaceRequest {
  name: string;
  initials?: string;
  clientRequestId?: string;
}

export interface UpdateWorkspaceGeneralRequest {
  workspaceId: string;
  name: string;
  icon: string;
  domain: string;
  inviteCode: string;
}

export interface RenameWorkspaceRequest {
  workspaceId: string;
  name: string;
}

export interface DeleteWorkspaceRequest {
  workspaceId: string;
}

export interface CreateWorkspaceChannelRequest {
  workspaceId: string;
  name: string;
  kind?:
    | Exclude<WorkspaceChannelKind, "dm">
    | "text"
    | "voice"
    | "forum"
    | "document";
  topic?: string;
  category?: string;
  clientRequestId?: string;
}

export interface OpenWorkspaceDmRequest {
  workspaceId: string;
  userId: string;
  userName?: string;
  clientRequestId?: string;
}
