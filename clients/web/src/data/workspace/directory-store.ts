/* Single-flight workspace directory store. Caches workspace metadata and one
 * active workspace's channels; room lists page lazily (200/page) and only for
 * the selected workspace. Shared by chat hydration, the remote WorkspaceApi
 * adapter and WorkspaceController via `getWorkspaceDirectory`. */
import type {
  ChatApi,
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
  WorkspaceApi,
  WorkspaceChannel,
  WorkspaceDirectoryView,
  WorkspaceMutationResponse,
} from "../../core/api/types";
import type { WorkspaceState } from "../../core/permissions/types.ts";
import { workspaceChannelFromRoom } from "./channel-mapping";
import {
  createWorkspaceRoomCache,
  WORKSPACE_ROOM_PAGE_SIZE,
  type WorkspaceRoomPage,
} from "./room-cache";

export { WORKSPACE_ROOM_PAGE_SIZE };

export interface WorkspaceDirectorySnapshot {
  workspaces: Workspace[];
  activeWorkspaceId: string;
  /** Present when the source already returned channels (mock backend). */
  channels?: WorkspaceChannel[];
  /** Per-workspace mock access state, when supplied by the backend. */
  access?: Record<string, WorkspaceState>;
}

export interface WorkspaceDirectoryOutcome {
  /** Full directory view returned by a mutation (mock backend). */
  view?: WorkspaceDirectoryView;
  workspace?: Workspace;
  channel?: WorkspaceChannel;
  created?: boolean;
  activeWorkspaceId?: string;
  /** Authoritative channel list for the active workspace. */
  activeChannels?: WorkspaceChannel[];
}

export interface WorkspaceDirectorySource {
  fetchWorkspaces(): Promise<WorkspaceDirectorySnapshot>;
  fetchRoomPage(workspaceId: string, cursor: string): Promise<WorkspaceRoomPage>;
  select(req: SelectWorkspaceRequest): Promise<WorkspaceDirectoryOutcome>;
  create(req: CreateWorkspaceRequest): Promise<WorkspaceDirectoryOutcome>;
  updateGeneral(req: UpdateWorkspaceGeneralRequest): Promise<WorkspaceDirectoryOutcome>;
  rename(req: RenameWorkspaceRequest): Promise<WorkspaceDirectoryOutcome>;
  deleteWorkspace(req: DeleteWorkspaceRequest): Promise<WorkspaceDirectoryOutcome>;
  createChannel(req: CreateWorkspaceChannelRequest): Promise<WorkspaceDirectoryOutcome>;
  openDirectMessage(req: OpenWorkspaceDmRequest): Promise<WorkspaceDirectoryOutcome>;
  getAccess(req: GetWorkspaceAccessRequest): Promise<WorkspaceAccessResponse>;
  updateAccess(req: UpdateWorkspaceAccessRequest): Promise<WorkspaceAccessResponse>;
  reset?(): Promise<void>;
}

export interface WorkspaceDirectoryStore extends WorkspaceApi {
  listRooms(workspaceId: string): Promise<Room[]>;
  invalidateRooms(workspaceId?: string): void;
  upsertRoom(workspaceId: string, room: Room): void;
}

const storeInstances = new WeakSet<object>();

interface ChannelEntry {
  channels?: WorkspaceChannel[];
  inFlight?: Promise<WorkspaceChannel[]>;
  generation: number;
}

const cloneWorkspace = (workspace: Workspace): Workspace => ({ ...workspace });
const cloneChannel = (channel: WorkspaceChannel): WorkspaceChannel => ({
  ...channel,
  memberIds: [...channel.memberIds],
});

