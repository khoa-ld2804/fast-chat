/* ---------------- effective permissions ---------------- */

/**
 * Effective caller permissions (derived server-side, never stored). The wire
 * layer may carry a bitmask or structured flags; adapters normalize to this
 * object for UI affordances.
 */
/* Effective caller permissions derived server-side for UI affordances. */
import type { ProjectRole } from "./enums.ts";

export interface CallerPermissions {
  view: boolean;
  editTasks: boolean;
  comment: boolean;
  manageSections: boolean;
  manageProject: boolean;
  manageMembers: boolean;
  deleteProject: boolean;
  moderateComments: boolean;
  watch: boolean;
  join: boolean;
  readAudit: boolean;
  isWorkspaceAdmin: boolean;
  /** Caller's explicit project role, or null for implicit viewers/admins. */
  role: Exclude<ProjectRole, "unspecified"> | null;
}
