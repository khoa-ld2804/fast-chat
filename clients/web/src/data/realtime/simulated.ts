/* Simulated Centrifugo transport for the browser mock (zero network):
 * a per-tab hub fans publications out to local connections and other tabs via
 * BroadcastChannel (storage-event fallback), persists bounded per-channel
 * history in injected storage for reconnect catch-up, tracks online/offline
 * state, and strips self-origin frames. Swapping to real Centrifugo only
 * replaces this `RealtimeTransport` implementation. */
import {
  createPublication,
  isValidPublication,
  MAX_SUBSCRIBED_ROOMS,
  parseChannel,
  type RealtimeEvent,
  type RealtimePublication,
  type RealtimeTransport,
  type RealtimeTransportHandlers,
} from "../../core/realtime/index.ts";
import {
  RealtimeClient,
  type RealtimeClientOptions,
} from "../../core/realtime/index.ts";

export const SIMULATED_HUB_NAMESPACE = "chat.realtime.v1";
export const DEFAULT_CHANNEL_HISTORY_LIMIT = 100;
const MAX_SEEN_FRAMES = 64;

/* ---------------- platform ports ---------------- */

export interface RealtimeStoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createMemoryStorage(): RealtimeStoragePort {
  const entries = new Map<string, string>();
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => {
      entries.set(key, value);
    },
    removeItem: (key) => {
      entries.delete(key);
    },
  };
}

export interface RealtimeChannelPort {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  close(): void;
}

export interface RealtimeBroadcastPort {
  open(name: string): RealtimeChannelPort | null;
}

export interface RealtimeStorageEventsPort {
  /** Notified for storage mutations made by other tabs (never the writer). */
  subscribe(listener: (key: string | null, newValue: string | null) => void): () => void;
}

export interface RealtimeNetworkPort {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): () => void;
}

export const defaultBroadcastPort: RealtimeBroadcastPort = {
  open(name) {
    if (typeof BroadcastChannel === "undefined") return null;
    try {
      const channel = new BroadcastChannel(name);
      return {
        postMessage: (message) => channel.postMessage(message),
        addEventListener: (_type, listener) => {
          channel.addEventListener("message", (event) => listener({ data: event.data }));
        },
        close: () => channel.close(),
      };
    } catch {
      return null;
    }
  },
};

export const defaultNetworkPort: RealtimeNetworkPort = {
  isOnline() {
    if (typeof navigator === "undefined") return true;
    return navigator.onLine !== false;
  },
  subscribe(listener) {
    if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
      return () => {};
    }
    const onOnline = () => listener(true);
    const onOffline = () => listener(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  },
};

function defaultStoragePort(): RealtimeStoragePort {
  if (typeof window === "undefined") return createMemoryStorage();
  try {
    return window.localStorage;
  } catch {
    return createMemoryStorage();
  }
}

function defaultStorageEventsPort(): RealtimeStorageEventsPort {
  return {
    subscribe(listener) {
      if (typeof window === "undefined" || typeof window.addEventListener !== "function") {
        return () => {};
      }
      const onStorage = (event: StorageEvent) => listener(event.key, event.newValue);
      window.addEventListener("storage", onStorage);
      return () => window.removeEventListener("storage", onStorage);
    },
  };
}

