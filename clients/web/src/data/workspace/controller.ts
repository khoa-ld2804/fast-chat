/* Browser-safe workspace/company controller: optimistic pure-domain updates,
 * localStorage mirroring and serialized mock-backend persistence.
 *
 * State is a plain serializable snapshot; Qwik hooks live in `./qwik.ts`.
 * Backend sync is optimistic and asynchronous: every action applies locally,
 * persists the mirror and emits immediately, then reconciles with the mock
 * backend response unless a newer local action superseded it.
 *
 * Facade module: implementation lives in `./controller/`. */
export type {
  WorkspaceControllerOptions,
  WorkspaceMutationResult,
  WorkspaceSnapshot,
} from "./controller/types.ts";
export {
  WorkspaceController,
  createWorkspaceController,
} from "./controller/workspace-controller.ts";
export { createInitialWorkspaceSnapshot } from "./controller/snapshot.ts";
