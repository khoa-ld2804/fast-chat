/* In-memory deterministic mock backend implementing the proto-shaped ChatApi.
 * Pure TS (no Qwik/DOM): browser storage is injectable, SSR creates fresh
 * instances, and all mutations are synchronous internally with optional
 * deterministic latency. */

export {
  DEFAULT_PREFERENCES_VERSION,
  DEFAULT_STORAGE_KEY,
  DEMO_EMAIL,
  DEMO_MFA_EMAIL,
  DEMO_MFA_PASSWORD,
  DEMO_PASSWORD,
  DEMO_RECOVERY_CODES,
  DEMO_TOTP_CODE,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
} from "./mock-backend/types.ts";
export type { ApiStorage, MockBackendOptions } from "./mock-backend/types.ts";
export { MockChatBackend } from "./mock-backend/backend.ts";
export {
  createMockBackend,
  createMockTransport,
} from "./mock-backend/factories.ts";
