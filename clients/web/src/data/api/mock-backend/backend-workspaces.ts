import { apiErrors } from "../../../core/api/index.ts";
import { normalizeWorkspaceState } from "../../../core/permissions/seed.ts";
import type { WorkspaceState } from "../../../core/permissions/types.ts";
import {
  createChannel as createWorkspaceChannelOp,
  createDefaultWorkspaceDirectory,
  createWorkspace as createWorkspaceOp,
  createWorkspaceAccessState,
  deleteWorkspace as deleteWorkspaceOp,
  findWorkspace as findWorkspaceRecord,
  openDirectMessage as openWorkspaceDmOp,
  renameWorkspace as renameWorkspaceOp,
  selectWorkspace as selectWorkspaceOp,
  updateWorkspaceGeneral as updateWorkspaceGeneralOp,
  type WorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import type {
  CreateWorkspaceChannelRequest,
  CreateWorkspaceRequest,
  DeleteWorkspaceRequest,
  GetWorkspaceAccessRequest,
  OpenWorkspaceDmRequest,
  RenameWorkspaceRequest,
  Room,
  SelectWorkspaceRequest,
  UpdateWorkspaceAccessRequest,
  UpdateWorkspaceGeneralRequest,
  Workspace,
  WorkspaceAccessResponse,
  WorkspaceChannel,
  WorkspaceDirectoryView,
  WorkspaceMutationResponse,
} from "../../../core/api/types.ts";
import { clone, isRecord, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const workspaceMethods = {
  /* ---- workspaces (company directory extension) ---- */

  workspaceDirectory(): WorkspaceDirectory {
    return {
      schema: 1,
      activeWorkspaceId: this.state.activeWorkspaceId,
      workspaces: this.state.workspaces,
      channels: this.state.channels,
    };
  },

  workspaceAccessView(): Record<string, WorkspaceState> {
    const access: Record<string, WorkspaceState> = {};
    for (const workspace of this.state.workspaces) {
      access[workspace.id] =
        this.state.workspaceAccess[workspace.id] ??
        createWorkspaceAccessState(workspace);
    }
    return clone(access);
  },

  workspaceView(): WorkspaceDirectoryView {
    return {
      workspaces: clone(this.state.workspaces),
      activeWorkspaceId: this.state.activeWorkspaceId,
      channels: clone(this.state.channels),
      access: this.workspaceAccessView(),
    };
  },

  reconcileWorkspaceAccess(directory: WorkspaceDirectory): void {
    const next: Record<string, WorkspaceState> = {};
    for (const workspace of directory.workspaces) {
      next[workspace.id] = createWorkspaceAccessState(
        workspace,
        this.state.workspaceAccess[workspace.id],
      );
    }
    this.state.workspaceAccess = next;
  },

  commitWorkspaceDirectory(
    directory: WorkspaceDirectory,
    extra: {
      workspace?: Workspace;
      channel?: WorkspaceChannel;
      created?: boolean;
    } = {},
  ): WorkspaceMutationResponse {
    this.state.activeWorkspaceId = directory.activeWorkspaceId;
    this.state.workspaces = directory.workspaces;
    this.state.channels = directory.channels;
    this.reconcileWorkspaceAccess(directory);
    this.persist();
    return {
      ...this.workspaceView(),
      ...(extra.workspace ? { workspace: clone(extra.workspace) } : {}),
      ...(extra.channel ? { channel: clone(extra.channel) } : {}),
      ...(extra.created !== undefined ? { created: extra.created } : {}),
    };
  },

  appendWorkspaceRoom(channel: WorkspaceChannel): void {
    if (this.state.rooms.some((room) => room.id === channel.id)) return;
    const kind: Room["kind"] =
      channel.kind === "dm"
        ? "direct"
        : channel.kind === "forum"
          ? "forum"
          : channel.kind === "document"
            ? "document"
            : "group";
    const now = this.nowMs();
    const room: Room = {
      id: channel.id,
      kind,
      name: channel.name,
      topic: channel.topic,
      ownerId: channel.createdBy,
      lastSeq: 0,
      lastActivityAtMs: now,
      createdAt: channel.createdAt,
      memberIds: [...channel.memberIds],
    };
    this.state.rooms.push(room);
    for (const memberId of channel.memberIds) {
      if (!this.state.users[memberId]) continue;
      this.state.members.push({
        roomId: room.id,
        userId: memberId,
        role: memberId === channel.createdBy ? "owner" : "member",
        joinedAt: channel.createdAt,
      });
    }
    this.state.readStates[`${room.id}:${channel.createdBy}`] = {
      roomId: room.id,
      userId: channel.createdBy,
      lastReadSeq: 0,
      updatedAt: iso(now),
    };
  },

  async listWorkspaces(): Promise<WorkspaceDirectoryView> {
    await this.arrive();
    this.requireUserId();
    return this.workspaceView();
  },

  async selectWorkspace(
    req: SelectWorkspaceRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = selectWorkspaceOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
    );
    if (!result.ok) throw apiErrors.notFound(result.error);
    if (!result.changed) {
      return {
        ...this.workspaceView(),
        ...(result.workspace ? { workspace: clone(result.workspace) } : {}),
      };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
      created: false,
    });
  },

  async createWorkspace(
    req: CreateWorkspaceRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const result = createWorkspaceOp(this.workspaceDirectory(), {
      name: req?.name ?? "",
      initials: req?.initials,
      ownerId: userId,
      createdAt: iso(this.nowMs()),
    });
    if (!result.ok) {
      throw apiErrors.invalidArgument(
        result.error ?? "Invalid workspace",
        result.field,
      );
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
      created: true,
    });
  },

  async updateWorkspaceGeneral(
    req: UpdateWorkspaceGeneralRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = updateWorkspaceGeneralOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      {
        name: req?.name ?? "",
        icon: req?.icon ?? "",
        domain: req?.domain ?? "",
        inviteCode: req?.inviteCode ?? "",
      },
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(
        result.error ?? "Invalid workspace details",
        result.field,
      );
    }
    if (!result.changed) {
      return {
        ...this.workspaceView(),
        ...(result.workspace ? { workspace: clone(result.workspace) } : {}),
      };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  },

  async renameWorkspace(
    req: RenameWorkspaceRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = renameWorkspaceOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      req?.name ?? "",
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(
        result.error ?? "Invalid workspace name",
        result.field,
      );
    }
    if (!result.changed) {
      return {
        ...this.workspaceView(),
        ...(result.workspace ? { workspace: clone(result.workspace) } : {}),
      };
    }
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  },

  async deleteWorkspace(
    req: DeleteWorkspaceRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const directory = this.workspaceDirectory();
    const workspaceId = req?.workspaceId ?? "";
    if (!findWorkspaceRecord(directory, workspaceId)) {
      throw apiErrors.notFound("That workspace no longer exists.");
    }
    const result = deleteWorkspaceOp(directory, workspaceId);
    if (!result.ok) {
      throw apiErrors.invalidArgument(
        result.error ?? "Workspace can't be deleted",
        "workspaceId",
      );
    }
    const removedRoomIds = new Set(
      directory.channels
        .filter((channel) => channel.workspaceId === workspaceId)
        .map((channel) => channel.id),
    );
    this.state.rooms = this.state.rooms.filter(
      (room) => !removedRoomIds.has(room.id),
    );
    this.state.members = this.state.members.filter((member) =>
      this.state.rooms.some((room) => room.id === member.roomId),
    );
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.workspace ? { workspace: result.workspace } : {}),
    });
  },

  async createWorkspaceChannel(
    req: CreateWorkspaceChannelRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const result = createWorkspaceChannelOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      {
        name: req?.name ?? "",
        kind: req?.kind,
        topic: req?.topic,
        category: req?.category,
        createdBy: userId,
        createdAt: iso(this.nowMs()),
      },
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(
        result.error ?? "Invalid channel",
        result.field,
      );
    }
    if (result.channel) this.appendWorkspaceRoom(result.channel);
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.channel ? { channel: result.channel } : {}),
      created: true,
    });
  },

  async resetWorkspaces(): Promise<WorkspaceDirectoryView> {
    await this.arrive();
    this.requireUserId();
    const seeded = createDefaultWorkspaceDirectory();
    this.state.activeWorkspaceId = seeded.activeWorkspaceId;
    this.state.workspaces = seeded.workspaces;
    this.state.channels = seeded.channels;
    const access: Record<string, WorkspaceState> = {};
    for (const workspace of seeded.workspaces) {
      access[workspace.id] = createWorkspaceAccessState(workspace);
    }
    this.state.workspaceAccess = access;
    this.persist();
    return this.workspaceView();
  },

  async getWorkspaceAccess(
    req: GetWorkspaceAccessRequest,
  ): Promise<WorkspaceAccessResponse> {
    await this.arrive();
    this.requireUserId();
    const workspace = this.state.workspaces.find(
      (item) => item.id === req?.workspaceId,
    );
    if (!workspace)
      throw apiErrors.notFound("That workspace no longer exists.");
    const state =
      this.state.workspaceAccess[workspace.id] ??
      createWorkspaceAccessState(workspace);
    return { workspaceId: workspace.id, state: clone(state) };
  },

  async updateWorkspaceAccess(
    req: UpdateWorkspaceAccessRequest,
  ): Promise<WorkspaceAccessResponse> {
    await this.arrive();
    this.requireUserId();
    const workspace = this.state.workspaces.find(
      (item) => item.id === req?.workspaceId,
    );
    if (!workspace)
      throw apiErrors.notFound("That workspace no longer exists.");
    if (!isRecord(req?.state)) {
      throw apiErrors.invalidArgument(
        "Workspace access state is required",
        "state",
      );
    }
    const state = createWorkspaceAccessState(
      workspace,
      normalizeWorkspaceState(req.state as unknown as WorkspaceState),
    );
    this.state.workspaceAccess[workspace.id] = state;
    this.persist();
    return { workspaceId: workspace.id, state: clone(state) };
  },

  async openWorkspaceDirectMessage(
    req: OpenWorkspaceDmRequest,
  ): Promise<WorkspaceMutationResponse> {
    await this.arrive();
    this.requireUserId();
    const result = openWorkspaceDmOp(
      this.workspaceDirectory(),
      req?.workspaceId ?? "",
      {
        userId: req?.userId ?? "",
        userName: req?.userName,
        createdAt: iso(this.nowMs()),
      },
    );
    if (!result.ok) {
      if (result.error === "That workspace no longer exists.") {
        throw apiErrors.notFound(result.error);
      }
      throw apiErrors.invalidArgument(
        result.error ?? "Invalid direct message",
        result.field,
      );
    }
    if (result.changed && result.channel)
      this.appendWorkspaceRoom(result.channel);
    return this.commitWorkspaceDirectory(result.directory, {
      ...(result.channel ? { channel: result.channel } : {}),
      created: result.changed === true,
    });
  },
} satisfies ThisType<MockBackendInternal>;
