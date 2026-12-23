/* Shared state, lifecycle, observers, and snapshot projection for the realtime
 * sync engine. Owned by core/realtime; pure TS with no DOM/Qwik access. */

import { normalizeRoomIds, userChannel } from "./channels.ts";
import type { RealtimeCursor } from "./protocol.ts";
import { DEFAULT_MAX_LOG, DEFAULT_TYPING_TTL_MS } from "./protocol.ts";
import {
  type PresenceSnapshot,
  type RealtimeClientOptions,
  type RealtimeConnectionStatus,
  type RealtimeEventListener,
  type RealtimeLogEntry,
  type RealtimeSnapshot,
  type RealtimeSnapshotListener,
  type RealtimeTimerScheduler,
  type RealtimeTransport,
  type RealtimeTransportHandlers,
} from "./client-types.ts";
import { buildRealtimeSnapshot } from "./client-snapshot.ts";
import type { RealtimeEvent, RealtimePublication } from "./events-types.ts";

const defaultScheduler: RealtimeTimerScheduler = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export abstract class RealtimeClientBase {
  protected readonly userId: string;
  protected readonly userCh: string;
  protected readonly transport: RealtimeTransport;
  protected readonly maxLog: number;
  protected readonly typingTtlMs: number;
  protected readonly now: () => number;
  protected readonly scheduler: RealtimeTimerScheduler;
  private readonly handlers: RealtimeTransportHandlers;

  protected status: RealtimeConnectionStatus = "idle";
  protected closed = false;
  protected transportConnected = false;
  protected everConnected = false;
  protected connectionGeneration = 0;
  protected desiredRooms: string[] = [];
  protected activeChannels = new Set<string>();
  protected readonly cursors = new Map<string, RealtimeCursor>();
  protected readonly presence = new Map<string, PresenceSnapshot>();
  protected readonly typing = new Map<string, Map<string, number>>();
  protected readonly gaps = new Map<string, number>();
  /** Highest durable seq observed per channel (including withheld gap frames). */
  protected readonly maxSeenSeq = new Map<string, number>();
  protected readonly pendingRecoveries = new Set<string>();
  /** Durable self-published events awaiting catch-up ordering (channel#seq). */
  protected readonly selfEchoes = new Set<string>();
  protected logEntries: RealtimeLogEntry[] = [];
  protected nextLogId = 1;
  protected catchUpCount = 0;
  protected reconnectCount = 0;
  protected typingTimer: unknown = null;
  protected timerSet = false;
  protected snapshotCache: RealtimeSnapshot | null = null;
  private readonly eventListeners = new Set<RealtimeEventListener>();
  private readonly snapshotListeners = new Set<RealtimeSnapshotListener>();

  protected abstract receiveLive(publication: RealtimePublication): void;
  protected abstract acknowledgeSelf(publication: RealtimePublication): void;
  protected abstract handleConnected(): void;
  protected abstract handleDisconnected(): void;
  protected abstract clearTypingTimer(): void;
  protected abstract emit(): void;

  constructor(options: RealtimeClientOptions) {
    this.userId = options.userId;
    this.userCh = userChannel(options.userId);
    this.transport = options.transport;
    this.maxLog = Math.max(0, Math.floor(options.maxLog ?? DEFAULT_MAX_LOG));
    this.typingTtlMs = Math.max(
      1,
      options.typingTtlMs ?? DEFAULT_TYPING_TTL_MS,
    );
    this.now = options.now ?? (() => Date.now());
    this.scheduler = options.scheduler ?? defaultScheduler;
    this.desiredRooms = normalizeRoomIds(options.rooms ?? [], {
      allowEmpty: true,
    });
    this.handlers = {
      onPublication: (publication) => this.receiveLive(publication),
      onConnectionChange: (connected) => {
        if (connected) this.handleConnected();
        else this.handleDisconnected();
      },
      onSelfPublication: (publication) => this.acknowledgeSelf(publication),
    };
  }

  /* ---------------- lifecycle ---------------- */

  connect(): void {
    if (this.closed) throw new Error("Realtime client is closed");
    if (this.status !== "idle") return;
    this.status = "connecting";
    this.emit();
    this.transport.connect(this.handlers);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.connectionGeneration += 1;
    this.clearTypingTimer();
    this.transport.disconnect();
    this.transportConnected = false;
    this.activeChannels.clear();
    this.desiredRooms = [];
    this.typing.clear();
    this.pendingRecoveries.clear();
    this.selfEchoes.clear();
    this.snapshotCache = null;
    this.status = "closed";
    this.eventListeners.clear();
    this.snapshotListeners.clear();
  }

  /* ---------------- observers ---------------- */

  onEvent(listener: RealtimeEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onSnapshot(listener: RealtimeSnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    return () => {
      this.snapshotListeners.delete(listener);
    };
  }

  getSnapshot(): RealtimeSnapshot {
    if (this.snapshotCache) return this.snapshotCache;
    const snapshot = buildRealtimeSnapshot({
      status: this.status,
      activeChannels: this.activeChannels,
      desiredRooms: this.desiredRooms,
      cursors: this.cursors,
      presence: this.presence,
      typing: this.typing,
      logEntries: this.logEntries,
      gaps: this.gaps,
      catchUpCount: this.catchUpCount,
      reconnectCount: this.reconnectCount,
    });
    this.snapshotCache = snapshot;
    return snapshot;
  }

  /** Number of live timers owned by the client (tests/cleanup checks). */
  pendingTimerCount(): number {
    return this.timerSet ? 1 : 0;
  }

  protected notifySnapshotListeners(snapshot: RealtimeSnapshot): void {
    for (const listener of [...this.snapshotListeners]) listener(snapshot);
  }

  protected notifyEventListeners(
    event: RealtimeEvent,
    publication: RealtimePublication,
  ): void {
    for (const listener of [...this.eventListeners])
      listener(event, publication);
  }
}
