/* Pure-domain mutation operations invoked by WorkspaceController actions. */
import type { ChatApi, WorkspaceDirectoryView } from "../../../core/api/types.ts";
import { canEditWorkspace } from "../../../core/permissions/checks.ts";
import type { RoleId, WorkspaceGeneralDraft } from "../../../core/permissions/types.ts";
import {
  activeWorkspace,
  createChannel,
  createWorkspace,
  createWorkspaceAccessState,
  deleteWorkspace,
  openDirectMessage,
  renameWorkspace,
  selectWorkspace,
  updateWorkspaceGeneral,
  type CreateChannelInput,
  type WorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import type { WorkspaceAccessMap } from "../storage.ts";
import type { WorkspaceMutationResult, WorkspaceSnapshot } from "./types.ts";

export interface WorkspaceActionRuntime {
  readonly directory: WorkspaceDirectory;
  readonly accessByWorkspace: WorkspaceAccessMap;
  readonly now: () => string;
  getSnapshot(): WorkspaceSnapshot;
  commitDirectory(directory: WorkspaceDirectory): void;
  enqueue(
    run: (
      workspaces: Pick<ChatApi, "workspaces">["workspaces"],
    ) => Promise<WorkspaceDirectoryView | void>,
  ): void;
}

export function selectWorkspaceAction(
  runtime: WorkspaceActionRuntime,
  workspaceId: string,
): WorkspaceMutationResult {
  const result = selectWorkspace(runtime.directory, workspaceId);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "That workspace no longer exists.",
      snapshot: runtime.getSnapshot(),
    };
  }
  if (!result.changed) {
    return {
      ok: true,
      changed: false,
      snapshot: runtime.getSnapshot(),
      workspace: result.workspace,
    };
  }
  runtime.commitDirectory(result.directory);
  runtime.enqueue((workspaces) => workspaces.select({ workspaceId }));
  return {
    ok: true,
    changed: true,
    snapshot: runtime.getSnapshot(),
    workspace: result.workspace ? { ...result.workspace } : undefined,
  };
}

export function createWorkspaceAction(
  runtime: WorkspaceActionRuntime,
  input: string | { name: string; initials?: string },
): WorkspaceMutationResult {
  const name = typeof input === "string" ? input : input.name;
  const initials = typeof input === "string" ? undefined : input.initials;
  const active = activeWorkspace(runtime.directory);
  const result = createWorkspace(runtime.directory, {
    name,
    initials,
    ownerId: active.ownerId,
    createdAt: runtime.now(),
  });
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't create the workspace.",
      field: result.field,
      snapshot: runtime.getSnapshot(),
    };
  }
  runtime.commitDirectory(result.directory);
  runtime.enqueue((workspaces) =>
    workspaces.create({ name: result.workspace!.name, initials }),
  );
  return {
    ok: true,
    changed: true,
    snapshot: runtime.getSnapshot(),
    workspace: result.workspace ? { ...result.workspace } : undefined,
  };
}

export function renameWorkspaceAction(
  runtime: WorkspaceActionRuntime,
  workspaceId: string,
  name: string,
): WorkspaceMutationResult {
  const result = renameWorkspace(runtime.directory, workspaceId, name);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't rename the workspace.",
      field: result.field,
      snapshot: runtime.getSnapshot(),
    };
  }
  if (result.changed) {
    runtime.commitDirectory(result.directory);
    runtime.enqueue((workspaces) =>
      workspaces.rename({ workspaceId, name: result.workspace!.name }),
    );
  }
  return {
    ok: true,
    changed: result.changed === true,
    snapshot: runtime.getSnapshot(),
    workspace: result.workspace ? { ...result.workspace } : undefined,
  };
}

