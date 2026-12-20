/* Projects data layer: controller, Qwik adapter, mock backend + fixtures. */
export {
  ProjectsController,
  createInitialProjectsSnapshot,
  type ActionResult,
  type ProjectConflictState,
  type ProjectsControllerOptions,
  type ProjectsLoadingState,
  type ProjectsSnapshot,
} from "./controller.ts";
export {
  createProjectsController,
  useProjectsWorkspace,
  type ProjectsActions,
  type ProjectsWorkspace,
  type ProjectsWorkspaceOptions,
} from "./qwik.ts";
export {
  MockProjectsBackend,
  createEmptyProjectsState,
  createSeedProjectsState,
  type MockProjectsHost,
  type MockProjectsState,
} from "./mock-backend.ts";
