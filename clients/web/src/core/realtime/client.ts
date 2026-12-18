/* Framework-agnostic realtime sync engine. Pure TS, no DOM/Qwik.
 *
 * Mirrors the documented Centrifugo contract: a transport owns connections and
 * channel subscriptions + optional short channel history; this client owns
 * subscription intent, ordered apply (contiguous roomSeq / monotonic revision),
 * gap detection, reconnect/foreground catch-up, ephemeral typing (5 s expiry)
 * and presence state, own-typing suppression, a bounded event log, and
 * deterministic cleanup. Swapping the simulated browser transport for
 * Centrifugo binary Protobuf only replaces `RealtimeTransport`. */
import {
  normalizeRoomIds,
  roomChannel,
  userChannel,
} from "./channels.ts";
import {
  eventRevision,
  eventSeq,
  isValidPublication,
  type RealtimeEvent,
  type RealtimePublication,
} from "./events.ts";
import {
  advanceCursor,
  DEFAULT_MAX_LOG,
  DEFAULT_TYPING_TTL_MS,
  isDurablePublication,
  selectRecoverablePublications,
  type RealtimeCursor,
} from "./protocol.ts";

export type RealtimeConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  | "closed";

export interface RealtimeLogEntry {
  id: number;
  channel: string;
  receivedAtMs: number;
  seq?: number;
  revision?: number;
  event: RealtimeEvent;
}

export interface PresenceSnapshot {
  roomId: string;
  userIds: string[];
  updatedAtMs: number;
}

export interface RealtimeSnapshot {
  status: RealtimeConnectionStatus;
  /** Active transport channel subscriptions (empty while offline/closed). */
  subscriptions: string[];
  /** Desired room ids (own user channel is always included when connected). */
  rooms: string[];
  cursors: Record<string, RealtimeCursor>;
  presence: Record<string, PresenceSnapshot>;
  /** userIds currently typing, per room; expired entries are removed. */
  typing: Record<string, string[]>;
  /** Bounded log of applied durable room + user events, oldest first. */
  log: RealtimeLogEntry[];
  /** Unresolved seq gaps awaiting catch-up, keyed by channel. */
  gaps: Record<string, number>;
  catchUpCount: number;
  reconnectCount: number;
}

export interface RealtimeTransportHandlers {
  onPublication(publication: RealtimePublication): void;
  onConnectionChange(connected: boolean): void;
  /**
   * Optional: publication originated from this same client (self-echo). The
   * engine advances durable cursors without rendering/logging it. Transports
   * that cannot identify origin simply omit this (self-filtering then happens
   * in domain code via clientMessageId).
   */
  onSelfPublication?(publication: RealtimePublication): void;
}

/** Transport port: simulated BroadcastChannel hub today, Centrifugo later. */
export interface RealtimeTransport {
  connect(handlers: RealtimeTransportHandlers): void;
  setChannels(channels: readonly string[]): void;
  disconnect(): void;
  /**
   * Optional short channel history (Centrifugo history / core catch-up read).
   * Must return publications oldest-first or unordered; the client sorts.
   */
  fetchHistory?(
    channel: string,
    after?: RealtimeCursor,
  ): readonly RealtimePublication[] | Promise<readonly RealtimePublication[]>;
}

export interface RealtimeTimerScheduler {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const defaultScheduler: RealtimeTimerScheduler = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export interface RealtimeClientOptions {
  transport: RealtimeTransport;
  userId: string;
  /** Initially subscribed room ids (may be empty; user channel still opens). */
  rooms?: readonly string[];
  maxLog?: number;
  typingTtlMs?: number;
  now?: () => number;
  scheduler?: RealtimeTimerScheduler;
}

export type RealtimeEventListener = (
  event: RealtimeEvent,
  publication: RealtimePublication,
) => void;
export type RealtimeSnapshotListener = (snapshot: RealtimeSnapshot) => void;

type ApplyOutcome = "applied" | "duplicate" | "gap" | "ignored" | "echo";

export class RealtimeClient {
  private readonly userId: string;
  private readonly userCh: string;
  private readonly transport: RealtimeTransport;
  private readonly maxLog: number;
  private readonly typingTtlMs: number;
  private readonly now: () => number;
  private readonly scheduler: RealtimeTimerScheduler;
  private readonly handlers: RealtimeTransportHandlers;

