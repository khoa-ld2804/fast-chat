/* WorkspaceController state machine, lifecycle, sync queue and factory. */
import type { ChatApi, WorkspaceDirectoryView } from "../../../core/api/types.ts";
import { normalizeWorkspaceState } from "../../../core/permissions/seed.ts";
import type {
  RoleId,
  WorkspaceGeneralDraft,
  WorkspaceState,
} from "../../../core/permissions/types.ts";
import {
  createDefaultWorkspaceDirectory,
  createWorkspaceAccessState,
  normalizeWorkspaceDirectory,
  type CreateChannelInput,
  type WorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import {
  defaultBrowserWorkspaceStorage,
  dispatchWorkspaceEvents,
  loadAccessFromStorage,
  loadDirectoryFromStorage,
  mirrorActiveAccess,
  reconcileAccessMap,
  saveAccessToStorage,
  saveDirectoryToStorage,
  type WorkspaceAccessMap,
  type WorkspaceKeyValueStorage,
} from "../storage.ts";
import {
  createChannelAction,
  createWorkspaceAction,
  deleteWorkspaceAction,
  openDirectMessageAction,
  renameWorkspaceAction,
  selectWorkspaceAction,
  updateGeneralAction,
  type WorkspaceActionRuntime,
} from "./actions.ts";
import { loadInitialWorkspaceDirectory } from "./legacy-migration.ts";
import { activeAccessFrom, buildSnapshot, errorMessage } from "./snapshot.ts";
import type {
  WorkspaceControllerOptions,
  WorkspaceMutationResult,
  WorkspaceSnapshot,
} from "./types.ts";

export class WorkspaceController {
  private storage: WorkspaceKeyValueStorage | null;
  private readonly api?: Pick<ChatApi, "workspaces">["workspaces"];
  private readyFn?: () => Promise<void>;
  private readonly nowFn: () => string;
  private directory: WorkspaceDirectory;
  private accessByWorkspace: WorkspaceAccessMap;
  private readonly listeners = new Set<(snapshot: WorkspaceSnapshot) => void>();
  private revision = 0;
  private ready: boolean;
  private syncingCount = 0;
  private syncError: string | null = null;
  private queue: Promise<void> = Promise.resolve();
  private hydrating: Promise<void> | null = null;
  private migratedLegacy = false;
  private migratedGeneral: WorkspaceGeneralDraft | null = null;

  constructor(options: WorkspaceControllerOptions = {}) {
    this.storage =
      options.storage === undefined ? defaultBrowserWorkspaceStorage() : options.storage;
    this.api = options.api;
    this.readyFn = options.ready;
    this.nowFn = options.now ?? (() => new Date().toISOString());
    this.ready = false;
    const initial = loadInitialWorkspaceDirectory(this.storage);
    this.directory = initial.directory;
    this.migratedLegacy = initial.migratedLegacy;
    this.migratedGeneral = initial.migratedGeneral;
    this.accessByWorkspace = loadAccessFromStorage(this.storage, this.directory);
    this.accessByWorkspace = reconcileAccessMap(this.accessByWorkspace, this.directory);
    this.persist();
  }

  /** Resolves after queued backend mutations and initial hydration finish. */
  async whenIdle(): Promise<void> {
    if (this.hydrating) await this.hydrating;
    await this.queue;
    if (this.hydrating) await this.hydrating;
  }

  getSnapshot(): WorkspaceSnapshot {
    return buildSnapshot(this.directory, this.accessByWorkspace, {
      ready: this.ready,
      syncing: this.syncingCount > 0,
      syncError: this.syncError,
    });
  }

  subscribe(listener: (snapshot: WorkspaceSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Reload mirrored/localStorage state (cross-tab storage event). */
  reloadFromStorage(): void {
    if (!this.storage) return;
    this.directory = loadDirectoryFromStorage(this.storage);
    this.accessByWorkspace = reconcileAccessMap(
      loadAccessFromStorage(this.storage, this.directory),
      this.directory,
    );
    this.persist();
    this.revision += 1;
    this.emit();
  }

  /** Pull the persisted mock backend directory (auth-session ready in browser). */
  async hydrate(): Promise<void> {
    if (!this.api) {
      if (!this.ready) {
        this.ready = true;
        this.emit();
      }
      return;
    }
    if (this.hydrating) return this.hydrating;
    const api = this.api;
    const revision = this.revision;
    this.hydrating = (async () => {
      try {
        if (this.readyFn) {
          const ready = this.readyFn;
          this.readyFn = undefined;
          await ready();
        }
        let view = await api.list();
        const legacyChatAccess = this.migratedLegacy
          ? this.accessByWorkspace.chat
          : undefined;
        if (this.migratedGeneral) {
          const general = this.migratedGeneral;
          this.migratedGeneral = null;
          const saved = await api.updateGeneral({
            workspaceId: "chat",
            name: general.name,
            icon: general.icon,
            domain: general.domain,
            inviteCode: general.inviteCode,
          });
          view = saved;
        }
        if (this.migratedLegacy && legacyChatAccess) {
          await api.updateAccess({ workspaceId: "chat", state: legacyChatAccess });
        }
        this.migratedLegacy = false;
        if (this.revision === revision) {
          this.adoptServerView(view);
          if (legacyChatAccess) {
            const chat = this.directory.workspaces.find((workspace) => workspace.id === "chat");
            if (chat) {
              this.accessByWorkspace = {
                ...this.accessByWorkspace,
                chat: createWorkspaceAccessState(chat, legacyChatAccess),
              };
              this.persist();
              this.emit();
            }
          }
        }
        this.syncError = null;
      } catch (error) {
        // Local mirror remains authoritative until the mock API is reachable.
        this.syncError = errorMessage(error);
      } finally {
        this.ready = true;
        this.hydrating = null;
        this.emit();
      }
    })();
    return this.hydrating;
  }

  /* ---------------------------- actions ---------------------------- */

  selectWorkspace(workspaceId: string): WorkspaceMutationResult {
    return selectWorkspaceAction(this.actionRuntime(), workspaceId);
  }

  createWorkspace(input: string | { name: string; initials?: string }): WorkspaceMutationResult {
    return createWorkspaceAction(this.actionRuntime(), input);
  }

  renameWorkspace(workspaceId: string, name: string): WorkspaceMutationResult {
    return renameWorkspaceAction(this.actionRuntime(), workspaceId, name);
  }

  deleteWorkspace(workspaceId: string): WorkspaceMutationResult {
    return deleteWorkspaceAction(this.actionRuntime(), workspaceId);
  }

  updateGeneral(
    draft: WorkspaceGeneralDraft,
    actorRole?: RoleId,
    workspaceId?: string,
  ): WorkspaceMutationResult {
    return updateGeneralAction(this.actionRuntime(), draft, actorRole, workspaceId);
  }

  createChannel(input: CreateChannelInput, targetWorkspaceId?: string): WorkspaceMutationResult {
    return createChannelAction(this.actionRuntime(), input, targetWorkspaceId);
  }

  openDirectMessage(
    input: { userId: string; userName?: string },
    targetWorkspaceId?: string,
  ): WorkspaceMutationResult {
    return openDirectMessageAction(this.actionRuntime(), input, targetWorkspaceId);
  }

  /** Persist member/role/invite/audit mutations for the active workspace. */
  saveAccess(state: WorkspaceState): WorkspaceState {
    const workspaceId = this.directory.activeWorkspaceId;
    const normalized = normalizeWorkspaceState(state);
    this.accessByWorkspace = {
      ...this.accessByWorkspace,
      [workspaceId]: normalized,
    };
    saveAccessToStorage(this.storage, this.accessByWorkspace);
    mirrorActiveAccess(this.storage, normalized);
    this.revision += 1;
    this.emit();
    this.enqueue(async (workspaces) => {
      await workspaces.updateAccess({ workspaceId, state: normalized });
      return undefined;
    });
    return normalized;
  }

  reset(): void {
    const fresh = createDefaultWorkspaceDirectory();
    this.directory = fresh;
    this.accessByWorkspace = reconcileAccessMap(
      loadAccessFromStorage(null, fresh),
      fresh,
    );
    this.syncError = null;
    this.persist();
    this.revision += 1;
    this.emit();
    this.enqueue((workspaces) => workspaces.reset());
  }

  /* ---------------------------- internal --------------------------- */

  private actionRuntime(): WorkspaceActionRuntime {
    return {
      directory: this.directory,
      accessByWorkspace: this.accessByWorkspace,
      now: this.nowFn,
      getSnapshot: () => this.getSnapshot(),
      commitDirectory: (directory) => this.commitDirectory(directory),
      enqueue: (run) => this.enqueue(run),
    };
  }

  private commitDirectory(directory: WorkspaceDirectory): void {
    this.directory = directory;
    this.accessByWorkspace = reconcileAccessMap(this.accessByWorkspace, directory);
    this.persist();
    this.revision += 1;
    this.emit();
  }

  private adoptServerView(view: WorkspaceDirectoryView): void {
    const directory = normalizeWorkspaceDirectory({
      activeWorkspaceId: view.activeWorkspaceId,
      workspaces: view.workspaces,
      channels: view.channels,
    });
    this.directory = directory;
    const serverAccess = view.access;
    if (serverAccess) {
      const next: WorkspaceAccessMap = {};
      for (const workspace of directory.workspaces) {
        const source = serverAccess[workspace.id] ?? this.accessByWorkspace[workspace.id];
        next[workspace.id] = createWorkspaceAccessState(workspace, source);
      }
      this.accessByWorkspace = next;
    } else {
      this.accessByWorkspace = reconcileAccessMap(this.accessByWorkspace, directory);
    }
    this.persist();
    this.revision += 1;
    this.emit();
  }

  private persist(): void {
    saveDirectoryToStorage(this.storage, this.directory);
    saveAccessToStorage(this.storage, this.accessByWorkspace);
    mirrorActiveAccess(this.storage, activeAccessFrom(this.directory, this.accessByWorkspace));
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
    if (typeof window !== "undefined") {
      dispatchWorkspaceEvents({
        directory: this.directory,
        access: snapshot.access,
      });
    }
  }

  private enqueue(
    run: (
      workspaces: Pick<ChatApi, "workspaces">["workspaces"],
    ) => Promise<WorkspaceDirectoryView | void>,
  ): void {
    const workspaces = this.api;
    if (!workspaces) return;
    const revision = this.revision;
    this.syncingCount += 1;
    this.emit();
    this.queue = this.queue.then(async () => {
      try {
        if (this.readyFn) {
          const ready = this.readyFn;
          this.readyFn = undefined;
          await ready();
        }
        const view = await run(workspaces);
        if (view && this.revision === revision) {
          this.syncError = null;
          this.adoptServerView(view);
        } else if (view === undefined) {
          this.syncError = null;
        }
      } catch (error) {
        this.syncError = errorMessage(error);
      } finally {
        this.syncingCount = Math.max(0, this.syncingCount - 1);
        this.emit();
      }
    });
  }
}

export function createWorkspaceController(
  options: WorkspaceControllerOptions = {},
): WorkspaceController {
  return new WorkspaceController(options);
}
