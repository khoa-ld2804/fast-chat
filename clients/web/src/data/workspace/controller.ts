/* Browser-safe workspace/company controller: optimistic pure-domain updates,
 * localStorage mirroring and serialized mock-backend persistence.
 *
 * State is a plain serializable snapshot; Qwik hooks live in `./qwik.ts`.
 * Backend sync is optimistic and asynchronous: every action applies locally,
 * persists the mirror and emits immediately, then reconciles with the mock
 * backend response unless a newer local action superseded it. */
import type { ChatApi, WorkspaceDirectoryView } from "../../core/api/types.ts";
import { canEditWorkspace } from "../../core/permissions/checks.ts";
import { normalizeWorkspaceState, parseWorkspaceState } from "../../core/permissions/seed.ts";
import type {
  RoleId,
  WorkspaceGeneralDraft,
  WorkspaceGeneralSettings,
  WorkspaceState,
} from "../../core/permissions/types.ts";
import {
  activeWorkspace,
  createChannel,
  createDefaultWorkspaceDirectory,
  createWorkspace,
  createWorkspaceAccessState,
  deleteWorkspace,
  groupWorkspaceChannels,
  normalizeWorkspaceDirectory,
  openDirectMessage,
  renameWorkspace,
  selectWorkspace,
  updateWorkspaceGeneral,
  workspaceChannels,
  workspaceGeneral,
  type CreateChannelInput,
  type WorkspaceChannel,
  type WorkspaceChannelGroup,
  type WorkspaceDirectory,
  type WorkspaceRecord,
} from "../../core/workspace/index.ts";
import {
  defaultBrowserWorkspaceStorage,
  dispatchWorkspaceEvents,
  loadAccessFromStorage,
  loadDirectoryFromStorage,
  mirrorActiveAccess,
  reconcileAccessMap,
  saveAccessToStorage,
  saveDirectoryToStorage,
  workspaceHasStoredDirectory,
  type WorkspaceAccessMap,
  type WorkspaceKeyValueStorage,
} from "./storage.ts";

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

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Could not sync workspace changes with the mock backend.";
}

function activeAccessFrom(
  directory: WorkspaceDirectory,
  map: WorkspaceAccessMap,
): WorkspaceState {
  const active = activeWorkspace(directory);
  return map[active.id] ?? createWorkspaceAccessState(active);
}

