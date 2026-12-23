/* Functional in-memory PM v1 mock backend implementing `ProjectApi`.
 * Deterministic, localStorage-persistable state, idempotency, optimistic
 * version checks, rank moves, activity seq + notification summary. Pure TS.
 * Facade re-exporting state fixtures and composing the domain mixin chain. */
import { SyncNotificationsDomain } from "./mock-backend/sync-notifications.ts";

export {
  createEmptyProjectsState,
  createSeedProjectsState,
  type MockProjectAttachment,
  type MockProjectLinkTarget,
  type MockProjectsHost,
  type MockProjectsState,
  type MockProjectUser,
  type MockTaskExtra,
} from "./mock-backend/state.ts";

export class MockProjectsBackend extends SyncNotificationsDomain {}