export function createWorkspaceDirectoryStore(
  source: WorkspaceDirectorySource,
): WorkspaceDirectoryStore {
  let workspaces: Workspace[] | null = null;
  let activeWorkspaceId = "";
  let metadataInFlight: Promise<WorkspaceDirectorySnapshot> | null = null;
  let metadataGeneration = 0;
  let viewInFlight: Promise<WorkspaceDirectoryView> | null = null;
  let viewCache: WorkspaceDirectoryView | null = null;
  let accessByWorkspace: Record<string, WorkspaceState> | undefined;
  let stateVersion = 0;
  const pendingChannels = new Map<string, WorkspaceChannel[]>();
  const channelEntries = new Map<string, ChannelEntry>();
  const rooms = createWorkspaceRoomCache((workspaceId, cursor) =>
    source.fetchRoomPage(workspaceId, cursor),
  );

  const channelsEntry = (workspaceId: string): ChannelEntry => {
    const key = workspaceId.trim();
    let entry = channelEntries.get(key);
    if (!entry) {
      entry = { generation: 0 };
      channelEntries.set(key, entry);
    }
    return entry;
  };

  const setChannels = (workspaceId: string, channels: WorkspaceChannel[]): void => {
    const key = workspaceId.trim();
    const entry = channelsEntry(key);
    entry.generation += 1;
    entry.channels = channels.map(cloneChannel);
    entry.inFlight = undefined;
    pendingChannels.delete(key);
  };

  const applyView = (view: WorkspaceDirectoryView | WorkspaceDirectorySnapshot): void => {
    workspaces = view.workspaces.map(cloneWorkspace);
    const known = workspaces.some((workspace) => workspace.id === view.activeWorkspaceId);
    activeWorkspaceId = known ? view.activeWorkspaceId : (workspaces[0]?.id ?? "");
    if (view.access) accessByWorkspace = { ...view.access };
    viewCache = null;
    stateVersion += 1;
    if (view.channels !== undefined) {
      channelEntries.clear();
      pendingChannels.clear();
      for (const channel of view.channels) {
        const bucket = pendingChannels.get(channel.workspaceId) ?? [];
        bucket.push(cloneChannel(channel));
        pendingChannels.set(channel.workspaceId, bucket);
      }
    }
  };

  const loadMetadata = (): Promise<WorkspaceDirectorySnapshot> => {
    if (workspaces) {
      return Promise.resolve({ workspaces, activeWorkspaceId });
    }
    if (metadataInFlight) return metadataInFlight;
    const generation = metadataGeneration;
    const task = source.fetchWorkspaces().then(
      (snapshot) => {
        if (metadataGeneration === generation) {
          applyView(snapshot);
          metadataInFlight = null;
        }
        return {
          workspaces: workspaces ?? snapshot.workspaces,
          activeWorkspaceId: activeWorkspaceId || snapshot.activeWorkspaceId,
        };
      },
      (error: unknown) => {
        if (metadataGeneration === generation) metadataInFlight = null;
        throw error;
      },
    );
    metadataInFlight = task;
    return task;
  };

  const channelsFor = (workspaceId: string): Promise<WorkspaceChannel[]> => {
    const key = workspaceId.trim();
    const entry = channelsEntry(key);
    if (entry.channels) return Promise.resolve(entry.channels);
    const pending = pendingChannels.get(key);
    if (pending) {
      pendingChannels.delete(key);
      entry.channels = pending.map(cloneChannel);
      return Promise.resolve(entry.channels);
    }
    if (entry.inFlight) return entry.inFlight;
    const generation = entry.generation;
    const task = rooms.list(key).then(
      (list) => {
        const channels = list.map((room) => workspaceChannelFromRoom(room, key));
        if (entry.generation === generation) {
          entry.channels = channels;
          entry.inFlight = undefined;
        }
        return channels;
      },
      (error: unknown) => {
        if (entry.generation === generation) entry.inFlight = undefined;
        throw error;
      },
    );
    entry.inFlight = task;
    return task;
  };

  const buildView = (
    workspaceId: string,
    channels: readonly WorkspaceChannel[],
  ): WorkspaceDirectoryView => ({
    workspaces: (workspaces ?? []).map(cloneWorkspace),
    activeWorkspaceId: workspaceId,
    channels: channels
      .filter((channel) => channel.workspaceId === workspaceId)
      .map(cloneChannel),
    ...(accessByWorkspace ? { access: { ...accessByWorkspace } } : {}),
  });

  const rememberChannel = (channel: WorkspaceChannel): void => {
    const key = channel.workspaceId.trim();
    const entry = channelEntries.get(key);
    if (entry?.channels) {
      const index = entry.channels.findIndex((item) => item.id === channel.id);
      if (index >= 0) entry.channels[index] = cloneChannel(channel);
      else entry.channels.push(cloneChannel(channel));
    }
    const pending = pendingChannels.get(key);
    if (pending) {
      const index = pending.findIndex((item) => item.id === channel.id);
      if (index >= 0) pending[index] = cloneChannel(channel);
      else pending.push(cloneChannel(channel));
    }
  };

  const applyOutcome = (
    outcome: WorkspaceDirectoryOutcome,
    removedWorkspaceId?: string,
  ): void => {
    if (outcome.view) {
      applyView(outcome.view);
    } else {
      if (outcome.workspace) {
        const next = workspaces ?? [];
        const index = next.findIndex((item) => item.id === outcome.workspace!.id);
        if (index >= 0) next[index] = cloneWorkspace(outcome.workspace);
        else next.push(cloneWorkspace(outcome.workspace));
        workspaces = next;
      }
      if (outcome.activeWorkspaceId) activeWorkspaceId = outcome.activeWorkspaceId;
      if (outcome.channel) rememberChannel(outcome.channel);
      if (outcome.activeChannels && activeWorkspaceId) {
        setChannels(activeWorkspaceId, outcome.activeChannels);
      }
      if (removedWorkspaceId !== undefined) {
        if (workspaces) {
          workspaces = workspaces.filter((item) => item.id !== removedWorkspaceId);
        }
        channelEntries.delete(removedWorkspaceId);
        pendingChannels.delete(removedWorkspaceId);
        rooms.invalidate(removedWorkspaceId);
        if (activeWorkspaceId === removedWorkspaceId) {
          activeWorkspaceId = workspaces?.[0]?.id ?? "";
        }
      }
      viewCache = null;
      stateVersion += 1;
    }
  };

  const invalidateWorkspaceRooms = (workspaceId?: string): void => {
    rooms.invalidate(workspaceId);
    const keys =
      workspaceId === undefined
        ? [...channelEntries.keys()]
        : [workspaceId.trim()];
    for (const key of keys) {
      const entry = channelEntries.get(key);
      if (entry) {
        entry.generation += 1;
        entry.channels = undefined;
        entry.inFlight = undefined;
      }
    }
    if (workspaceId === undefined) pendingChannels.clear();
    else pendingChannels.delete(workspaceId.trim());
    viewCache = null;
    stateVersion += 1;
  };

  const finishMutation = async (
    outcome: WorkspaceDirectoryOutcome,
  ): Promise<WorkspaceMutationResponse> => {
    if (!workspaces) await loadMetadata();
    const channels = await channelsFor(activeWorkspaceId);
    return {
      ...buildView(activeWorkspaceId, channels),
      ...(outcome.workspace ? { workspace: cloneWorkspace(outcome.workspace) } : {}),
      ...(outcome.channel ? { channel: cloneChannel(outcome.channel) } : {}),
      ...(outcome.created !== undefined ? { created: outcome.created } : {}),
    };
  };

  const store: WorkspaceDirectoryStore = {
    list(): Promise<WorkspaceDirectoryView> {
      if (viewCache) {
        return Promise.resolve({
          ...viewCache,
          workspaces: viewCache.workspaces.map(cloneWorkspace),
          channels: viewCache.channels.map(cloneChannel),
        });
      }
      if (viewInFlight) return viewInFlight;
      const version = stateVersion;
      const task = (async () => {
        const meta = await loadMetadata();
        const channels = await channelsFor(meta.activeWorkspaceId);
        const view = buildView(meta.activeWorkspaceId, channels);
        if (stateVersion === version && workspaces) viewCache = view;
        return {
          ...view,
          workspaces: view.workspaces.map(cloneWorkspace),
          channels: view.channels.map(cloneChannel),
        };
      })();
      viewInFlight = task;
      void task.then(
        () => {
          if (viewInFlight === task) viewInFlight = null;
        },
        () => {
          if (viewInFlight === task) viewInFlight = null;
        },
      );
      return task;
    },

    async select(req: SelectWorkspaceRequest) {
      const outcome = await source.select(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    async create(req: CreateWorkspaceRequest) {
      const outcome = await source.create(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    async updateGeneral(req: UpdateWorkspaceGeneralRequest) {
      const outcome = await source.updateGeneral(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    async rename(req: RenameWorkspaceRequest) {
      const outcome = await source.rename(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    async deleteWorkspace(req: DeleteWorkspaceRequest) {
      const outcome = await source.deleteWorkspace(req);
      applyOutcome(outcome, req.workspaceId);
      return finishMutation(outcome);
    },

    async createChannel(req: CreateWorkspaceChannelRequest) {
      // The mutation response carries the new channel; only the room list is
      // stale for later hydration.
      rooms.invalidate(req.workspaceId);
      viewCache = null;
      stateVersion += 1;
      const outcome = await source.createChannel(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    async openDirectMessage(req: OpenWorkspaceDmRequest) {
      rooms.invalidate(req.workspaceId);
      viewCache = null;
      stateVersion += 1;
      const outcome = await source.openDirectMessage(req);
      applyOutcome(outcome);
      return finishMutation(outcome);
    },

    getAccess(req: GetWorkspaceAccessRequest) {
      return source.getAccess(req);
    },

    async updateAccess(req: UpdateWorkspaceAccessRequest) {
      const res = await source.updateAccess(req);
      if (accessByWorkspace) {
        accessByWorkspace = { ...accessByWorkspace, [req.workspaceId]: res.state };
        viewCache = null;
      }
      return res;
    },

    async reset() {
      await source.reset?.();
      metadataGeneration += 1;
      metadataInFlight = null;
      workspaces = null;
      activeWorkspaceId = "";
      accessByWorkspace = undefined;
      pendingChannels.clear();
      channelEntries.clear();
      rooms.invalidate();
      viewCache = null;
      viewInFlight = null;
      stateVersion += 1;
      return store.list();
    },

    async listRooms(workspaceId: string): Promise<Room[]> {
      const list = await rooms.list(workspaceId);
      return list.map((room) => ({ ...room }));
    },

    invalidateRooms(workspaceId?: string): void {
      invalidateWorkspaceRooms(workspaceId);
    },

    upsertRoom(workspaceId: string, room: Room): void {
      rooms.upsert(workspaceId, room);
      const entry = channelEntries.get(workspaceId.trim());
      if (entry?.channels) {
        const channel = workspaceChannelFromRoom(room, workspaceId);
        const index = entry.channels.findIndex((item) => item.id === channel.id);
        if (index >= 0) entry.channels[index] = cloneChannel(channel);
        else entry.channels.push(cloneChannel(channel));
      }
      viewCache = null;
    },
  };
  storeInstances.add(store);
  return store;
}

const stores = new WeakMap<object, WorkspaceDirectoryStore>();

/** Shared store per API client (chat hydration + WorkspaceController). */
export function getWorkspaceDirectory(api: ChatApi): WorkspaceDirectoryStore {
  if (api.workspaces && storeInstances.has(api.workspaces)) {
    return api.workspaces as unknown as WorkspaceDirectoryStore;
  }
  let store = stores.get(api);
  if (!store) {
    store = wrapApiWorkspaceDirectory(api);
    stores.set(api, store);
  }
  return store;
}

function wrapApiWorkspaceDirectory(api: ChatApi): WorkspaceDirectoryStore {
  return createWorkspaceDirectoryStore({
    fetchWorkspaces: async () => {
      const view = await api.workspaces.list();
      return {
        workspaces: view.workspaces,
        activeWorkspaceId: view.activeWorkspaceId,
        ...(view.channels !== undefined ? { channels: view.channels } : {}),
        ...(view.access ? { access: view.access } : {}),
      };
    },
    fetchRoomPage: async (workspaceId, cursor) => {
      const res = await api.rooms.listRooms({
        pageSize: WORKSPACE_ROOM_PAGE_SIZE,
        ...(workspaceId ? { workspaceId } : {}),
        ...(cursor ? { cursor } : {}),
      });
      return {
        rooms: res.rooms,
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
    select: async (req) => {
      const view = await api.workspaces.select(req);
      return { view };
    },
    create: async (req) => {
      const view = await api.workspaces.create(req);
      return {
        view,
        ...(view.workspace ? { workspace: view.workspace } : {}),
        ...(view.channel ? { channel: view.channel } : {}),
        ...(view.created !== undefined ? { created: view.created } : {}),
      };
    },
    updateGeneral: async (req) => {
      const view = await api.workspaces.updateGeneral(req);
      return {
        view,
        ...(view.workspace ? { workspace: view.workspace } : {}),
      };
    },
    rename: async (req) => {
      const view = await api.workspaces.rename(req);
      return {
        view,
        ...(view.workspace ? { workspace: view.workspace } : {}),
      };
    },
    deleteWorkspace: async (req) => {
      const view = await api.workspaces.deleteWorkspace(req);
      return {
        view,
        ...(view.workspace ? { workspace: view.workspace } : {}),
      };
    },
    createChannel: async (req) => {
      const view = await api.workspaces.createChannel(req);
      return {
        view,
        ...(view.channel ? { channel: view.channel } : {}),
        ...(view.created !== undefined ? { created: view.created } : {}),
      };
    },
    openDirectMessage: async (req) => {
      const view = await api.workspaces.openDirectMessage(req);
      return {
        view,
        ...(view.channel ? { channel: view.channel } : {}),
        ...(view.created !== undefined ? { created: view.created } : {}),
      };
    },
    getAccess: (req) => api.workspaces.getAccess(req),
    updateAccess: (req) => api.workspaces.updateAccess(req),
    reset: async () => {
      await api.workspaces.reset();
    },
  });
}