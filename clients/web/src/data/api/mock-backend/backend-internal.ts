import type { RealtimeEvent } from "../../../core/api/types.ts";
import type { MockProjectsBackend } from "../../projects/mock-backend.ts";
import type { BackendMethods } from "./backend-methods.ts";
import type { ApiStorage, MockState } from "./types.ts";

export interface MockBackendInternal extends BackendMethods {
  state: MockState;
  storage: ApiStorage | null;
  storageKey: string;
  nowFn: () => number;
  latencyMs: number;
  projectsBackend: MockProjectsBackend;
  listeners: Set<{
    rooms: Set<string>;
    projects: Set<string>;
    userId: string;
    onEvent: (event: RealtimeEvent) => void;
    active: boolean;
  }>;
}
