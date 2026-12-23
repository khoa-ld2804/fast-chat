/* Project Management hard limits and default section names (docs/13 §3, docs/10 §3.13). */

export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
export const PROJECT_KEY_MIN = 2;
export const PROJECT_KEY_MAX = 6;
export const PROJECT_NAME_MAX = 80;
export const PROJECT_DESCRIPTION_MAX_BYTES = 4000;
export const PROJECTS_PER_WORKSPACE_MAX = 200;
export const PROJECT_MEMBERS_MAX = 500;
export const PROJECT_LEAD_DEFAULT_ID = "alex";

export const SECTION_NAME_MAX = 48;
export const PROJECT_SECTIONS_MAX = 20;
export const LABEL_NAME_MAX = 24;
export const PROJECT_LABELS_MAX = 50;
export const TASK_LABELS_MAX = 5;
export const TASK_TITLE_MAX = 200;
export const TASK_DESCRIPTION_MAX_BYTES = 16384;
export const TASKS_PER_PROJECT_MAX = 5000;
export const CHECKLIST_TEXT_MAX = 200;
export const CHECKLIST_PER_TASK_MAX = 50;
export const COMMENT_BODY_MAX_BYTES = 4000;
export const TASK_ATTACHMENTS_MAX = 20;
export const TASK_LINKS_MAX = 20;
export const EXTERNAL_URL_MAX_BYTES = 2048;
export const NOTIFICATIONS_PAGE_MAX = 100;
export const TASKS_PAGE_MAX = 200;
export const SYNC_PAGE_MAX = 200;
export const TASK_REFS_MAX = 20;

export const DEFAULT_SECTION_NAMES = [
  { name: "Backlog", kind: "todo" as const },
  { name: "To do", kind: "todo" as const },
  { name: "In progress", kind: "in_progress" as const },
  { name: "In review", kind: "in_progress" as const },
  { name: "Done", kind: "done" as const },
];
