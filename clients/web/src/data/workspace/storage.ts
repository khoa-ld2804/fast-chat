/* SSR-safe localStorage persistence for the workspace directory + per-workspace
 * member/permission access state. No Qwik imports; injectable storage for tests. */
import {
  createDefaultWorkspaceDirectory,
  createWorkspaceAccessState,
  isRecord,
  parseWorkspaceDirectory,
  type WorkspaceDirectory,
  type WorkspaceRecord,
} from "../../core/workspace/index.ts";
import { parseWorkspaceState } from "../../core/permissions/seed.ts";
import type { WorkspaceState } from "../../core/permissions/types.ts";

export const WORKSPACE_DIRECTORY_STORAGE_KEY = "chat.workspaces.v1";
export const WORKSPACE_ACCESS_STORAGE_KEY = "chat.workspaces.access.v1";
/** Existing single-workspace permissions key (mirrors the active workspace access). */
export const LEGACY_WORKSPACE_ACCESS_STORAGE_KEY = "chat.workspace.v1";

export const WORKSPACE_DIRECTORY_EVENT = "chat:workspaces-change";
export const WORKSPACE_ACCESS_EVENT = "chat:workspaces-access-change";
/** Existing permissions panels listen for this event name. */
export const LEGACY_WORKSPACE_EVENT = "chat:workspace-change";

export interface WorkspaceKeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type WorkspaceAccessMap = Record<string, WorkspaceState>;

export function defaultBrowserWorkspaceStorage(): WorkspaceKeyValueStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readItem(storage: WorkspaceKeyValueStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(storage: WorkspaceKeyValueStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    /* Storage can be unavailable/full; live in-memory state still updates. */
  }
}

export function loadDirectoryFromStorage(
  storage: WorkspaceKeyValueStorage | null,
): WorkspaceDirectory {
  if (!storage) return createDefaultWorkspaceDirectory();
  const raw = readItem(storage, WORKSPACE_DIRECTORY_STORAGE_KEY);
  return parseWorkspaceDirectory(raw);
}

export function saveDirectoryToStorage(
  storage: WorkspaceKeyValueStorage | null,
  directory: WorkspaceDirectory,
): void {
  if (!storage) return;
  writeItem(storage, WORKSPACE_DIRECTORY_STORAGE_KEY, JSON.stringify(directory));
}

export function loadAccessFromStorage(
  storage: WorkspaceKeyValueStorage | null,
  directory: WorkspaceDirectory,
): WorkspaceAccessMap {
  const map: WorkspaceAccessMap = {};
  let rawMap: Record<string, unknown> = {};
  let legacySource: WorkspaceState | undefined;

  if (storage) {
    const rawAccess = readItem(storage, WORKSPACE_ACCESS_STORAGE_KEY);
    if (rawAccess) {
      try {
        const parsed = JSON.parse(rawAccess) as unknown;
        if (isRecord(parsed)) rawMap = parsed;
      } catch {
        /* Corrupt map falls back to defaults/legacy below. */
      }
    }
    const rawLegacy = readItem(storage, LEGACY_WORKSPACE_ACCESS_STORAGE_KEY);
    if (rawLegacy) {
      try {
        legacySource = parseWorkspaceState(rawLegacy);
      } catch {
        legacySource = undefined;
      }
    }
  }

  for (const workspace of directory.workspaces) {
    const candidate = rawMap[workspace.id];
    const mapSource = isRecord(candidate) ? (candidate as unknown as WorkspaceState) : undefined;
    const legacyFallback =
      workspace.id === "chat" && !mapSource && legacySource ? legacySource : undefined;
    map[workspace.id] = createWorkspaceAccessState(workspace, mapSource ?? legacyFallback);
  }
  return map;
}

export function saveAccessToStorage(
  storage: WorkspaceKeyValueStorage | null,
  map: WorkspaceAccessMap,
): void {
  if (!storage) return;
  writeItem(storage, WORKSPACE_ACCESS_STORAGE_KEY, JSON.stringify(map));
}

/** Mirror the active workspace access into the legacy single-workspace key. */
export function mirrorActiveAccess(
  storage: WorkspaceKeyValueStorage | null,
  state: WorkspaceState,
): void {
  if (!storage) return;
  writeItem(storage, LEGACY_WORKSPACE_ACCESS_STORAGE_KEY, JSON.stringify(state));
}

/** Browser custom events consumed by workspace hooks + legacy permissions panels. */
export function dispatchWorkspaceEvents(detail: {
  directory: WorkspaceDirectory;
  access: WorkspaceState;
}): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent<WorkspaceDirectory>(WORKSPACE_DIRECTORY_EVENT, {
        detail: detail.directory,
      }),
    );
    window.dispatchEvent(
      new CustomEvent<WorkspaceState>(WORKSPACE_ACCESS_EVENT, {
        detail: detail.access,
      }),
    );
    // Legacy panels update through chat:workspace-change; keep its detail shape.
    window.dispatchEvent(
      new CustomEvent<WorkspaceState>(LEGACY_WORKSPACE_EVENT, {
        detail: detail.access,
      }),
    );
  } catch {
    /* CustomEvent unavailable in some test/SSR environments. */
  }
}

/** Ensure every workspace has an access state (used after backend adoption). */
export function reconcileAccessMap(
  map: WorkspaceAccessMap,
  directory: WorkspaceDirectory,
): WorkspaceAccessMap {
  const next: WorkspaceAccessMap = {};
  for (const workspace of directory.workspaces) {
    next[workspace.id] = createWorkspaceAccessState(workspace, map[workspace.id]);
  }
  return next;
}

export function workspaceHasStoredDirectory(storage: WorkspaceKeyValueStorage | null): boolean {
  return !!storage && readItem(storage, WORKSPACE_DIRECTORY_STORAGE_KEY) !== null;
}

export function workspaceRecordFor(
  directory: WorkspaceDirectory,
  workspaceId: string,
): WorkspaceRecord | undefined {
  return directory.workspaces.find((workspace) => workspace.id === workspaceId);
}
