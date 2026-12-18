/* Qwik adapter for the realtime sync engine.
 * SSR renders a deterministic idle snapshot and never touches browser ports;
 * a visible task owns the simulated transport, subscriptions, timers and
 * cleanup. No functions/handles enter serializable signal state. */
import {
  $,
  isBrowser,
  noSerialize,
  useSignal,
  useStore,
  useVisibleTask$,
  type NoSerialize,
  type QRL,
  type Signal,
} from "@qwik.dev/core";
import type {
  RealtimeConnectionStatus,
  RealtimeCursor,
  RealtimeEvent,
  RealtimeLogEntry,
  RealtimeSnapshot,
} from "~/core/realtime";
import { normalizeRoomIds } from "~/core/realtime";
import {
  createSimulatedRealtimeClient,
  createRealtimeClientId,
  type SimulatedRealtimeClientHandle,
} from "./simulated";

export interface RealtimePresenceView {
  userIds: string[];
  updatedAtMs: number;
}

/** Plain serializable projection driven into Qwik signals. */
export interface RealtimeViewState {
  status: RealtimeConnectionStatus;
  rooms: string[];
  subscriptions: string[];
  typing: Record<string, string[]>;
  presence: Record<string, RealtimePresenceView>;
  seqByChannel: Record<string, number>;
  revisionByChannel: Record<string, number>;
  recent: RealtimeLogEntry[];
  logSize: number;
  catchUpCount: number;
  reconnectCount: number;
}

export interface UseRealtimeOptions {
  userId: string;
  rooms: readonly string[];
  /** Override per-tab client identity (defaults to a fresh UUID per tab). */
  clientId?: string;
  /** How many recent applied events to project into state (default 50). */
  logLimit?: number;
  /** Bounded log capacity in the sync engine (default 200). */
  maxLog?: number;
  /** Ephemeral typing TTL in ms (default 5000). */
  typingTtlMs?: number;
  /** Called for each applied durable room/user event (typing/presence excluded). */
  onEvent$?: QRL<(event: RealtimeEvent) => void>;
}

export interface RealtimeActions {
  onSetRooms$: QRL<(rooms: string[]) => void>;
  onPublish$: QRL<(event: RealtimeEvent, options?: { origin?: string }) => void>;
  onRecover$: QRL<(channel?: string) => void>;
}

export interface RealtimeAdapter {
  state: Signal<RealtimeViewState>;
  actions: RealtimeActions;
}

export const EMPTY_REALTIME_VIEW: RealtimeViewState = {
  status: "idle",
  rooms: [],
  subscriptions: [],
  typing: {},
  presence: {},
  seqByChannel: {},
  revisionByChannel: {},
  recent: [],
  logSize: 0,
  catchUpCount: 0,
  reconnectCount: 0,
};

export function initialRealtimeView(rooms: readonly string[]): RealtimeViewState {
  let normalized: string[] = [];
  if (Array.isArray(rooms)) {
    try {
      normalized = normalizeRoomIds(rooms, { allowEmpty: true });
    } catch {
      normalized = [];
    }
  }
  return { ...EMPTY_REALTIME_VIEW, rooms: normalized };
}

export function toRealtimeViewState(
  snapshot: RealtimeSnapshot,
  logLimit = 50,
): RealtimeViewState {
  const seqByChannel: Record<string, number> = {};
  const revisionByChannel: Record<string, number> = {};
  for (const [channel, cursor] of Object.entries(snapshot.cursors) as [
    string,
    RealtimeCursor,
  ][]) {
    if (cursor.seq !== undefined) seqByChannel[channel] = cursor.seq;
    if (cursor.revision !== undefined) revisionByChannel[channel] = cursor.revision;
  }
  const presence: Record<string, RealtimePresenceView> = {};
  for (const [roomId, entry] of Object.entries(snapshot.presence)) {
    presence[roomId] = {
      userIds: [...entry.userIds],
      updatedAtMs: entry.updatedAtMs,
    };
  }
  const typing: Record<string, string[]> = {};
  for (const [roomId, userIds] of Object.entries(snapshot.typing)) {
    typing[roomId] = [...userIds];
  }
  const limit = Math.max(0, Math.floor(logLimit));
  const recent = limit === 0 ? [] : snapshot.log.slice(-limit);
  return {
    status: snapshot.status,
    rooms: [...snapshot.rooms],
    subscriptions: [...snapshot.subscriptions],
    typing,
    presence,
    seqByChannel,
    revisionByChannel,
    recent: recent.map((entry) => ({ ...entry })),
    logSize: snapshot.log.length,
    catchUpCount: snapshot.catchUpCount,
    reconnectCount: snapshot.reconnectCount,
  };
}

export function useRealtime(options: UseRealtimeOptions): RealtimeAdapter {
  const initial = useSignal<RealtimeViewState>(initialRealtimeView(options.rooms));
  const runtime = useStore<{ handle?: NoSerialize<SimulatedRealtimeClientHandle> }>({});

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const logLimit = options.logLimit ?? 50;
    let disposed = false;
    const handle = createSimulatedRealtimeClient({
      clientId: options.clientId ?? createRealtimeClientId(),
      userId: options.userId,
      rooms: options.rooms,
      ...(options.maxLog !== undefined ? { maxLog: options.maxLog } : {}),
      ...(options.typingTtlMs !== undefined ? { typingTtlMs: options.typingTtlMs } : {}),
    });
    runtime.handle = noSerialize(handle);
    const publishView = () => {
      if (disposed) return;
      initial.value = toRealtimeViewState(handle.client.getSnapshot(), logLimit);
    };
    const offSnapshot = handle.client.onSnapshot(() => publishView());
    const onEvent$ = options.onEvent$;
    const offEvent = handle.client.onEvent((event) => {
      if (disposed || !onEvent$) return;
      try {
        void Promise.resolve(onEvent$(event)).catch(() => {});
      } catch {
        // Listener failures never break realtime delivery.
      }
    });
    publishView();
    handle.client.connect();

    cleanup(() => {
      disposed = true;
      offEvent();
      offSnapshot();
      handle.dispose();
      runtime.handle = undefined;
    });
  });

  return {
    state: initial,
    actions: {
      onSetRooms$: $((rooms: string[]) => {
        runtime.handle?.client.setRooms(rooms);
      }),
      onPublish$: $((event: RealtimeEvent, publishOptions?: { origin?: string }) => {
        runtime.handle?.publish(event, publishOptions);
      }),
      onRecover$: $((channel?: string) => {
        void runtime.handle?.client.recoverNow(channel);
      }),
    },
  };
}
