/* Qwik-facing workspace/company adapter (SSR-safe).
 *
 * The controller (and its DOM/localStorage/mock-API dependencies) is created
 * lazily in the browser only. Hooks expose a plain serializable snapshot
 * signal plus QRL actions; imperative helpers serve settings panels that
 * already hydrate their own permissions state via legacy events. */
import {
  $,
  isBrowser,
  useSignal,
  useVisibleTask$,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import { ensureMockApiSession, getMockApi } from "~/data/api/qwik";
import type { RoleId, WorkspaceGeneralDraft, WorkspaceState } from "~/core/permissions/types";
import type {
  CreateChannelInput,
  WorkspaceChannel,
  WorkspaceDirectory,
  WorkspaceRecord,
} from "~/core/workspace/index";
import {
  createInitialWorkspaceSnapshot,
  createWorkspaceController,
  type WorkspaceController,
  type WorkspaceMutationResult,
  type WorkspaceSnapshot,
} from "./controller";
import {
  LEGACY_WORKSPACE_ACCESS_STORAGE_KEY,
  WORKSPACE_ACCESS_STORAGE_KEY,
  WORKSPACE_DIRECTORY_STORAGE_KEY,
} from "./storage";

export type { WorkspaceSnapshot, WorkspaceMutationResult };
export { createWorkspaceController, createInitialWorkspaceSnapshot };
export type { WorkspaceController, WorkspaceControllerOptions } from "./controller";
export {
  WORKSPACE_ACCESS_STORAGE_KEY,
  WORKSPACE_DIRECTORY_STORAGE_KEY,
  WORKSPACE_DIRECTORY_EVENT,
  WORKSPACE_ACCESS_EVENT,
  LEGACY_WORKSPACE_ACCESS_STORAGE_KEY,
  LEGACY_WORKSPACE_EVENT,
} from "./storage";
export {
  createDefaultWorkspaceDirectory,
  parseWorkspaceDirectory,
  activeWorkspace,
  workspaceChannels,
  groupWorkspaceChannels,
  workspaceGeneral,
  createWorkspaceAccessState,
  normalizeWorkspaceDirectory,
} from "~/core/workspace/index";
export type {
  WorkspaceChannel,
  WorkspaceChannelGroup,
  WorkspaceDirectory,
  WorkspaceRecord,
} from "~/core/workspace/index";

let browserController: WorkspaceController | null = null;

/** Imperative controller for browser handlers/settings panels; null during SSR. */
export function getWorkspaceController(): WorkspaceController | null {
  if (!isBrowser) return null;
  if (!browserController) {
    const api = getMockApi();
    browserController = createWorkspaceController({
      api: api.workspaces,
      ready: () => ensureMockApiSession(api),
    });
    void browserController.hydrate();
  }
  return browserController;
}

/** Alias used by settings wrappers. */
export function workspaceActions(): WorkspaceController | null {
  return getWorkspaceController();
}

/** Test/cleanup helper: drop the singleton (mirrors resetBrowserMockApi). */
export function resetBrowserWorkspaceController(): void {
  browserController = null;
}

export interface WorkspaceAdapterActions {
  onSelectWorkspace$: QRL<(workspaceId: string) => void>;
  onCreateWorkspace$: QRL<(name: string, initials?: string) => WorkspaceMutationResult>;
  onRenameWorkspace$: QRL<(workspaceId: string, name: string) => WorkspaceMutationResult>;
  onDeleteWorkspace$: QRL<(workspaceId: string) => WorkspaceMutationResult>;
  onUpdateGeneral$: QRL<
    (draft: WorkspaceGeneralDraft, actorRole?: RoleId) => WorkspaceMutationResult
  >;
  onCreateChannel$: QRL<(input: CreateChannelInput) => WorkspaceMutationResult>;
  onOpenDirectMessage$: QRL<
    (userId: string, userName?: string) => WorkspaceMutationResult
  >;
  onSaveAccess$: QRL<(state: WorkspaceState) => WorkspaceState>;
  onResetWorkspaces$: QRL<() => void>;
  onSyncNow$: QRL<() => Promise<void>>;
}

export interface WorkspaceAdapter {
  snapshot: Signal<WorkspaceSnapshot>;
  actions: WorkspaceAdapterActions;
}

function unavailableResult(): WorkspaceMutationResult {
  return {
    ok: false,
    error: "Workspace storage is only available in the browser.",
    snapshot: createInitialWorkspaceSnapshot(),
  };
}

function selectWorkspaceAction(workspaceId: string): void {
  getWorkspaceController()?.selectWorkspace(workspaceId);
}

function createWorkspaceAction(name: string, initials?: string): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.createWorkspace({ name, initials }) : unavailableResult();
}

