/* Project realtime activity events and per-project sync metadata. */
import type {
  Label,
  Project,
  ProjectSection,
  Task,
  TaskComment,
} from "./entities.ts";
import type { ProjectEventType } from "./enums.ts";

export interface ProjectEvent {
  version?: number;
  projectId: string;
  seq: number;
  type: ProjectEventType;
  sentAtMs?: number;
  project?: Project;
  section?: ProjectSection;
  label?: Label;
  task?: Task;
  comment?: TaskComment;
  taskDeleted?: {
    taskId: string;
    projectId?: string;
    version?: number;
    deletedAtMs?: number;
    deletedAt?: string;
  };
  sectionDeleted?: {
    id: string;
    projectId?: string;
    version?: number;
    targetSectionId?: string;
  };
  labelDeleted?: { id: string; projectId?: string; version?: number };
}

export interface ProjectMeta {
  projectId: string;
  activitySeq: number;
  updatedAt?: string;
}