  private status: RealtimeConnectionStatus = "idle";
  private closed = false;
  private transportConnected = false;
  private everConnected = false;
  private connectionGeneration = 0;
  private desiredRooms: string[] = [];
  private activeChannels = new Set<string>();
  private readonly cursors = new Map<string, RealtimeCursor>();
  private readonly presence = new Map<string, PresenceSnapshot>();
  private readonly typing = new Map<string, Map<string, number>>();
  private readonly gaps = new Map<string, number>();
  /** Highest durable seq observed per channel (including withheld gap frames). */
  private readonly maxSeenSeq = new Map<string, number>();
  private readonly pendingRecoveries = new Set<string>();
  /** Durable self-published events awaiting catch-up ordering (channel#seq). */
  private readonly selfEchoes = new Set<string>();
  private logEntries: RealtimeLogEntry[] = [];
  private nextLogId = 1;
  private catchUpCount = 0;
  private reconnectCount = 0;
  private typingTimer: unknown = null;
  private timerSet = false;
  private snapshotCache: RealtimeSnapshot | null = null;
  private readonly eventListeners = new Set<RealtimeEventListener>();
  private readonly snapshotListeners = new Set<RealtimeSnapshotListener>();

  constructor(options: RealtimeClientOptions) {
    this.userId = options.userId;
    this.userCh = userChannel(options.userId);
    this.transport = options.transport;
    this.maxLog = Math.max(0, Math.floor(options.maxLog ?? DEFAULT_MAX_LOG));
    this.typingTtlMs = Math.max(1, options.typingTtlMs ?? DEFAULT_TYPING_TTL_MS);
    this.now = options.now ?? (() => Date.now());
    this.scheduler = options.scheduler ?? defaultScheduler;
    this.desiredRooms = normalizeRoomIds(options.rooms ?? [], { allowEmpty: true });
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

  /** Replace the desired room subscription set (1..200 distinct rooms). */
  setRooms(rooms: readonly string[]): void {
    if (this.closed) throw new Error("Realtime client is closed");
    const next = normalizeRoomIds(rooms, { allowEmpty: true });
    const same =
      next.length === this.desiredRooms.length &&
      next.every((roomId, index) => roomId === this.desiredRooms[index]);
    if (same) return;
    this.desiredRooms = next;
    if (!this.transportConnected) {
      this.emit();
      return;
    }
    const previous = this.activeChannels;
    const desired = this.desiredChannels();
    const nextActive = new Set(desired);
    const added = desired.filter((channel) => !previous.has(channel));
    for (const channel of previous) {
      if (nextActive.has(channel)) continue;
      this.clearRoomEphemeral(channel);
      this.pendingRecoveries.delete(channel);
      this.clearSelfEchoes(channel);
    }
    this.activeChannels = nextActive;
    this.transport.setChannels(desired);
    this.emit();
    if (added.length > 0) {
      void this.recoverChannels(added, this.connectionGeneration);
    }
  }

  /** Trigger catch-up (reconnect, foreground, periodic visible-room sync). */
  async recoverNow(channel?: string): Promise<number> {
    if (this.closed || !this.transportConnected) return 0;
    if (channel !== undefined) {
      if (!this.activeChannels.has(channel)) return 0;
      return this.recoverChannel(channel, this.connectionGeneration);
    }
    const total = await this.recoverChannels(
      [...this.activeChannels],
      this.connectionGeneration,
    );
    return total;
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
    const cursors: Record<string, RealtimeCursor> = {};
    for (const [channel, cursor] of this.cursors) {
      cursors[channel] = { ...cursor };
    }
    const presence: Record<string, PresenceSnapshot> = {};
    for (const roomId of [...this.presence.keys()].sort()) {
      const entry = this.presence.get(roomId)!;
      presence[roomId] = { ...entry, userIds: [...entry.userIds] };
    }
    const typing: Record<string, string[]> = {};
    for (const roomId of [...this.typing.keys()].sort()) {
      const users = this.typing.get(roomId)!;
      if (users.size > 0) typing[roomId] = [...users.keys()].sort();
    }
    const gaps: Record<string, number> = {};
    for (const [channel, count] of this.gaps) gaps[channel] = count;
    const snapshot: RealtimeSnapshot = {
      status: this.status,
      subscriptions: [...this.activeChannels],
      rooms: [...this.desiredRooms],
      cursors,
      presence,
      typing,
      log: this.logEntries.slice(),
      gaps,
      catchUpCount: this.catchUpCount,
      reconnectCount: this.reconnectCount,
    };
    this.snapshotCache = snapshot;
    return snapshot;
  }

  /** Number of live timers owned by the client (tests/cleanup checks). */
  pendingTimerCount(): number {
    return this.timerSet ? 1 : 0;
  }

  /* ---------------- connection state ---------------- */

  private desiredChannels(): string[] {
    return [this.userCh, ...this.desiredRooms.map(roomChannel)];
  }

  private handleConnected(): void {
    if (this.closed) return;
    const generation = ++this.connectionGeneration;
    const wasReconnect = this.everConnected;
    if (wasReconnect) this.reconnectCount += 1;
    this.transportConnected = true;
    this.status = wasReconnect ? "reconnecting" : "connecting";
    const desired = this.desiredChannels();
    this.activeChannels = new Set(desired);
    try {
      this.transport.setChannels(desired);
    } catch {
      // A transport rejection leaves subscriptions empty; catch-up below is a no-op.
      this.activeChannels.clear();
    }
    this.emit();
    void this.finishConnect(generation);
  }

  private async finishConnect(generation: number): Promise<void> {
    if (this.activeChannels.size > 0) {
      await this.recoverChannels([...this.activeChannels], generation);
    }
    if (
      this.closed ||
      !this.transportConnected ||
      generation !== this.connectionGeneration
    ) {
      return;
    }
    this.everConnected = true;
    this.status = "connected";
    this.emit();
  }

  private handleDisconnected(): void {
    if (this.closed) return;
    this.connectionGeneration += 1;
    this.transportConnected = false;
    this.activeChannels.clear();
    this.pendingRecoveries.clear();
    this.status = "offline";
    this.emit();
  }

  /* ---------------- catch-up ---------------- */

  private async recoverChannels(
    channels: readonly string[],
    generation: number,
  ): Promise<number> {
    const results = await Promise.all(
      channels.map((channel) => this.recoverChannel(channel, generation)),
    );
    return results.reduce((sum, count) => sum + count, 0);
  }

  private async recoverChannel(channel: string, generation: number): Promise<number> {
    const fetchHistory = this.transport.fetchHistory;
    if (!fetchHistory) return 0;
    if (!this.canRecover(channel, generation)) return 0;
    if (this.pendingRecoveries.has(channel)) return 0;
    this.pendingRecoveries.add(channel);
    try {
      const cursor = this.cursors.get(channel);
      const raw = await fetchHistory.call(
        this.transport,
        channel,
        cursor ? { ...cursor } : undefined,
      );
      if (!this.canRecover(channel, generation)) return 0;
      const publications = selectRecoverablePublications(
        Array.isArray(raw) ? raw : [],
        channel,
        cursor,
      );
      let applied = 0;
      let blocked = false;
      for (const publication of publications) {
        if (this.closed) return applied;
        const outcome = this.applyPublication(
          publication.data,
          channel,
          publication,
          "catchUp",
          false,
        );
        if (outcome === "applied" || outcome === "echo") {
          applied += 1;
          this.catchUpCount += 1;
        } else if (outcome === "gap") {
          blocked = true;
          break;
        }
      }
      if (!blocked && this.cursorReachedMaxSeen(channel)) this.gaps.delete(channel);
      if (applied > 0) this.emit();
      return applied;
    } catch {
      // Catch-up is best-effort; live delivery and future recoveries retry.
      return 0;
    } finally {
      this.pendingRecoveries.delete(channel);
    }
  }

  private canRecover(channel: string, generation: number): boolean {
    return (
      !this.closed &&
      this.transportConnected &&
      generation === this.connectionGeneration &&
      this.activeChannels.has(channel)
    );
  }

  /* ---------------- apply pipeline ---------------- */

  private receiveLive(publication: RealtimePublication): void {
    if (this.closed || !this.transportConnected) return;
    if (!isValidPublication(publication)) return;
    const channel = publication.channel;
    if (!this.activeChannels.has(channel)) return;
    const outcome = this.applyPublication(
      publication.data,
      channel,
      publication,
      "live",
      true,
    );
    if (outcome === "gap") {
      this.scheduleRecovery(channel);
      this.emit();
    } else if (outcome === "applied") {
      this.emit();
    }
  }

  /** Own durable publication accepted: advance ordering cursor, never render. */
  private acknowledgeSelf(publication: RealtimePublication): void {
    if (this.closed || !this.transportConnected) return;
    if (!isValidPublication(publication)) return;
    const channel = publication.channel;
    if (!this.activeChannels.has(channel)) return;
    if (publication.seq === undefined) return;
    const cursor = this.cursors.get(channel);
    if (cursor?.seq !== undefined && publication.seq <= cursor.seq) return;
    this.selfEchoes.add(`${channel}#${publication.seq}`);
    const outcome = this.applyPublication(
      publication.data,
      channel,
      publication,
      "live",
      false,
    );
    if (outcome === "echo") {
      this.emit();
    } else if (outcome === "gap") {
      this.scheduleRecovery(channel);
      this.emit();
    }
  }

  private scheduleRecovery(channel: string): void {
    const generation = this.connectionGeneration;
    queueMicrotask(() => {
      if (!this.canRecover(channel, generation)) return;
      void this.recoverChannel(channel, generation);
    });
  }

  private applyPublication(
    raw: RealtimeEvent,
    channel: string,
    publication: RealtimePublication,
    mode: "live" | "catchUp",
    emit: boolean,
  ): ApplyOutcome {
    const event = raw;
    // Own typing never renders for the sender, on any tab.
    if (event.kind === "typing.updated" && event.userId === this.userId) {
      return "ignored";
    }
    const seq = eventSeq(event);
    const revision = eventRevision(event);
    const cursor = this.cursors.get(channel);
    const hasHistorySource = typeof this.transport.fetchHistory === "function";
    const echoKey = seq !== undefined ? `${channel}#${seq}` : null;
    const isSelfEcho = echoKey !== null && this.selfEchoes.has(echoKey);

    if (isDurablePublication(publication)) {
      if (seq !== undefined) {
        const maxSeen = this.maxSeenSeq.get(channel) ?? 0;
        if (seq > maxSeen) this.maxSeenSeq.set(channel, seq);
      }
      if (seq !== undefined) {
        const last = cursor?.seq;
        if (last !== undefined && seq <= last) return "duplicate";
        if (last !== undefined && seq > last + 1) {
          this.gaps.set(channel, (this.gaps.get(channel) ?? 0) + 1);
          return "gap";
        }
        if (last === undefined && mode === "live" && seq > 1) {
          if (hasHistorySource) return "gap";
          // No history source: accept the first published seq as baseline.
        }
      }
      if (revision !== undefined && cursor?.revision !== undefined) {
        if (revision <= cursor.revision) return "duplicate";
      }
    } else if (revision !== undefined && cursor?.revision !== undefined) {
      if (revision <= cursor.revision) return "duplicate";
    }

    if (isDurablePublication(publication)) {
      const next = advanceCursor(cursor, publication);
      this.cursors.set(channel, next);
      if (seq !== undefined && this.gaps.has(channel) && this.cursorReachedMaxSeen(channel)) {
        this.gaps.delete(channel);
      }
    }
    if (isSelfEcho && echoKey !== null) {
      this.selfEchoes.delete(echoKey);
      this.pruneSelfEchoes(channel, seq ?? 0);
      return "echo";
    }

    switch (event.kind) {
      case "typing.updated": {
        const users = this.typing.get(event.roomId) ?? new Map<string, number>();
        if (event.typing) {
          users.set(event.userId, this.now() + this.typingTtlMs);
          this.typing.set(event.roomId, users);
        } else {
          users.delete(event.userId);
          if (users.size === 0) this.typing.delete(event.roomId);
        }
        this.rescheduleTypingTimer();
        break;
      }
      case "presence.updated": {
        this.presence.set(event.roomId, {
          roomId: event.roomId,
          userIds: [...new Set(event.userIds)].sort(),
          updatedAtMs: event.updatedAtMs,
        });
        break;
      }
      default: {
        this.appendLog(channel, publication, event);
        for (const listener of [...this.eventListeners]) {
          listener(event, publication);
        }
        break;
      }
    }
    if (emit) this.emit();
    return "applied";
  }

  private appendLog(
    channel: string,
    publication: RealtimePublication,
    event: RealtimeEvent,
  ): void {
    if (this.maxLog === 0) return;
    const entry: RealtimeLogEntry = {
      id: this.nextLogId++,
      channel,
      receivedAtMs: this.now(),
      event,
    };
    if (publication.seq !== undefined) entry.seq = publication.seq;
    if (publication.revision !== undefined) entry.revision = publication.revision;
    this.logEntries.push(entry);
    if (this.logEntries.length > this.maxLog) {
      this.logEntries.splice(0, this.logEntries.length - this.maxLog);
    }
  }

  private clearRoomEphemeral(channel: string): void {
    const roomId = channel.startsWith("room:") ? channel.slice("room:".length) : null;
    if (!roomId) return;
    this.typing.delete(roomId);
    this.presence.delete(roomId);
    this.gaps.delete(channel);
    this.maxSeenSeq.delete(channel);
    this.clearSelfEchoes(channel);
    this.rescheduleTypingTimer();
  }

  private clearSelfEchoes(channel: string): void {
    const prefix = `${channel}#`;
    for (const key of [...this.selfEchoes]) {
      if (key.startsWith(prefix)) this.selfEchoes.delete(key);
    }
  }

  private pruneSelfEchoes(channel: string, throughSeq: number): void {
    const prefix = `${channel}#`;
    for (const key of [...this.selfEchoes]) {
      if (!key.startsWith(prefix)) continue;
      const seq = Number(key.slice(prefix.length));
      if (!Number.isFinite(seq) || seq <= throughSeq) this.selfEchoes.delete(key);
    }
  }

  private cursorReachedMaxSeen(channel: string): boolean {
    const maxSeen = this.maxSeenSeq.get(channel);
    if (maxSeen === undefined) return true;
    const cursor = this.cursors.get(channel);
    if (cursor?.seq !== undefined) return cursor.seq >= maxSeen;
    if (cursor?.revision !== undefined) return cursor.revision >= maxSeen;
    return false;
  }

  /* ---------------- typing expiry ---------------- */

  private rescheduleTypingTimer(): void {
    this.clearTypingTimer();
    if (this.closed) return;
    let soonest = Infinity;
    for (const users of this.typing.values()) {
      for (const expiresAt of users.values()) {
        if (expiresAt < soonest) soonest = expiresAt;
      }
    }
    if (soonest === Infinity) return;
    const delay = Math.max(0, soonest - this.now());
    this.typingTimer = this.scheduler.setTimeout(() => {
      this.timerSet = false;
      this.typingTimer = null;
      this.expireTyping();
    }, delay);
    this.timerSet = true;
  }

  private clearTypingTimer(): void {
    if (!this.timerSet) return;
    this.scheduler.clearTimeout(this.typingTimer);
    this.typingTimer = null;
    this.timerSet = false;
  }

  private expireTyping(): void {
    if (this.closed) return;
    const now = this.now();
    let changed = false;
    for (const [roomId, users] of this.typing) {
      for (const [userId, expiresAt] of users) {
        if (expiresAt <= now) {
          users.delete(userId);
          changed = true;
        }
      }
      if (users.size === 0) this.typing.delete(roomId);
    }
    if (changed) this.emit();
    this.rescheduleTypingTimer();
  }

  /* ---------------- snapshot emission ---------------- */

  private emit(): void {
    if (this.closed) return;
    this.snapshotCache = null;
    const snapshot = this.getSnapshot();
    for (const listener of [...this.snapshotListeners]) listener(snapshot);
  }
}