function renameWorkspaceAction(workspaceId: string, name: string): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.renameWorkspace(workspaceId, name) : unavailableResult();
}

function deleteWorkspaceAction(workspaceId: string): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.deleteWorkspace(workspaceId) : unavailableResult();
}

function updateGeneralAction(
  draft: WorkspaceGeneralDraft,
  actorRole?: RoleId,
): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.updateGeneral(draft, actorRole) : unavailableResult();
}

function createChannelAction(input: CreateChannelInput): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.createChannel(input) : unavailableResult();
}

function openDirectMessageAction(userId: string, userName?: string): WorkspaceMutationResult {
  const controller = getWorkspaceController();
  return controller ? controller.openDirectMessage({ userId, userName }) : unavailableResult();
}

function saveAccessAction(state: WorkspaceState): WorkspaceState {
  const controller = getWorkspaceController();
  return controller ? controller.saveAccess(state) : state;
}

function resetWorkspacesAction(): void {
  getWorkspaceController()?.reset();
}

async function syncNowAction(): Promise<void> {
  await getWorkspaceController()?.hydrate();
}

/**
 * Subscribe to the persisted workspace directory + expose QRL actions.
 * SSR renders the deterministic default snapshot; the visible task hydrates
 * from localStorage and then reconciles with the mock backend.
 */
export function useWorkspaceAdapter(): WorkspaceAdapter {
  const snapshot = useSignal<WorkspaceSnapshot>(createInitialWorkspaceSnapshot());

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const controller = getWorkspaceController();
    if (!controller) return;
    snapshot.value = controller.getSnapshot();
    const unsubscribe = controller.subscribe((next) => {
      snapshot.value = next;
    });
    const onStorage = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === WORKSPACE_DIRECTORY_STORAGE_KEY ||
        event.key === WORKSPACE_ACCESS_STORAGE_KEY ||
        event.key === LEGACY_WORKSPACE_ACCESS_STORAGE_KEY
      ) {
        controller.reloadFromStorage();
      }
    };
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      unsubscribe();
      window.removeEventListener("storage", onStorage);
    });
  });

  const actions: WorkspaceAdapterActions = {
    onSelectWorkspace$: $((workspaceId: string) => selectWorkspaceAction(workspaceId)),
    onCreateWorkspace$: $((name: string, initials?: string) =>
      createWorkspaceAction(name, initials),
    ),
    onRenameWorkspace$: $((workspaceId: string, name: string) =>
      renameWorkspaceAction(workspaceId, name),
    ),
    onDeleteWorkspace$: $((workspaceId: string) => deleteWorkspaceAction(workspaceId)),
    onUpdateGeneral$: $((draft: WorkspaceGeneralDraft, actorRole?: RoleId) =>
      updateGeneralAction(draft, actorRole),
    ),
    onCreateChannel$: $((input: CreateChannelInput) => createChannelAction(input)),
    onOpenDirectMessage$: $((userId: string, userName?: string) =>
      openDirectMessageAction(userId, userName),
    ),
    onSaveAccess$: $((state: WorkspaceState) => saveAccessAction(state)),
    onResetWorkspaces$: $(() => resetWorkspacesAction()),
    onSyncNow$: $(() => syncNowAction()),
  };

  return { snapshot, actions };
}

/** Named alias for consumers that prefer a directory-oriented hook name. */
export function useWorkspaceDirectory(): WorkspaceAdapter {
  return useWorkspaceAdapter();
}

/** Plain mapping helpers for final integration with chat store types. */
export function workspaceSwitcherEntries(directory: WorkspaceDirectory): WorkspaceRecord[] {
  return directory.workspaces.map((workspace) => ({ ...workspace }));
}

export function channelMeta(channel: WorkspaceChannel): {
  id: string;
  name: string;
  topic: string;
  kind: WorkspaceChannel["kind"];
} {
  return {
    id: channel.id,
    name: channel.name,
    topic: channel.topic,
    kind: channel.kind,
  };
}