export function createRealtimeClientId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") {
    return `rt-${cryptoApi.randomUUID()}`;
  }
  return `rt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ---------------- wire frame ---------------- */

interface SimulatedWireFrame {
  v: 1;
  id: string;
  /** Publishing tab/client; receiving connections with this id ignore it. */
  origin: string;
  publication: RealtimePublication;
}

function parseWireFrame(value: unknown): SimulatedWireFrame | null {
  if (typeof value !== "object" || value === null) return null;
  const frame = value as Record<string, unknown>;
  if (frame.v !== 1) return null;
  if (typeof frame.id !== "string" || typeof frame.origin !== "string") return null;
  if (!isValidPublication(frame.publication)) return null;
  return {
    v: 1,
    id: frame.id,
    origin: frame.origin,
    publication: frame.publication,
  };
}

/* ---------------- hub ---------------- */

export interface SimulatedRealtimeHubOptions {
  namespace?: string;
  storage?: RealtimeStoragePort;
  broadcast?: RealtimeBroadcastPort;
  storageEvents?: RealtimeStorageEventsPort;
  network?: RealtimeNetworkPort;
  historyLimit?: number;
}

export class SimulatedRealtimeHub {
  readonly namespace: string;
  private readonly storage: RealtimeStoragePort;
  private readonly broadcast: RealtimeBroadcastPort;
  private readonly storageEvents: RealtimeStorageEventsPort;
  private readonly broadcastChannel: RealtimeChannelPort | null;
  private readonly unsubStorage: (() => void) | null = null;
  private readonly historyLimit: number;
  private readonly networkPort: RealtimeNetworkPort;
  private readonly connections = new Set<SimulatedConnection>();
  private readonly hubId = createRealtimeClientId();
  private frameCounter = 0;
  private disposed = false;

  constructor(options: SimulatedRealtimeHubOptions = {}) {
    this.namespace = options.namespace ?? SIMULATED_HUB_NAMESPACE;
    this.storage = options.storage ?? defaultStoragePort();
    this.broadcast = options.broadcast ?? defaultBroadcastPort;
    this.storageEvents = options.storageEvents ?? defaultStorageEventsPort();
    this.networkPort = options.network ?? defaultNetworkPort;
    this.historyLimit = Math.max(1, Math.floor(options.historyLimit ?? DEFAULT_CHANNEL_HISTORY_LIMIT));
    this.broadcastChannel = this.broadcast.open(this.namespace);
    if (this.broadcastChannel) {
      this.broadcastChannel.addEventListener("message", (event) => {
        if (this.disposed) return;
        const frame = parseWireFrame(event.data);
        if (frame) this.deliver(frame);
      });
    } else {
      // Fallback for browsers without BroadcastChannel: storage events carry last frame.
      this.unsubStorage = this.storageEvents.subscribe((key, newValue) => {
        if (this.disposed) return;
        if (key !== this.lastFrameKey || typeof newValue !== "string") return;
        try {
          const frame = parseWireFrame(JSON.parse(newValue));
          if (frame) this.deliver(frame);
        } catch {
          // Ignore malformed cross-tab storage payloads.
        }
      });
    }
  }

  get network(): RealtimeNetworkPort {
    return this.networkPort;
  }

  get historyPrefix(): string {
    return `${this.namespace}:history:`;
  }

  get lastFrameKey(): string {
    return `${this.namespace}:last`;
  }

  historyKey(channel: string): string {
    return `${this.historyPrefix}${channel}`;
  }

  /** Publish a typed event (canonical envelope) to its channel. */
  publish(event: RealtimeEvent, options: { origin?: string } = {}): RealtimePublication {
    if (this.disposed) throw new Error("Realtime hub is disposed");
    const publication = createPublication(event);
    const frame: SimulatedWireFrame = {
      v: 1,
      id: `${this.hubId}:${++this.frameCounter}`,
      origin: options.origin ?? this.hubId,
      publication,
    };
    this.appendHistory(publication);
    this.deliver(frame);
    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage(frame);
    } else {
      // Storage fallback has no sender echo; broadcast last-frame storage event.
      this.writeLastFrame(frame);
    }
    return publication;
  }

  readHistory(channel: string): RealtimePublication[] {
    if (!parseChannel(channel)) return [];
    try {
      const raw = this.storage.getItem(this.historyKey(channel));
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (entry): entry is RealtimePublication =>
          isValidPublication(entry) && entry.channel === channel,
      );
    } catch {
      return [];
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.broadcastChannel?.close();
    this.unsubStorage?.();
    for (const connection of [...this.connections]) connection.disconnect();
    this.connections.clear();
  }

  attach(connection: SimulatedConnection): void {
    this.connections.add(connection);
  }

  detach(connection: SimulatedConnection): void {
    this.connections.delete(connection);
  }

  private appendHistory(publication: RealtimePublication): void {
    try {
      const existing = this.readHistory(publication.channel);
      existing.push(publication);
      const bounded = existing.slice(-this.historyLimit);
      this.storage.setItem(this.historyKey(publication.channel), JSON.stringify(bounded));
    } catch {
      // History is a best-effort convenience; live delivery still works.
    }
  }

  private writeLastFrame(frame: SimulatedWireFrame): void {
    try {
      // Writing the same value in a real browser may not emit storage events;
      // clear first so repeated identical frames still propagate.
      this.storage.removeItem(this.lastFrameKey);
      this.storage.setItem(this.lastFrameKey, JSON.stringify(frame));
    } catch {
      // Storage fallback is best-effort.
    }
  }

  private deliver(frame: SimulatedWireFrame): void {
    for (const connection of [...this.connections]) {
      connection.deliver(frame);
      connection.acknowledge(frame);
    }
  }
}

/* ---------------- connection + transport ---------------- */

class SimulatedConnection {
  private readonly seen: string[] = [];
  private handlers: RealtimeTransportHandlers | null = null;
  private channels = new Set<string>();
  private active = false;
  private lastNotified: boolean | null = null;
  private unsubscribeNetwork: (() => void) | null = null;

  private readonly hub: SimulatedRealtimeHub;
  readonly clientId: string;

  constructor(hub: SimulatedRealtimeHub, clientId: string) {
    this.hub = hub;
    this.clientId = clientId;
  }

  connect(handlers: RealtimeTransportHandlers): void {
    if (this.active) throw new Error("Realtime transport already connected");
    this.handlers = handlers;
    this.active = true;
    this.hub.attach(this);
    this.unsubscribeNetwork = this.hub.network.subscribe((online) => {
      if (!this.active) return;
      this.notify(online);
    });
    queueMicrotask(() => {
      if (!this.active) return;
      this.notify(this.hub.network.isOnline());
    });
  }

  setChannels(channels: readonly string[]): void {
    if (!Array.isArray(channels)) throw new TypeError("Channels must be an array");
    const next = new Set<string>();
    for (const channel of channels) {
      if (!parseChannel(channel)) throw new TypeError("Invalid realtime channel");
      next.add(channel);
    }
    if (next.size > MAX_SUBSCRIBED_ROOMS + 1) {
      throw new RangeError("Too many realtime channel subscriptions");
    }
    this.channels = next;
  }

  deliver(frame: SimulatedWireFrame): void {
    if (!this.active || this.lastNotified !== true) return;
    if (frame.origin === this.clientId) return;
    if (this.seen.includes(frame.id)) return;
    this.seen.push(frame.id);
    if (this.seen.length > MAX_SEEN_FRAMES) this.seen.shift();
    const publication = frame.publication;
    if (!this.channels.has(publication.channel)) return;
    this.handlers?.onPublication(publication);
  }

  /** Own publication: the sync engine advances cursors without rendering. */
  acknowledge(frame: SimulatedWireFrame): void {
    if (!this.active || this.lastNotified !== true) return;
    if (frame.origin !== this.clientId) return;
    const publication = frame.publication;
    if (!this.channels.has(publication.channel)) return;
    this.handlers?.onSelfPublication?.(publication);
  }

  fetchHistory(channel: string): RealtimePublication[] {
    return this.hub.readHistory(channel);
  }

  disconnect(): void {
    if (!this.active) return;
    this.active = false;
    this.unsubscribeNetwork?.();
    this.unsubscribeNetwork = null;
    this.hub.detach(this);
    this.channels.clear();
    const handlers = this.handlers;
    this.handlers = null;
    handlers?.onConnectionChange(false);
  }

  private notify(online: boolean): void {
    if (this.lastNotified === online) return;
    this.lastNotified = online;
    this.handlers?.onConnectionChange(online);
  }
}

class SimulatedHubTransport implements RealtimeTransport {
  private connection: SimulatedConnection | null = null;

  private readonly hub: SimulatedRealtimeHub;
  private readonly clientId: string;
  private readonly disposeHubOnDisconnect: boolean;

  constructor(
    hub: SimulatedRealtimeHub,
    clientId: string,
    disposeHubOnDisconnect: boolean,
  ) {
    this.hub = hub;
    this.clientId = clientId;
    this.disposeHubOnDisconnect = disposeHubOnDisconnect;
  }

  connect(handlers: RealtimeTransportHandlers): void {
    if (this.connection) throw new Error("Realtime transport already connected");
    this.connection = new SimulatedConnection(this.hub, this.clientId);
    this.connection.connect(handlers);
  }

  setChannels(channels: readonly string[]): void {
    if (!this.connection) throw new Error("Realtime transport is not connected");
    this.connection.setChannels(channels);
  }

  fetchHistory(channel: string): readonly RealtimePublication[] {
    if (!this.connection) return [];
    return this.hub.readHistory(channel);
  }

  disconnect(): void {
    this.connection?.disconnect();
    this.connection = null;
    if (this.disposeHubOnDisconnect) this.hub.dispose();
  }
}

export interface CreateSimulatedRealtimeClientOptions
  extends Omit<RealtimeClientOptions, "transport"> {
  /** Stable tab/client identity used for self-echo suppression. */
  clientId?: string;
  /** Share an externally owned hub; otherwise the client owns and disposes it. */
  hub?: SimulatedRealtimeHub;
  /** Hub options used when this client creates its own hub. */
  hubOptions?: SimulatedRealtimeHubOptions;
}

export interface SimulatedRealtimeClientHandle {
  readonly client: RealtimeClient;
  readonly hub: SimulatedRealtimeHub;
  readonly clientId: string;
  /**
   * Publish a simulated server-originated event. Defaults to this tab's
   * identity so the publisher's own live echo is acknowledged (cursor advances)
   * but never rendered; use `hub.publish(event, { origin: "server" })` to fan
   * out to every subscriber including publisher tabs.
   */
  publish(event: RealtimeEvent, options?: { origin?: string }): RealtimePublication;
  /** Close the client and dispose an owned hub (idempotent). */
  dispose(): void;
}

export function createSimulatedRealtimeClient(
  options: CreateSimulatedRealtimeClientOptions,
): SimulatedRealtimeClientHandle {
  const ownedHub = options.hub === undefined;
  const hub = options.hub ?? new SimulatedRealtimeHub(options.hubOptions);
  const clientId = options.clientId ?? createRealtimeClientId();
  const transport = new SimulatedHubTransport(hub, clientId, ownedHub);
  const client = new RealtimeClient({
    transport,
    userId: options.userId,
    ...(options.rooms !== undefined ? { rooms: options.rooms } : {}),
    ...(options.maxLog !== undefined ? { maxLog: options.maxLog } : {}),
    ...(options.typingTtlMs !== undefined ? { typingTtlMs: options.typingTtlMs } : {}),
    ...(options.now !== undefined ? { now: options.now } : {}),
    ...(options.scheduler !== undefined ? { scheduler: options.scheduler } : {}),
  });
  let disposed = false;
  return {
    client,
    hub,
    clientId,
    publish(event, publishOptions) {
      return hub.publish(event, { origin: publishOptions?.origin ?? clientId });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      client.close();
      if (ownedHub) hub.dispose();
    },
  };
}
