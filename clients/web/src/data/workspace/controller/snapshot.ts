/* Snapshot construction plus shared access/error helpers for the controller. */
import {
  activeWorkspace,
  createDefaultWorkspaceDirectory,
  createWorkspaceAccessState,
  groupWorkspaceChannels,
  workspaceChannels,
  workspaceGeneral,
  type WorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import type { WorkspaceState } from "../../../core/permissions/types.ts";
import { loadAccessFromStorage, type WorkspaceAccessMap } from "../storage.ts";
import type { WorkspaceSnapshot } from "./types.ts";

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Could not sync workspace changes with the mock backend.";
}

export function activeAccessFrom(
  directory: WorkspaceDirectory,
  map: WorkspaceAccessMap,
): WorkspaceState {
  const active = activeWorkspace(directory);
  return map[active.id] ?? createWorkspaceAccessState(active);
}

/** Serialize a complete workspace access map for storage/events. */
export function buildSnapshot(
  directory: WorkspaceDirectory,
  map: WorkspaceAccessMap,
  meta: { ready: boolean; syncing: boolean; syncError: string | null },
): WorkspaceSnapshot {
  const active = activeWorkspace(directory);
  const channels = workspaceChannels(directory, active.id);
  return {
    ready: meta.ready,
    directory,
    workspaces: directory.workspaces,
    activeWorkspaceId: active.id,
    activeWorkspace: active,
    general: workspaceGeneral(active),
    channels,
    channelGroups: groupWorkspaceChannels(channels),
    access: map[active.id] ?? createWorkspaceAccessState(active),
    syncing: meta.syncing,
    syncError: meta.syncError,
  };
}

/** SSR/default snapshot used before the browser controller hydrates. */
export function createInitialWorkspaceSnapshot(): WorkspaceSnapshot {
  const directory = createDefaultWorkspaceDirectory();
  const map = loadAccessFromStorage(null, directory);
  return buildSnapshot(directory, map, {
    ready: false,
    syncing: false,
    syncError: null,
  });
}