/** Serialize a complete workspace access map for storage/events. */
function buildSnapshot(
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
    this.directory = this.loadInitialDirectory();
    this.accessByWorkspace = loadAccessFromStorage(this.storage, this.directory);
    this.accessByWorkspace = reconcileAccessMap(this.accessByWorkspace, this.directory);
    this.persist();
  }

  /** Preserve a pre-workspace legacy rename during first migration. */
  private loadInitialDirectory(): WorkspaceDirectory {
    const stored = loadDirectoryFromStorage(this.storage);
    if (!this.storage || workspaceHasStoredDirectory(this.storage)) return stored;
    try {
      const rawLegacy = this.storage.getItem("chat.workspace.v1");
      if (!rawLegacy) return stored;
      const legacy = parseWorkspaceState(rawLegacy);
      const chat = stored.workspaces.find((workspace) => workspace.id === "chat");
      if (!chat) return stored;
      this.migratedLegacy = true;
      const migrated = updateWorkspaceGeneral(stored, "chat", {
        name: legacy.general.name,
        icon: legacy.general.icon,
        domain: legacy.general.domain,
        inviteCode: legacy.general.inviteCode,
      });
      if (migrated.ok && migrated.changed && migrated.workspace) {
        this.migratedGeneral = workspaceGeneral(migrated.workspace);
        return migrated.directory;
      }
      return migrated.ok ? migrated.directory : stored;
    } catch {
      return stored;
    }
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
    const result = selectWorkspace(this.directory, workspaceId);
    if (!result.ok) {
      return { ok: false, error: result.error ?? "That workspace no longer exists.", snapshot: this.getSnapshot() };
    }
    if (!result.changed) {
      return { ok: true, changed: false, snapshot: this.getSnapshot(), workspace: result.workspace };
    }
    this.commitDirectory(result.directory);
    this.enqueue((workspaces) => workspaces.select({ workspaceId }));
    return {
      ok: true,
      changed: true,
      snapshot: this.getSnapshot(),
      workspace: result.workspace ? { ...result.workspace } : undefined,
    };
  }

  createWorkspace(input: string | { name: string; initials?: string }): WorkspaceMutationResult {
    const name = typeof input === "string" ? input : input.name;
    const initials = typeof input === "string" ? undefined : input.initials;
    const active = activeWorkspace(this.directory);
    const result = createWorkspace(this.directory, {
      name,
      initials,
      ownerId: active.ownerId,
      createdAt: this.nowFn(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't create the workspace.",
        field: result.field,
        snapshot: this.getSnapshot(),
      };
    }
    this.commitDirectory(result.directory);
    this.enqueue((workspaces) => workspaces.create({ name: result.workspace!.name, initials }));
    return {
      ok: true,
      changed: true,
      snapshot: this.getSnapshot(),
      workspace: result.workspace ? { ...result.workspace } : undefined,
    };
  }

  renameWorkspace(workspaceId: string, name: string): WorkspaceMutationResult {
    const result = renameWorkspace(this.directory, workspaceId, name);
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't rename the workspace.",
        field: result.field,
        snapshot: this.getSnapshot(),
      };
    }
    if (result.changed) {
      this.commitDirectory(result.directory);
      this.enqueue((workspaces) => workspaces.rename({ workspaceId, name: result.workspace!.name }));
    }
    return {
      ok: true,
      changed: result.changed === true,
      snapshot: this.getSnapshot(),
      workspace: result.workspace ? { ...result.workspace } : undefined,
    };
  }

  deleteWorkspace(workspaceId: string): WorkspaceMutationResult {
    const result = deleteWorkspace(this.directory, workspaceId);
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't delete the workspace.",
        snapshot: this.getSnapshot(),
      };
    }
    this.commitDirectory(result.directory);
    this.enqueue((workspaces) => workspaces.deleteWorkspace({ workspaceId }));
    return {
      ok: true,
      changed: true,
      snapshot: this.getSnapshot(),
      workspace: result.workspace ? { ...result.workspace } : undefined,
    };
  }

  updateGeneral(
    draft: WorkspaceGeneralDraft,
    actorRole?: RoleId,
    workspaceId?: string,
  ): WorkspaceMutationResult {
    const targetId = workspaceId ?? this.directory.activeWorkspaceId;
    if (actorRole) {
      const access =
        this.accessByWorkspace[targetId] ??
        createWorkspaceAccessState(activeWorkspace(this.directory));
      if (!canEditWorkspace(access, actorRole)) {
        return {
          ok: false,
          error: "Your preview role can't edit workspace details.",
          snapshot: this.getSnapshot(),
        };
      }
    }
    const result = updateWorkspaceGeneral(this.directory, targetId, draft);
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't save workspace details.",
        field: result.field,
        snapshot: this.getSnapshot(),
      };
    }
    if (result.changed) {
      this.commitDirectory(result.directory);
      this.enqueue((workspaces) =>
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
      snapshot: this.getSnapshot(),
      workspace: result.workspace ? { ...result.workspace } : undefined,
    };
  }

  createChannel(input: CreateChannelInput, targetWorkspaceId?: string): WorkspaceMutationResult {
    const workspaceId = targetWorkspaceId ?? this.directory.activeWorkspaceId;
    const active = activeWorkspace(this.directory);
    const result = createChannel(this.directory, workspaceId, {
      ...input,
      createdBy: input.createdBy ?? active.ownerId,
      createdAt: input.createdAt ?? this.nowFn(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't create the channel.",
        field: result.field,
        snapshot: this.getSnapshot(),
      };
    }
    this.commitDirectory(result.directory);
    const channel = result.channel!;
    this.enqueue((workspaces) =>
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
      snapshot: this.getSnapshot(),
      channel: { ...channel, memberIds: [...channel.memberIds] },
    };
  }

  openDirectMessage(
    input: { userId: string; userName?: string },
    targetWorkspaceId?: string,
  ): WorkspaceMutationResult {
    const workspaceId = targetWorkspaceId ?? this.directory.activeWorkspaceId;
    const result = openDirectMessage(this.directory, workspaceId, {
      userId: input.userId,
      userName: input.userName,
      createdAt: this.nowFn(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error: result.error ?? "Couldn't open a direct message.",
        field: result.field,
        snapshot: this.getSnapshot(),
      };
    }
    if (result.changed) {
      this.commitDirectory(result.directory);
      this.enqueue((workspaces) =>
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
      snapshot: this.getSnapshot(),
      channel: result.channel
        ? { ...result.channel, memberIds: [...result.channel.memberIds] }
        : undefined,
    };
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
