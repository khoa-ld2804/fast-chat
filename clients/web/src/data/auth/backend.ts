/* Self-contained mock auth backend for the offline preview.
 *
 * Pure TypeScript (no Qwik, no network, no WebCrypto): persisted as one JSON
 * document under `chat.auth.v1` and injected with a clock + random source so
 * the same logic runs in the browser and in Node tests. Behavior mirrors the
 * AuthService/SessionService contract in proto/chat/v1 and docs/12, including
 * generic registration/reset responses, TOTP replay rejection, recovery code
 * consumption, passkey limits, step-up freshness, session caps, and envelope
 * expiry. Real transport will replace this adapter via `data/auth/qwik`.
 */

export { createMockAuthBackend } from "./backend/create.ts";
export {
  createMemoryStorage,
  isValidBase32Secret,
  passwordDigestForTest,
} from "./backend/storage.ts";
export {
  AUTH_STORAGE_KEY,
  DEMO_AUTH_EMAIL,
  DEMO_AUTH_PASSWORD,
  MOCK_OIDC_PROVIDERS,
} from "./backend/types.ts";
export type {
  MockAuthBackend,
  MockAuthEnv,
  StorageLike,
} from "./backend/types.ts";