export function deleteWorkspaceAction(
  runtime: WorkspaceActionRuntime,
  workspaceId: string,
): WorkspaceMutationResult {
  const result = deleteWorkspace(runtime.directory, workspaceId);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't delete the workspace.",
      snapshot: runtime.getSnapshot(),
    };
  }
  runtime.commitDirectory(result.directory);
  runtime.enqueue((workspaces) => workspaces.deleteWorkspace({ workspaceId }));
  return {
    ok: true,
    changed: true,
    snapshot: runtime.getSnapshot(),
    workspace: result.workspace ? { ...result.workspace } : undefined,
  };
}

export function updateGeneralAction(
  runtime: WorkspaceActionRuntime,
  draft: WorkspaceGeneralDraft,
  actorRole?: RoleId,
  workspaceId?: string,
): WorkspaceMutationResult {
  const targetId = workspaceId ?? runtime.directory.activeWorkspaceId;
  if (actorRole) {
    const access =
      runtime.accessByWorkspace[targetId] ??
      createWorkspaceAccessState(activeWorkspace(runtime.directory));
    if (!canEditWorkspace(access, actorRole)) {
      return {
        ok: false,
        error: "Your preview role can't edit workspace details.",
        snapshot: runtime.getSnapshot(),
      };
    }
  }
  const result = updateWorkspaceGeneral(runtime.directory, targetId, draft);
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't save workspace details.",
      field: result.field,
      snapshot: runtime.getSnapshot(),
    };
  }
  if (result.changed) {
    runtime.commitDirectory(result.directory);
    runtime.enqueue((workspaces) =>
      workspaces.updateGeneral({
        workspaceId: targetId,
        name: result.workspace!.name,
        icon: result.workspace!.initials,
        domain: result.workspace!.domain,
        inviteCode: result.workspace!.inviteCode,
      }),
    );
  }
  return {
    ok: true,
    changed: result.changed === true,
    snapshot: runtime.getSnapshot(),
    workspace: result.workspace ? { ...result.workspace } : undefined,
  };
}

export function createChannelAction(
  runtime: WorkspaceActionRuntime,
  input: CreateChannelInput,
  targetWorkspaceId?: string,
): WorkspaceMutationResult {
  const workspaceId = targetWorkspaceId ?? runtime.directory.activeWorkspaceId;
  const active = activeWorkspace(runtime.directory);
  const result = createChannel(runtime.directory, workspaceId, {
    ...input,
    createdBy: input.createdBy ?? active.ownerId,
    createdAt: input.createdAt ?? runtime.now(),
  });
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't create the channel.",
      field: result.field,
      snapshot: runtime.getSnapshot(),
    };
  }
  runtime.commitDirectory(result.directory);
  const channel = result.channel!;
  runtime.enqueue((workspaces) =>
    workspaces.createChannel({
      workspaceId,
      name: channel.name,
      kind: channel.kind === "dm" ? "text" : channel.kind,
      topic: channel.topic,
      category: channel.category,
    }),
  );
  return {
    ok: true,
    changed: true,
    snapshot: runtime.getSnapshot(),
    channel: { ...channel, memberIds: [...channel.memberIds] },
  };
}

export function openDirectMessageAction(
  runtime: WorkspaceActionRuntime,
  input: { userId: string; userName?: string },
  targetWorkspaceId?: string,
): WorkspaceMutationResult {
  const workspaceId = targetWorkspaceId ?? runtime.directory.activeWorkspaceId;
  const result = openDirectMessage(runtime.directory, workspaceId, {
    userId: input.userId,
    userName: input.userName,
    createdAt: runtime.now(),
  });
  if (!result.ok) {
    return {
      ok: false,
      error: result.error ?? "Couldn't open a direct message.",
      field: result.field,
      snapshot: runtime.getSnapshot(),
    };
  }
  if (result.changed) {
    runtime.commitDirectory(result.directory);
    runtime.enqueue((workspaces) =>
      workspaces.openDirectMessage({
        workspaceId,
        userId: input.userId,
        userName: input.userName,
      }),
    );
  }
  return {
    ok: true,
    changed: result.changed === true,
    snapshot: runtime.getSnapshot(),
    channel: result.channel
      ? { ...result.channel, memberIds: [...result.channel.memberIds] }
      : undefined,
  };
}
