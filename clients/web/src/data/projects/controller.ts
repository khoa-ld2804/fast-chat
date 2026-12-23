/* Framework-agnostic Projects workspace controller. Pure TS (no Qwik/DOM):
 * owns load/mutation orchestration over ChatApi.projects, applies realtime
 * ProjectEvents in seq order (gap → SyncProject), exposes immutable snapshots
 * for Qwik signals. Facade composing the controller domain mixins. */
import { MyTasksDomain } from "./controller/mytasks.ts";

export {
  createInitialProjectsSnapshot,
  type ActionResult,
  type ProjectConflictState,
  type ProjectsControllerOptions,
  type ProjectsLoadingState,
  type ProjectsSnapshot,
} from "./controller/state.ts";

export class ProjectsController extends MyTasksDomain {}
