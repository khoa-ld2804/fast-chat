/* Typed Project Management error codes, error shape, and reason constants. */

export type ProjectErrorCode =
  | "invalid_argument"
  | "not_found"
  | "permission_denied"
  | "already_exists"
  | "failed_precondition"
  | "aborted"
  | "resource_exhausted"
  | "unauthenticated"
  | "unavailable"
  | "internal";

export interface ProjectError {
  code: ProjectErrorCode;
  reason: string;
  message: string;
  field?: string;
  limit?: number;
  currentRevision?: number;
  retryable?: boolean;
  retryAfterMs?: number;
}

export const PROJECT_ERROR_REASONS = {
  invalidProjectKey: "invalid_project_key",
  invalidProjectName: "invalid_project_name",
  invalidDescription: "invalid_description",
  invalidVisibility: "invalid_visibility",
  projectKeyExists: "project_key_exists",
  projectLimitReached: "project_limit_reached",
  memberLimitReached: "member_limit_reached",
  lastLeadRequired: "last_lead_required",
  invalidRole: "invalid_role",
  notWorkspaceMember: "not_workspace_member",
  confirmKeyMismatch: "invalid_confirm_key",
  sectionNotFound: "section_not_found",
  sectionLimitReached: "section_limit_reached",
  sectionNameExists: "section_name_exists",
  invalidSectionName: "invalid_section_name",
  invalidSectionKind: "invalid_section_kind",
  lastSectionRequired: "last_section_required",
  sectionNotEmpty: "section_not_empty",
  invalidLabels: "invalid_labels",
  labelLimitReached: "label_limit_reached",
  labelNameExists: "label_name_exists",
  invalidLabelName: "invalid_label_name",
  invalid_label_tone: "invalid_label_tone",
  checklistNotFound: "checklist_not_found",
  invalidTaskTitle: "invalid_task_title",
  invalidTaskDescription: "invalid_task_description",
  taskLimitReached: "task_limit_reached",
  invalidPriority: "invalid_priority",
  invalidDueDate: "invalid_due_date",
  invalidAssignee: "invalid_assignee",
  tooManyLabels: "too_many_labels",
  checklistLimitReached: "checklist_limit_reached",
  invalidChecklistText: "invalid_checklist_text",
  invalidCommentBody: "invalid_comment_body",
  notCommentAuthor: "not_comment_author",
  commentDeleted: "comment_deleted",
  attachmentLimitReached: "attachment_limit_reached",
  linkLimitReached: "link_limit_reached",
  invalidLinkUrl: "invalid_link_url",
  versionConflict: "version_conflict",
  conflict: "conflict",
  projectPermissionDenied: "project_permission_denied",
  projectNotFound: "project_not_found",
  taskNotFound: "task_not_found",
  labelNotFound: "label_not_found",
  commentNotFound: "comment_not_found",
  linkNotFound: "link_not_found",
  attachmentNotFound: "attachment_not_found",
  notificationNotFound: "notification_not_found",
} as const;
