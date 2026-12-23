/* Public entry point for the framework-agnostic realtime sync engine.
 * Re-exports public contracts and the RealtimeClient implementation under the
 * existing core/realtime/client module path. */

export { RealtimeClient } from "./client-engine.ts";
export type {
  PresenceSnapshot,
  RealtimeClientOptions,
  RealtimeConnectionStatus,
  RealtimeEventListener,
  RealtimeLogEntry,
  RealtimeSnapshot,
  RealtimeSnapshotListener,
  RealtimeTimerScheduler,
  RealtimeTransport,
  RealtimeTransportHandlers,
} from "./client-types.ts";
