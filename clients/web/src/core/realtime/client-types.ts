/* Public contracts for the framework-agnostic realtime sync engine.
 * Owned by core/realtime; pure type declarations plus timer scheduler contract. */

import type { RealtimeEvent, RealtimePublication } from "./events-types.ts";
import type { RealtimeCursor } from "./protocol.ts";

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
