# 13 — Project Management (chat-native, additive)

Status: **IMPLEMENTED v1 (PM0–PM1 scope as built; 2026-12-19)**. Normative for PM v1 and additive
to workspaces, rooms, messages, forum, documents, attachments, search, and realtime. Proto additions
(`ProjectService` + PM messages in `chat.proto`, `ProjectEvent`/`UserEvent` additions in `events.proto`)
are checked in with generated Go/TS bindings.

**As built (2026-12-19):** `migrations/0008_project_management.sql`; `internal/projects/**` implements
all PM RPCs (42 `ProjectService` RPCs + `SearchService.SearchTasks` = 43), RBAC/visibility, version
conflicts, `client_request_id` idempotency, ranks/rebalance, audit, links/attachments/sync/notifications;
`internal/search/tasks.go` `SearchTasks` BM25 (title 2×, Lindera Japanese); `internal/realtime`
`project:<id>` channels (≤50/session) with after-commit ordered publish; Centrifugo `project`
namespace active (binary Protobuf verified 9/9); PM rate-limit policies; `SendMessage.task_refs`.
Web: `/projects/` home + `?view=my` My Tasks, `/projects/[projectId]/` workspace
(board/list/timeline placeholder/activity views, filters/sort/search, task panel with title, Markdown
description, priority/due/single assignee/labels/section/checklist/watch/links/comments, project/member
settings, unread badges); pure core/data mock/remote adapters, realtime/bridge, project channel. Verified:
live API 155/155, attachments 14/14, `go test ./...` 49 tests/18 packages, web 37 test files / 296 tests
(`tsc`/eslint/preview build pass). Known gaps: web attachment flow does createUpload→completeUpload→bind
without presigned PUT bytes or download/preview; internal link opens a placeholder toast;
`CreateTaskFromMessage`/`ResolveTaskRefs` are wired in API/controller but not surfaced in chat message
UI; no share-to-room UI (`SendMessage.task_refs` backend exists); notification UI is unread badges only (no full inbox); settings member add uses user
id/@handle (no directory picker); retention/purge/account-deletion jobs (§8.4) and 30-day purge
sweeper are not implemented; `PM_ENABLED` defaults off in config (`deploy/compose.yaml` enables it).
Deferred v2 items stay per §2/§15: milestones/roadmap, subtasks/dependencies, automation, time tracking,
billing, Gantt, external integrations. Related: docs/01 §3–4, docs/02 §4/§7/§8, docs/03 §1–2/§5–6,
docs/04 §1.7/§2/§4, docs/05, docs/08, docs/09, docs/10 §3.13, docs/12 §1/§9, docs/14 §9. UI/visual spec:
`docs/04` + `design/project-management.md` (visual layouts, states, component specs; not duplicated here).

## 1. Positioning, goals, non-goals

**Positioning.** Lightweight project management that lives where the conversation already is. A
workspace member turns a message into a task, tracks it on a board with the people already in the
room, links it back to the document or discussion that produced it, and finds it in the same search
box. No second account, no separate workspace directory, no heavyweight process.

**Goals**

- **Chat-native.** Tasks reference messages, rooms, forum posts, and document rooms; creating a task
  from a message and sharing a task into a room are one action each. Project membership and visibility
  derive from the existing workspace/member model (docs/12, docs/02).
- **Fast and honest.** Board and task mutations ack after commit with low latency (§10 SLOs); no silent
  lost updates — optimistic concurrency (`base_version`), idempotent retries (`client_request_id`),
  and explicit conflict states (same contract as documents, docs/02 §4).
- **Trustworthy by default.** Workspace-scoped visibility, private projects, explicit roles, audit
  trail, no content in logs/metrics, permission-checked links and search. No cross-workspace or
  anonymous access.
- **Convergent realtime.** Per-project `seq` + `SyncProject` gap fill mirrors the room `room_seq` +
  `GetHistory` pattern; Centrifugo memory history is a convenience, Postgres is truth.
- **Lightweight footprint.** One new core module + Postgres tables + one new search projection on the
  existing stack (Go core, ConnectRPC, Centrifugo, Postgres/ParadeDB). No new service, queue, or
  process. Workspaces that never open Projects are unaffected.
- **Accessible and native-ready.** Keyboard-first board/list/task detail, WCAG AA, full parity between
  Qwik web and Rune (desktop + mobile) and between real backend and `VITE_CHAT_MODE=mock`.

**Non-goals (v1)**

- Replacing dedicated PM suites for portfolio, capacity, or financial planning.
- Real-time collaborative editing of task descriptions (Markdown description uses last-write-wins with
  `base_version`, like documents; comments are flat chronological).
- Process enforcement: no required approval gates, mandatory fields, or workflow state machines beyond
  section kinds (TODO / IN_PROGRESS / DONE).

## 2. Scope

| Tier | Included |
|---|---|
| **MVP — PM v1** | Workspace-scoped **projects** (`key`, name, description, visibility `WORKSPACE`/`PRIVATE`, archive/delete, members with roles `LEAD`/`EDITOR`/`VIEWER`, default sections). **Sections** (ordered board columns; kinds `TODO`/`IN_PROGRESS`/`DONE`; create/edit/move/delete). **Tasks** (title, Markdown description, single assignee, priority, date-only due date, labels, section + manual rank, watcher toggle, soft delete, completed state derived from section kind). **Checklist** items (≤50/task). **Flat comments** with Markdown, edit/delete tombstones, `@handle` mentions. **Attachments** via existing presigned upload pipeline (new purpose `TASK_ATTACHMENT`, ≤20/task). **Task links** to messages, document rooms, forum posts (permission-filtered titles) + external `https` URLs (no server-side fetch). **Board view**, **List view** (filters + sorts), **My Tasks** (across projects in active workspace), task detail panel/sheet. **Create task from message**, **link/unlink**, **share task to room** (`Message.task_refs`, resolved live). **Task search** (`SearchService.SearchTasks`, BM25 projection, visibility-filtered). **In-app notifications** (assigned, mentioned, commented on watched task, completed) + unread summary synced via `UserEvent`; notification inbox list. **Realtime** project events with gap sync. **RBAC**, audit events, rate limits, limits table (docs/10 §3.13), mock backend parity, feature flag rollout. |
| **Next phase — PM v2** | Saved/custom views + board swimlanes; multi-assignee; real subtasks (parent/child tasks) + dependencies (`blocks`/`blocked_by`); milestones + per-project roadmap; recurring tasks + templates; custom fields (select/date/number/text); calendar view; due-date reminders and email digests (scheduler + Mailer); native push for PM notifications; task unfurls in messages beyond a link card; CSV/Markdown import & export; bulk actions (multi-select move/label/assign/delete); project-level automation-lite rules (e.g. auto-archive tasks done > N days); public read-only share links. |
| **Explicitly deferred / out of scope** | Gantt/timeline with dependency scheduling and critical path; resource planning, workload, capacity, utilization; time tracking/timesheets/estimates; budgeting, invoicing, billing, paid seats; no-code automation builder / workflow engine; external integrations (GitHub/GitLab/Jira/Linear/Slack/Google Calendar, webhooks/API tokens for PM); forms/intake pipelines; goals/OKRs; portfolio/program management; guest/external collaborators; per-task ACLs; cross-workspace projects; real-time co-editing; comments nested threads; SSO-group-derived project roles (group sync deferred). Revisit only on measured demand. |

## 3. Domain model

All entities belong to one workspace (`workspace_id`); single-workspace v1 uses the existing
`'default'` workspace. IDs are server-generated UUIDv7 strings with type prefixes in logs/tests
(`prj_`, `sec_`, `tsk_`, `lbl_`, `chk_`, `cmt_`, `lnk_`, `ntf_`, `pma_`); wire fields are plain `string`.
All timestamps are UTC `timestamptz`; `due_date` is a calendar `date` (`YYYY-MM-DD`, no timezone — the
client renders overdue/due-soon against the viewer's local date; server has no due-date jobs in v1).

### 3.1 Project

- `id`, `workspace_id`, `key` (2–6 chars `[A-Z][A-Z0-9]*`, unique per workspace case-insensitively,
  immutable; e.g. `OPS`, `WEB`; auto-derived from name if omitted, disambiguated with digit suffix),
  `name` (1–80 code points), `description_markdown` (≤4,000 bytes), `visibility`
  (`WORKSPACE` = any workspace member can view; `PRIVATE` = explicit project members +
  workspace owners/admins only), `lead_id` (a project member with role `LEAD`), `status`
  (`ACTIVE`/`ARCHIVED`), `version`, `created_by`, `created_at`, `updated_at`, `archived_at`,
  `deleted_at`, `activity_seq` (monotonic per project, starts 0).
- Creation seeds five default sections: "Backlog" (`TODO`), "To do" (`TODO`), "In progress"
  (`IN_PROGRESS`), "In review" (`IN_PROGRESS`), "Done" (`DONE`) and makes the creator `LEAD` + watcher
  defaults apply per task. (Design brief `design/project-management.md` shows these five columns; kinds
  remain the only behavior-bearing attribute, so sections can be renamed/reordered/added within caps.)
- Archiving hides a project from default lists/My Tasks/search but keeps it readable at its route and
  writable only after unarchive; deleting soft-deletes (30-day purge, §8.4).
- `visibility` change takes effect on the next read/channel revalidation and publishes
  `PROJECT_UPDATED` + `UserEvent{ProjectAccessChanged}` for newly excluded members (§7.4).

### 3.2 Section

- `id`, `project_id`, `name` (1–48 code points), `kind` (`TODO` = 1, `IN_PROGRESS` = 2, `DONE` = 3),
  `rank` (fractional index, §5.1), `version`, timestamps.
- Every project keeps ≥1 section of each kind; max 20 sections; names unique per project
  case-insensitively. Deleting a section requires `target_section_id` when it contains tasks; tasks move
  to the target section in the same transaction (rank appended at end). A `DONE` section can only be
  deleted if another `DONE` section exists.
- A task's completion is derived from its section kind: moving into a `DONE` section sets
  `completed_at`, moving out clears it. `completed_at` is never client-writable.

### 3.3 Task

- `id`, `project_id`, `number` (monotonic per-project integer starting 1, allocated under the project
  advisory lock, immutable, never reused; displayed everywhere as `<project.key>-<number>`, e.g.
  `OPS-12`, matching `design/project-management.md`), `section_id`, `title` (1–200 code points,
  trimmed, NFC, no C0 controls), `description_markdown` (≤16,384 bytes; same sanitized Markdown renderer as docs/04 §1.7),
  `assignee_id` (nullable; one assignee in v1; must be a project member or, for `WORKSPACE` projects,
  a workspace member — assigning an implicit viewer does not change their role), `priority`
  (`NONE`=0, `LOW`=1, `MEDIUM`=2, `HIGH`=3, `URGENT`=4), `due_date` (nullable `date`, real calendar date 1970-01-01..2100-12-31), `created_by`,
  `completed_at` (nullable, derived), `rank`, `version`, timestamps, `deleted_at`.
- Labels: many-to-many with project-scoped `Label` (`id`, `project_id`, `name` 1–24 code points unique
  per project, `tone` closed enum: `neutral|accent|success|warning|danger` — rendered via design
  tokens, no raw hex; max 50 labels/project, max 5 labels/task; deleting a label removes its links).
- Checklist items: `id`, `task_id`, `text` (1–200 code points), `done`, `rank`, `version`, max 50/task
  (not searchable, no notifications, not activity events of their own — changes fold into
  `TASK_UPDATED`).
- Watchers: implicit on create (creator), on assignment (assignee), on commenting, on being mentioned;
  explicit `ToggleTaskWatch`. Watchers receive notifications per §7.5 and may view the project if
  otherwise visible; watching does not grant project access.
- Delete is soft (`deleted_at`): hidden from boards/lists/search/My Tasks; `TASK_DELETED` event and
  `project_activity` row retained; purged after 30 days (§8.4). No restore RPC in v1.

### 3.4 Comment

- `id`, `task_id`, `author_id`, `body_markdown` (1–4,000 bytes, sanitized Markdown), `created_at`,
  `edited_at`, `deleted_at`, `version`, `client_comment_id` (UUIDv7, unique per task+author for
  create idempotency). Flat chronological order; cursor pagination on `(created_at, id)`.
- Edit: author only. Delete: author, project `LEAD`, or workspace owner/admin (tombstone visible as
  "comment deleted"; moderator-style deletion recorded in `pm_audit`). Mentions `@handle` resolve
  against users with read access to the project; unknown/invisible handles stay literal text and never
  notify or reveal existence.

### 3.5 Attachment, link, relation to existing entities

- **Attachment**: uploaded with `AttachmentService.CreateUpload(purpose=TASK_ATTACHMENT, room_id unset)`
  → bound with `BindTaskAttachment({task_id, attachment_id})` (uploader-owned, READY, unbound or
  already bound to the same task; ≤20 per task, 25 MiB each using existing caps). Unbinding keeps the
  attachment row until the existing 24 h unused-attachment sweeper or explicit delete; bound
  attachments are exempt while bound and purged when the task/project is purged.
- **Task link**: `id`, `task_id`, `kind` (`MESSAGE`, `ROOM`, `DOCUMENT_ROOM`, `FORUM_POST`,
  `EXTERNAL_URL`), `ref_id` (nullable for URL), `url` (only `EXTERNAL_URL`; `https` scheme, ≤2,048
  bytes), `created_by`, `created_at`; unique `(task_id, kind, ref_id)` for non-URL kinds. `ROOM` links a
  room without a specific message (design "Link room"). Titles/snippets are **never stored** on the
  link: reads (`GetTask`) resolve each link live against the caller's permissions; inaccessible or
  deleted targets return `{kind, accessible:false}` with no title/snippet (no existence leak).
  External URLs display hostname + path only — core never fetches them (no SSRF/unfurl).
- **Message ↔ task**: `CreateTaskFromMessage({message_id, project_id, section_id?})` requires read
  access to the source message's room and edit access to the project; stores a `MESSAGE` link and
  defaults the title to the first 120 code points of message text (or attachment filename, or
  "Task from message"). **Share task to room**: `MessageService.SendMessage` accepts optional
  `task_refs[]` (≤5 task ids); core stores only ids and validates visibility at send time; readers
  resolve via `ResolveTaskRefs` (permission-filtered; lost access renders "Task unavailable", no stale
  snapshot). A task link never grants room/message/document/forum access.

### 3.6 Activity and notification

- **`project_activity`**: one row per committed project mutation, `(project_id, seq)` PK where `seq`
  is allocated in the same transaction by incrementing `projects.activity_seq`; payload is the same
  event shape published to Centrifugo (`ProjectEvent` minus transport fields) with full entity
  snapshots where applicable. `GetProject` returns the current `activity_seq`; clients detect gaps and
  call `SyncProject`. Retention: 180 days or project purge; when `after_seq` is older than the
  retained window, `SyncProject` returns `full_snapshot=true` + current project/sections/labels and the
  caller refetches tasks.
- **`notifications`** (generic, user-scoped, workspace-scoped): `id`, `user_id`, `workspace_id`,
  `kind` (`ASSIGNED`, `MENTIONED`, `COMMENTED`, `COMPLETED`, `PROJECT_ACCESS`), `project_id`, `task_id`,
  `comment_id` (nullable), `actor_id`, `created_at`, `read_at` (nullable), `version`. Created in the
  same transaction as the triggering mutation; never notify the actor about their own action; dedupe
  consecutive identical (kind, task, actor) within the same transaction. Unread count = index-only
  count on `(user_id, read_at)`.

## 4. Permissions (RBAC)

Effective permission = workspace role (docs/02/12: `owner`/`admin`/`member`) + project role
(`LEAD`/`EDITOR`/`VIEWER`) + project `visibility`. `owner`/`admin` act as implicit `LEAD` on every
project in their workspace (audited); workspace membership is always required. Private projects are
invisible (`not_found/project_not_found` — never `permission_denied`) to non-members and to implicit
viewers; a visible project with insufficient role returns `permission_denied`.

| Action | Required |
|---|---|
| View project/board/list/tasks/comments/activity, search tasks | `WORKSPACE` project: any workspace member; `PRIVATE`: project member or workspace owner/admin |
| Create project | any workspace member (becomes `LEAD`); feature flag enabled for workspace |
| Update project metadata, archive/unarchive, manage sections & labels | project `LEAD` or workspace owner/admin |
| Visibility change, delete project, delete project as moderation | project `LEAD` or workspace owner/admin (audited; UI requires typing project `key` to confirm delete) |
| Manage members / roles (`SetProjectMember`, `RemoveProjectMember`) | project `LEAD` or workspace owner/admin; cannot remove/demote the last `LEAD` unless workspace admin |
| Create/edit/move/delete tasks, checklist, bind/unbind attachments, add/remove links, comment on tasks | project `EDITOR`/`LEAD` |
| Edit own comment | author |
| Delete any comment | author, project `LEAD`, workspace owner/admin |
| Watch/unwatch task | any caller with view access (watch is personal, never grants access) |
| Read/update own notifications | always caller-owned (`user_id` never a parameter) |
| Read audit log | workspace owner/admin only (Settings, docs/04 §4) |

- Implicit viewers (workspace members on a `WORKSPACE` project without a membership row) can read,
  watch, and search, but cannot comment or mutate; UI shows "Join to edit". Self-join as `EDITOR` is
  allowed on `WORKSPACE` projects (`JoinProject`) to preserve chat-native low ceremony; `PRIVATE`
  requires a LEAD/admin invite (see open question §15-Q3).
  Removing a member from a `WORKSPACE` project demotes them to implicit viewer (no access removal);
  `PRIVATE` removal revokes read access.
- Permission checks are server-side only; clients receive effective permissions in
  `Project.caller_permissions` (bitmask/enum, derived, never stored) for UI affordances.

## 5. Data model, ordering, durability

### 5.1 Ordering / rank

- Board order within a section is a `rank text COLLATE "C"` fractional index (base-62 strings, ≤255
  bytes); sections also have a `rank`. New items append after the current last rank. `MoveTask` takes
  `target_section_id` + optional `after_task_id` (null = first) + `base_version`; `MoveSection` takes
  `after_section_id` (null = first) + `base_version`.
- Rank computation and all rank-changing writes for one project serialize on
  `pg_advisory_xact_lock(hashtext('pm:' || project_id))` inside the mutation transaction (short,
  index-only work; avoids rank races and deadlocks). If the anchor item vanished concurrently, return
  `aborted/conflict` (`retryable:true`); clients refetch via `ListTasks`/`SyncProject`. Rank strings
  that would exceed 255 bytes trigger a section-local rebalance (rewrite ranks 1024 apart) inside the
  same transaction; rebalance emits `TASK_MOVED` only for tasks whose visible order changed? **No** —
  rebalance rewrites `rank` without changing relative order and emits no extra events (clients order
  by event-applied relative positions or refetch on `aborted`; snapshots carry authoritative ranks).
- List view sorts by `due_date`, `priority`, `updated_at`, or `rank` are read-only orderings computed
  server-side (needs no rank change).

### 5.2 Schema (baseline DDL sketch, migration `0008_project_management.sql`)

```sql
projects(id text PK, workspace_id text NOT NULL, key text NOT NULL, name text NOT NULL,
         description_markdown text NOT NULL DEFAULT '', visibility smallint NOT NULL DEFAULT 1, -- 1 WORKSPACE, 2 PRIVATE
         lead_id text NOT NULL REFERENCES users, status smallint NOT NULL DEFAULT 1,          -- 1 ACTIVE, 2 ARCHIVED
         activity_seq bigint NOT NULL DEFAULT 0, version bigint NOT NULL DEFAULT 1,
         created_by text NOT NULL REFERENCES users, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
         archived_at timestamptz, deleted_at timestamptz);
CREATE UNIQUE INDEX projects_ws_key_uniq ON projects(workspace_id, lower(key)) WHERE deleted_at IS NULL;
CREATE INDEX projects_ws_active ON projects(workspace_id, updated_at DESC) WHERE deleted_at IS NULL;

project_members(project_id text REFERENCES projects, user_id text REFERENCES users,
                role smallint NOT NULL,              -- 1 VIEWER, 2 EDITOR, 3 LEAD
                joined_at timestamptz NOT NULL, PRIMARY KEY(project_id, user_id));

project_sections(id text PK, project_id text NOT NULL REFERENCES projects, name text NOT NULL,
                 kind smallint NOT NULL,             -- 1 TODO, 2 IN_PROGRESS, 3 DONE
                 rank text NOT NULL, version bigint NOT NULL DEFAULT 1,
                 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
CREATE UNIQUE INDEX project_sections_name_uniq ON project_sections(project_id, lower(name));
CREATE INDEX project_sections_order ON project_sections(project_id, rank);

project_labels(id text PK, project_id text NOT NULL REFERENCES projects, name text NOT NULL,
               tone smallint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL);
CREATE UNIQUE INDEX project_labels_name_uniq ON project_labels(project_id, lower(name));

project_tasks(id text PK, project_id text NOT NULL REFERENCES projects, section_id text NOT NULL REFERENCES project_sections,
              number bigint NOT NULL,                 -- per-project monotonic, display <project.key>-<number>
              title text NOT NULL, description_markdown text NOT NULL DEFAULT '',
              assignee_id text REFERENCES users, priority smallint NOT NULL DEFAULT 0,
              due_date date, rank text NOT NULL, completed_at timestamptz,
              version bigint NOT NULL DEFAULT 1, created_by text NOT NULL REFERENCES users,
              created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, deleted_at timestamptz);
CREATE UNIQUE INDEX project_tasks_number_uniq ON project_tasks(project_id, number);
CREATE INDEX project_tasks_board ON project_tasks(section_id, rank) WHERE deleted_at IS NULL;
CREATE INDEX project_tasks_project_updated ON project_tasks(project_id, updated_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX project_tasks_assignee ON project_tasks(assignee_id, completed_at) WHERE deleted_at IS NULL AND assignee_id IS NOT NULL;
CREATE INDEX project_tasks_due ON project_tasks(project_id, due_date) WHERE deleted_at IS NULL AND due_date IS NOT NULL;

project_task_labels(task_id text REFERENCES project_tasks ON DELETE CASCADE, label_id text REFERENCES project_labels ON DELETE CASCADE,
                    PRIMARY KEY(task_id, label_id));
project_task_watchers(task_id text REFERENCES project_tasks ON DELETE CASCADE, user_id text REFERENCES users,
                      created_at timestamptz NOT NULL, PRIMARY KEY(task_id, user_id));
project_checklist_items(id text PK, task_id text NOT NULL REFERENCES project_tasks ON DELETE CASCADE,
                        text text NOT NULL, done boolean NOT NULL DEFAULT false, rank text NOT NULL,
                        version bigint NOT NULL DEFAULT 1, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
CREATE INDEX project_checklist_task ON project_checklist_items(task_id, rank);

project_comments(id text PK, task_id text NOT NULL REFERENCES project_tasks ON DELETE CASCADE,
                 author_id text NOT NULL REFERENCES users, client_comment_id text NOT NULL,
                 body_markdown text NOT NULL, version bigint NOT NULL DEFAULT 1,
                 created_at timestamptz NOT NULL, edited_at timestamptz, deleted_at timestamptz,
                 UNIQUE(task_id, author_id, client_comment_id));
CREATE INDEX project_comments_task_time ON project_comments(task_id, created_at, id);

project_task_attachments(task_id text REFERENCES project_tasks ON DELETE CASCADE,
                         attachment_id text REFERENCES attachments, added_by text REFERENCES users,
                         created_at timestamptz NOT NULL, PRIMARY KEY(task_id, attachment_id));
project_task_links(id text PK, task_id text NOT NULL REFERENCES project_tasks ON DELETE CASCADE,
                   kind smallint NOT NULL,          -- 1 MESSAGE, 2 ROOM, 3 DOCUMENT_ROOM, 4 FORUM_POST, 5 EXTERNAL_URL
                   ref_id text, url text, created_by text NOT NULL REFERENCES users, created_at timestamptz NOT NULL);
CREATE UNIQUE INDEX project_task_links_ref_uniq ON project_task_links(task_id, kind, ref_id) WHERE ref_id IS NOT NULL;

project_activity(project_id text NOT NULL REFERENCES projects, seq bigint NOT NULL,
                 actor_id text REFERENCES users, event_type smallint NOT NULL,
                 task_id text, comment_id text, payload jsonb NOT NULL, created_at timestamptz NOT NULL,
                 PRIMARY KEY(project_id, seq));
CREATE INDEX project_activity_time ON project_activity(project_id, created_at);

notifications(id text PK, user_id text NOT NULL REFERENCES users, workspace_id text NOT NULL,
              kind smallint NOT NULL, project_id text REFERENCES projects, task_id text, comment_id text,
              actor_id text REFERENCES users, created_at timestamptz NOT NULL, read_at timestamptz,
              version bigint NOT NULL DEFAULT 1);
CREATE INDEX notifications_unread ON notifications(user_id, read_at, created_at DESC);
CREATE INDEX notifications_ws ON notifications(user_id, workspace_id, created_at DESC);

pm_audit(id bigserial PK, workspace_id text NOT NULL, project_id text, actor_id text REFERENCES users,
         event text NOT NULL, target_type text, target_id text, ip_prefix inet, created_at timestamptz NOT NULL);
CREATE INDEX pm_audit_ws_time ON pm_audit(workspace_id, created_at DESC);

pm_idempotency(user_id text NOT NULL, key text NOT NULL, rpc text NOT NULL, request_hash bytea NOT NULL,
               response bytea NOT NULL, created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
               PRIMARY KEY(user_id, key));
```

- `attachments.purpose` gains `5 = TASK_ATTACHMENT` (room_id NULL); `messages` gains optional
  `task_ref_ids text[]` (or join table `message_task_refs(message_id, task_id)` — choose join table to
  keep message rows narrow and resolve live; purge refs with message/task).
- Attachments metadata + existing `attachments` table row is authoritative; binding does not copy bytes.
- Users referenced by tasks/comments/audit use FK `REFERENCES users`; account deletion (§8.4)
  anonymizes via existing account-deletion path (replace author/assignee references with null/anonymous
  tombstone as specified in docs/03 §6) — no dangling FKs.

### 5.3 Search projection

- **`search_tasks`** table in Postgres, trigger-synced in the same transaction as `project_tasks`
  writes (same pattern as `search_messages`, docs/03 §1/§2): rows hold `(task_id PK, project_id,
  workspace_id, visibility, title, description_markdown, label_names text[], updated_at)`; the
  trigger fires on INSERT / UPDATE of title, description, deleted_at, project_id / DELETE (not on
  checklist/rank/comment mutations). ParadeDB `pg_search` BM25 index with Lindera/IPADIC Japanese
  tokenization (`title` weighted above `description_markdown`). Rebuild command included with the
  existing search rebuild tooling; async WAL/outbox indexer is the scale-out path.
- `SearchService.SearchTasks({query, workspace_id?, project_id?, limit, cursor})` filters in SQL by
  caller visibility (`WORKSPACE` project in caller's workspace OR project member OR workspace
  owner/admin), `deleted_at IS NULL`, project `ACTIVE` unless `project_id` is given and caller can view
  an archived project. Comments, checklist items, and labels of inaccessible projects are excluded.
  Same query/limit/cursor contract as `SearchMessages` (docs/10 §3.12), `workspace_id` optional,
  `project_id` narrows to a visible project.

### 5.4 Concurrency, idempotency, realtime ordering

- **Optimistic concurrency:** every client-mutable entity (`project`, `section`, `task`,
  `checklist item`, `comment`, `notification` read state via `MarkNotificationsRead` ids) carries
  `version bigint` starting at 1, incremented on every committed mutation. Mutating RPCs require
  `base_version`; mismatch → `failed_precondition/version_conflict` with
  `ErrorInfo{current_revision: <current version>, retryable:false}`. Clients keep the draft/optimistic
  state and surface a calm conflict banner with "reload latest" (same pattern as documents,
  docs/02 §4); no silent overwrite.
- **Idempotency:** all PM writes take required `client_request_id` (1–64 chars `[A-Za-z0-9_-]`,
  UUIDv7 recommended, scoped per user); stored in `pm_idempotency` for 24 h (purged by sweeper) with
  RPC name + hash of canonical request. Same key + same request → stored response (no new event/seq);
  same key + different request while unexpired → `already_exists/idempotency_key_reuse`. Creates also
  accept optional `client_task_id`/`client_comment_id` unique per scope for natural replay (same id +
  same payload returns existing entity; different payload → `already_exists/idempotency_key_reuse`).
- **Ordering:** within a project all mutations allocate `activity_seq` under the project advisory lock
  (or row update on `projects.activity_seq`) in commit order; a transaction writes the entity change,
  `project_activity` row, notifications, and `pm_audit` (when applicable) atomically. Events are
  published **after commit** (async, never blocks ack) in `activity_seq` order; publish is at-most-once
  best effort like room events. Gap detection: client tracks `last_seq` per project from
  `GetProject`/`ListProjects`/`SyncProject`; event `seq == last_seq+1` applies, `seq > last_seq+1`
  buffers and calls `SyncProject(after_seq=last_seq, limit≤200)` iterating until contiguous; duplicate
  or older `seq ≤ last_seq` ignored. Reconnect/foreground triggers `SyncProject` for all cached
  visible projects (metadata-only, no room catch-up dependency).
- **Store truth / durability:** Postgres is authoritative for all PM entities, activity, notifications,
  and audit. PM writes do **not** append to the room message WAL/log and do not consume `room_seq`
  (metadata-class writes, like documents/emoji metadata); ack occurs after Postgres commit
  (`synchronous_commit=on`, existing DB contract). Centrifugo/Kvrocks hold no PM truth. Crash after
  commit before publish → clients recover via `SyncProject` gap; crash before commit → no ack, retry
  with same `client_request_id` is safe.

## 6. API surface (ConnectRPC additions, package `chat.v1`)

Proto file additions (`proto/chat/v1/chat.proto`, `events.proto`; exact field numbers assigned at PM0
with `buf breaking` clean — all additive):

`service ProjectService` (all unary, auth required, protobuf binary over the same persistent channel):

- **Projects:** `CreateProject({client_request_id, workspace_id, name, key?, description_markdown?,
  visibility?}) → Project`; `GetProject({project_id}) → ProjectView` (project, caller_permissions,
  sections, labels, members summary, activity_seq, unread_notification count optional);
  `ListProjects({workspace_id, include_archived?, cursor?, limit?}) → ListProjectsResponse`;
  `UpdateProject({project_id, base_version, client_request_id, name?, description_markdown?,
  visibility?, lead_id?}) → Project`; `ArchiveProject`/`UnarchiveProject({project_id, base_version,
  client_request_id}) → Project`; `DeleteProject({project_id, base_version, client_request_id,
  confirm_key}) → {}`; `JoinProject({project_id, client_request_id}) → ProjectMember` (self-join as
  `EDITOR` on `WORKSPACE` projects only); `ListProjectMembers({project_id}) → …`;
  `SetProjectMember({project_id, user_id, role, client_request_id}) → ProjectMember`;
  `RemoveProjectMember({project_id, user_id, client_request_id}) → {}`.
- **Sections & labels:** `CreateSection({project_id, name, kind, after_section_id?,
  client_request_id}) → ProjectSection`; `UpdateSection({section_id, base_version,
  client_request_id, name?, kind?}) → ProjectSection`; `MoveSection({section_id, base_version,
  client_request_id, after_section_id?}) → ProjectSection`; `DeleteSection({section_id,
  base_version, client_request_id, target_section_id?}) → {}`; `CreateLabel({project_id, name, tone,
  client_request_id}) → Label`; `UpdateLabel({label_id, base_version, client_request_id, name?,
  tone?}) → Label`; `DeleteLabel({label_id, client_request_id}) → {}`.
- **Tasks:** `CreateTask({client_request_id, client_task_id?, project_id, section_id?, title,
  description_markdown?, assignee_id?, priority?, due_date?, label_ids[]}) → Task`;
  `GetTask({task_id}) → TaskDetail` (task, labels, checklist, links resolved, attachments metadata,
  watcher state, caller_permissions, comment_count); `ListTasks({project_id, section_id?,
  assignee_id?, label_id?, priority?, status? (OPEN|COMPLETED|ALL), due_before?,
  due_after?, sort? (BOARD|DUE|PRIORITY|UPDATED), cursor?, limit?}) → ListTasksResponse`;
  `ListMyTasks({workspace_id?, status?, cursor?, limit?}) → ListMyTasksResponse` (assigned to caller;
  watched tasks filter v2); `UpdateTask({task_id, base_version, client_request_id, title?,
  description_markdown?, assignee_id?, clear_assignee?, priority?, due_date?, clear_due_date?,
  label_ids?}) → Task` (proto3 `optional` fields; explicit clear booleans or wrapper types);
  `MoveTask({task_id, base_version, client_request_id, target_section_id, after_task_id?}) → Task`;
  `DeleteTask({task_id, base_version, client_request_id}) → {}` (already deleted → success tombstone);
  `ToggleTaskWatch({task_id, watching, client_request_id}) → TaskWatchState`.
- **Checklist/comments/attachments/links:** `AddChecklistItem({task_id, text, client_request_id}) →
  ChecklistItem`; `UpdateChecklistItem({item_id, base_version, client_request_id, text?, done?}) →
  ChecklistItem`; `DeleteChecklistItem({item_id, base_version, client_request_id}) → {}`;
  `ListTaskComments({task_id, cursor?, limit?}) → ListTaskCommentsResponse`;
  `CreateTaskComment({task_id, body_markdown, client_comment_id, client_request_id}) → TaskComment`;
  `UpdateTaskComment({comment_id, base_version, client_request_id, body_markdown}) → TaskComment`;
  `DeleteTaskComment({comment_id, base_version, client_request_id}) → TaskComment`;
  `BindTaskAttachment({task_id, attachment_id, client_request_id}) → TaskAttachment`;
  `UnbindTaskAttachment({task_id, attachment_id, client_request_id}) → {}`;
  `AddTaskLink({task_id, kind, ref_id?, url?, client_request_id}) → TaskLink`;
  `RemoveTaskLink({link_id, client_request_id}) → {}`.
- **Chat-native & sync:** `CreateTaskFromMessage({message_id, project_id, section_id?,
  client_request_id, client_task_id?}) → Task`; `ResolveTaskRefs({task_ids[]}) → TaskRefResult[]`
  (≤20; each visible task summary or `{task_id, accessible:false}`); `ShareTaskToRoom` is not a new
  RPC — clients call `MessageService.SendMessage` with optional `task_refs[]` (≤5, new field);
  `SyncProject({project_id, after_seq, limit?}) → SyncProjectResponse{events[], next_seq, has_more,
  full_snapshot, snapshot?}` (snapshot = project + sections + labels when window compacted; then
  clients call `ListTasks`).
- **Notifications:** `ListNotifications({workspace_id?, unread_only?, cursor?, limit?}) →
  ListNotificationsResponse{notifications[], unread_count, next_cursor}`;
  `MarkNotificationsRead({ids[]?, all?, through_created_at?}) → NotificationsSummary{unread_count}`
  (marked entities sync to other devices via `UserEvent`).

`SearchService` addition: `SearchTasks(SearchTasksRequest) → SearchTasksResponse` (§5.3).
`events.proto` additions:

- New channel convention `project:<project_id>` (authorized by core against project view access;
  included in the same session connection/subscription caps; max 50 project channels per session in
  addition to the 200 room-channel cap, max 4 connections/session unchanged).
- `ProjectEvent {version=1, project_id, seq, type, sent_at_ms, oneof payload {Project project,
  ProjectSection section, Label label, Task task, TaskComment comment, TaskDeleted task_deleted,
  SectionDeleted section_deleted, LabelDeleted label_deleted}}` with `ProjectEventType`:
  `PROJECT_UPDATED`, `PROJECT_DELETED`, `SECTION_CREATED`/`UPDATED`/`DELETED`,
  `LABEL_CREATED`/`UPDATED`/`DELETED`, `TASK_CREATED`/`UPDATED`/`MOVED`/`DELETED`,
  `COMMENT_CREATED`/`UPDATED`/`DELETED`. Every event carries the full `Task`/`TaskComment` snapshot
  and its `project_activity.seq`.
- `UserEvent` payload additions (published on `user:<user_id>`, existing versioned oneof):
  `NotificationSummary{unread_count, latest_notification?}` (coalesced on create/mark-read across
  devices) and `ProjectAccessChanged{project_id, workspace_id, access (GRANTED|REVOKED), reason
  (VISIBILITY|MEMBERSHIP|PROJECT_DELETED)}` (clients drop or refetch cached project and re-authorize
  channel subscriptions).
- `Message` gains `repeated string task_ref_ids` (≤5, additive field); message reads/history include
  ids only, clients resolve titles via `ResolveTaskRefs` with `GetTask`/list batch semantics.

Validation, limits, error reasons: docs/10 §3.13. Non-PM RPC contracts (rooms, forum, documents,
search messages, attachments) are unchanged except additive `purpose=5` and `task_refs`.

## 7. Realtime, notifications, activity UX contracts

### 7.1 Subscription and sync

- Client subscribes to `project:<project_id>` only for projects it can view; core authorizes via the
  shared membership/permission resolver on subscribe and on membership/visibility version change
  (same ≤60 s revalidation + server-API disconnect mechanism as rooms).
- On subscribe success or reconnect/foreground: call `GetProject` (gets `activity_seq`) and, if local
  cache exists, `SyncProject(after_seq=last_seq)`; apply deterministic events ordered by `seq`; on
  `full_snapshot=true`, replace project/sections/labels and refetch tasks.
- Mutations in one project are totally ordered by `activity_seq`; cross-project order is unspecified.
  Events carry full entity snapshots with `version`; clients ignore payloads whose entity `version` is
  ≤ the cached version (idempotent/duplicate delivery) in addition to `seq` handling.
- Notification summary on `user:<user_id>` is a coalesced snapshot (`unread_count`), same cross-device
  semantics as read-state user events; clients also refresh via `ListNotifications` on open/foreground.

### 7.2 Offline / optimistic behavior

- Board drags and task field edits apply optimistically; mutation carries `base_version`. On
  `failed_precondition/version_conflict` roll back the optimistic state, keep the user's draft where
  safe, show conflict notice + "Show latest", and refetch the task/section. On transport failure, queue
  the pending mutation locally with its `client_request_id` and replay on reconnect/foreground (one
  pending mutation per entity; later edits coalesce/abort with a visible notice, never silently drop).
- No offline creation of projects/sections/labels in v1 (requires server authorization/key assignment);
  task/comment creation offline is queued with optimistic temp id and reconciled by `client_task_id`/
  `client_comment_id`.

### 7.3 Notifications (in-app v1)

- Created for: assignment (`ASSIGNED`), mention in description/comment (`MENTIONED`), new comment on a
  watched task (`COMMENTED`; watcher auto-added on comment), task moved into a `DONE` section
  (`COMPLETED`, to watchers + assignee + creator, excluding actor), access granted/revoked
  (`PROJECT_ACCESS`).
- Grouping: one notification per triggering mutation per recipient; repeated identical events within
  one transaction collapse. Unread state is per-user across devices; inbox list grouped by day;
  clicking marks read and navigates to the task (`GetTask`); stale/unavailable targets render "Task
  unavailable" and mark read. No email/push/due-date digests in v1 (v2; the design brief's
  due-today/overdue daily digest is deferred with reminders); no notification for checklist ticks,
  rank reorders, label/section edits, or watcher self-changes.
- App badge/sidebar counts derive from `NotificationSummary.unread_count`; per-project unread dot
  derived from local unread notifications for that project.

## 8. Durability, degraded modes, retention, privacy

### 8.1 Delivery guarantees

| Path | Guarantee |
|---|---|
| PM write ack | committed in Postgres (`synchronous_commit=on`); durable across core crash; retries safe via `client_request_id` |
| Realtime `ProjectEvent` | at-most-once publish after commit; missed/duplicate events reconciled by `activity_seq` gap + `SyncProject` |
| Task/comment read | linearizable read from Postgres (same transaction/connection semantics as other metadata reads) |
| Notification delivery | at-least-once persistence in `notifications` (transactional with trigger); unread summary event best-effort, `ListNotifications` is truth |
| Search results | derived projection; trigger-synced in the same transaction in single-node v1 (write fails if projection write fails, same trade-off as messages); rebuildable |

### 8.2 Failure modes

| Failure | Behavior |
|---|---|
| Postgres/ParadeDB down/unreachable | All PM reads/writes fail `unavailable/storage_unavailable`; clients keep cached read-only board + queued mutations; no silent success |
| Centrifugo down | PM writes/reads succeed; live events/summary lost; clients `SyncProject` + refresh notifications on reconnect |
| Core restart | Clients reconnect, re-authorize project channels, `SyncProject` from last `seq`; no acked mutation lost |
| Membership/visibility change | Event + `ProjectAccessChanged`; removed private-project members lose channel auth on next revalidation (≤60 s) and immediately on event; cached private data purged client-side |
| Search trigger failure | Task mutation transaction aborts with storage error (v1 single-node consistency); search reads unavailable; rebuild restores projection |
| Account deletion | Tasks assigned to deleted user become unassigned; authored comments/activity display anonymous tombstone; notifications to/from user purged; audit retains anonymized actor reference per docs/12 §9 |
| Workspace deletion | Cascades all projects/tasks/comments/links/notifications/audit for that workspace (soft-delete window then purge) |

### 8.3 Privacy and security notes

- Task/comment content is user content: never logged, never metric labels, never included in error
  messages; structured logs carry ids + event type + request id only.
- Markdown rendering sanitized exactly as docs/04 §1.7 (no raw HTML, safe link rels); URLs external only
  `https`, core never fetches.
- `pm_audit` (workspace-scoped, 90-day retention like `auth_audit`, readable by workspace
  owner/admin): `project_created`, `project_deleted`, `project_visibility_changed`,
  `project_archived`/`unarchived`, `member_added`/`member_role_changed`/`member_removed`,
  `task_deleted`, `comment_deleted_by_moderator`, `audit fields`: id, workspace_id, project_id,
  actor_id, event, target_type/id, ip_prefix, created_at; no task text/comment bodies.
- Attachment visibility follows task/project; binding validates caller can edit task and owns a READY
  attachment; existing presigned GET URLs remain bearer-until-expiry (15 min) — documented same as
  message attachments; no public task/project listing.
- Rate limits (docs/10 §3.13): per-user buckets in Kvrocks (+ in-process fallback) for project
  creation, task/comment/link/attachment mutations, notification mark-read; search shares existing
  search buckets.

### 8.4 Retention & deletion

- Soft-deleted tasks: hidden immediately from all reads/search/events; purged 30 days later by core
  sweeper together with checklist, comments, links, attachments binding (unbound → existing 24 h
  unused sweeper), notifications, and search rows; audit row remains.
- Soft-deleted projects: hidden immediately; purged 30 days later cascading all dependent rows,
  attachments, search rows, notifications, activity; audit rows retained per retention.
- `project_activity` retained 180 days (older window triggers full snapshot resync), `pm_audit` 90
  days, `notifications` 90 days after read (or 180 days unread), `pm_idempotency` 24 h.
- Account deletion hooks (docs/03 §6, docs/08 §6, docs/12 §9): anonymize user references in PM tables
  and audit, unassign tasks, delete personal notifications/watchers; data export is deferred to v2
  (open question §15-Q9).

## 9. Clients and design integration (pointer only)

Visual/component/layout specs are owned by `design/project-management.md` (PM0 deliverable) and
docs/04 §2/§4; this doc fixes behavior, not pixels:

- **Surfaces:** workspace sidebar "Projects" entry + project list/create dialog; project page with
  Board (default; columns from sections; drag + keyboard move menu; inline add-task composer per
  column) and List (table: title, section/status, assignee, priority, due date, labels; filters for
  assignee/label/priority/status/due window; sorts) tabs, filters, project settings/members (dialog or
  settings page per docs/04), Activity tab; task detail panel on desktop / sheet on mobile with
  title, description Markdown editor (shared editor, docs/04 §1.7), checklist, assignee, priority,
  due date, labels, links, attachments, watchers, comments, activity/history; My Tasks view; global
  task search results integrated in the existing search surface; notification inbox + badges.
- **States:** loading skeleton, empty project (seeded sections), offline read-only + queued badge,
  version conflict banner, permission-denied/not-found calm states, no-results search, upload
  failed/retry (reuses attachment patterns), archived project banner.
- **Accessibility/keyboard:** WCAG AA contrast via tokens; focus rings; full keyboard task move
  (section + position), tab order, ARIA live announcements for moves/creates/conflicts, 44pt/48dp
  touch targets, reduced-motion respected; no raw colors/sizes.
- **Mock backend parity:** `VITE_CHAT_MODE=mock` implements the same PM RPC/error/idempotency/version/
  event contracts deterministically in `src/data/**` (PM fixture workspace, localStorage namespace
  versioned, simulated latency, optimistic conflict paths) so web tests/preview run network-free.
- **Icons/copy:** terminology fixed: "Project", "Board", "List", "Task", "Section", "Label",
  "Checklist", "My Tasks", "Activity"; error copy calm/actionable (docs/10 §4). Emoji/sticker reuse
  not required; mention autocomplete reuses workspace member directory limited to project viewers.
- **Chat-native entry points (design brief §3.2):** quick-add shortcut (`C` / "New task" / column `+`),
  create-task-from-message prefilled with quoted message + source link, and the composer `/task`
  inline chip flow (PM2) — the client handles `/task` locally (no server-side slash parser): it creates
  the task via `CreateTask` (optionally linked to the message via `CreateTaskFromMessage`) and sends a
  normal room message carrying `task_refs=[task_id]` so the room sees the task chip.
- **Reconciliation with `design/project-management.md`:** docs/13 is normative for contracts/scope;
  the design brief maps 1:1 as follows — its statuses are default sections (Backlog/To do = `TODO`,
  In progress/In review = `IN_PROGRESS`, Done = `DONE`), its `client_mutation_id` = `client_request_id`,
  `expected_version` = `base_version`, `position` = server-computed `rank` with `MoveTask` taking
  `after_task_id`, task label `PROJ-12` = `<project.key>-<task.number>`, its `TASK_EVENT` = `ProjectEvent`
  (events also carry `seq`; apply ordered by `activity_seq` and ignore stale entity `version` ≤ cached).
  Design affordances for items scoped v2/deferred (Milestones, Timeline, due-date digest) render as
  disabled/"coming later" placeholders or are hidden behind the feature flag in PM v1. Design brief §3.5
  "Subtasks" UI maps to v1 **checklist items** (real parent/child subtasks are v2).
- **Docs 06/07/11 cross-reference:** the ER diagram (docs/06 §12), tech-choice shorthand (docs/07
  "Project management"), and frontend module plan (docs/11 §8) are design-first companions using
  illustrative names/fields (`MILESTONES`, `TASK_LABELS`, `parent_task_id`, string `status`, milestone
  grouping). For implementation, the normative schema/enums/scope are docs/03 + docs/13 §2/§5:
  `projects`, `project_members`, `project_sections` (kinds drive completion), `project_tasks`,
  `project_labels`, `project_task_labels`, `project_checklist_items`, `project_comments`,
  `project_task_attachments`, `project_task_links`, `project_activity`, `notifications`,
  `pm_audit`, `pm_idempotency`. Milestones/real subtasks are v2 (docs/13 §2); PM0 reconciles the
  diagram/choice wording to these names before implementation begins.

## 10. Telemetry, metrics, SLOs

Additive v1 targets (measured server-side unless noted; docs/08 §2.3 gains PM rows):

| SLI | Target | Measurement |
|---|---|---|
| Task/project/section/label/comment write ack (local NVMe, single node) | p50 ≤ 15 ms, p99 ≤ 100 ms | RPC histograms |
| GetProject / ListTasks / GetTask read | p99 ≤ 100 ms (≤500 tasks/project board, 20 sections) | RPC histograms |
| Board load (client + server, 500 tasks) | p95 ≤ 300 ms | opt-in client telemetry + server timings |
| Project event delivery (commit → live subscriber) | p99 ≤ 1 s | synthetic probe |
| PM write availability | ≥ 99.5% monthly | RPC non-error counter |
| Conflict honesty | 100% stale `base_version` rejected with `version_conflict`; 0 silent overwrites | contract/integration tests + conflict counter |
| Losing an acked PM mutation | 0 (RPO 0 acked under Postgres durability) | chaos tests |
| Search task query | p95 ≤ 300 ms (5 s budget cap like SearchMessages) | histogram |
| Notification unread convergence across devices | p99 ≤ 2 s online | synthetic/e2e probe |
| Sync gap recovery | p99 ≤ 1 s for ≤200-event gap | probe + counter |

- Metrics: RPC counters/histograms by method/code/reason (no project/user/task ids as labels),
  `pm_events_published_total`, `pm_publish_failures_total`, `pm_sync_gap_total`,
  `pm_sync_full_snapshot_total`, `pm_notifications_created_total`, `pm_search_sync_errors_total`,
  `pm_rank_rebalance_total`, `pm_idempotent_replay_total`; client opt-in telemetry: board render time,
  conflict rate, offline queue depth, sync duration (no content/ids).
- Alerts: PM publish failure spikes, sync gap anomalies, search projection errors, Postgres error
  budget burn, notification backlog, rank rebalance storms, limit-ladder saturation.
- Dashboards: PM latency/error panel, board/list perf panel, realtime delivery panel, inbox/unread
  panel, search projection panel.

## 11. Delivery plan, migration, rollout

Indicative phases (exit criteria are normative; durations not committed):

**As built (2026-12-19):** PM0 and PM1 backend complete (all 43 PM RPCs = 42 `ProjectService` + `SearchTasks`, see status note above). PM2 realtime (`project:<id>` binary Protobuf delivery verified 9/9), notifications API + `user:<id>` `NotificationSummary`, and the PM1-scope web UI are implemented; the full Web UI items listed under PM2/PM3 below (timeline, full notification inbox, message task actions/share picker, audit UI, virtualized-performance polish) and retention jobs remain open as noted in the status header.

| Phase | Scope | Exit criteria |
|---|---|---|
| **PM0 — contract + design** | Add proto messages/RPCs/events per §6; draft migration `0008_project_management.sql`; this doc + `design/project-management.md` + docs/04 product section; finalize `docs/10 §3.13` reason table. | `buf lint`/`buf breaking` clean; proto messages reviewed; open questions §15 resolved or explicitly defaulted; design spec merged. |
| **PM1 — core data + RPCs** | Migrations, Bun store layer, visibility/permission resolver, sections/labels/tasks/checklist/comments/links/attachments, optimistic concurrency + `pm_idempotency`, activity log, notifications table, `search_tasks` trigger + rebuild, `SearchService.SearchTasks`, unit/integration tests. | All §6 RPCs implemented against real Postgres+ParadeDB; RBAC matrix tests pass (0 private-project leaks across get/list/search/sync/links); version/idempotency/rank invariants; activity_seq contiguous; search sync insert/update/delete/rebuild; boundary tests per docs/10 §3.13. |
| **PM2 — realtime + notifications + web** | `project:<id>` channel auth/publish, `ProjectEvent` + `UserEvent` additions, `SyncProject` gap/compaction handling, notification creation/summary/inbox, web board/list/task detail/My Tasks/project settings/notifications, mock backend parity, docs/04 implementation. | 2+ clients converge under dropped publish, core restart, Centrifugo restart, membership revoke; gap fill + full snapshot; unread sync across devices; Playwright flows + a11y/keyboard checks; mock-mode network-free tests; board perf budget measured. |
| **PM3 — chat-native glue + hardening** | Create-from-message, task links resolution, `Message.task_refs` + `ResolveTaskRefs`, share task to room, search UI integration, audit UI for workspace admins, perf/load/chaos/limit-ladder runs, runbook + feature-flag rollout docs, deletion/anonymization sweeper tests. | Acceptance criteria §13 all pass; SLO measurements recorded; deletion/purge/account-deletion tests pass; flag rollout + rollback drill documented; docs 01–13 consistent. |

**Migration / rollout**

- Single additive migration `0008_project_management.sql` (tables + indexes + triggers + `attachments`
  purpose check extension + message refs join table); zero backfill, no touch to existing room
  messages/WAL/forum/documents. Safe on a live single-node deployment during the documented
  maintenance/upgrade window (migration runs before core serves, docs/01 §5).
- Feature flag: core `PM_ENABLED` (default off in `internal/config`; enabled in `deploy/compose.yaml`) gates
  `ProjectService` RPCs (`unimplemented/feature_disabled`) and Centrifugo project-channel auth;
  clients hide Projects entry points unless server capability advertises PM (new field on
  `GetMe`/workspace response or config endpoint — assigned PM0). Rollout: internal/demo workspace →
  opt-in workspaces → all workspaces.
- Rollback: disable flag (UI/entry points hidden, existing data retained and restorable by
  re-enabling); schema is forward-only and non-destructive on rollback. No down migration dropping
  tables; destructive removal only via a later explicit maintenance migration after retention window.

## 12. Testing strategy (extends docs/09)

| Layer | Coverage |
|---|---|
| Unit (fakes) | validation/limits, RBAC matrix, visibility resolver, rank generation/rebalance, completion derivation from section kind, watcher/notification fan-out rules, mention parsing, link resolution filtering, version/idempotency replay + key-reuse, cursor paging math |
| Contract / proto | buf lint/breaking; generated TS/Rust consistency; error table rows (docs/10 §3.13) asserted code+reason+ErrorInfo; unknown proto fields tolerated; golden fixtures for ProjectEvent/UserEvent decoding |
| Integration (real Postgres+ParadeDB, no mocks) | migrations forward + rebuild; unique indexes (key/label/section names partial); cascade + 30-day purge sweeper; concurrent moves/two-client version conflict; `pg_advisory_xact_lock` serialization; idempotency replay/conflict (24 h expiry); `activity_seq` gapless under concurrent commits; notifications transactional with trigger; RBAC SQL visibility incl. private projects in List/Get/Search/Sync/ResolveTaskRefs (no leaks); trigger-synced `search_tasks` on create/edit/delete/restore-rebuild; account deletion anonymization; audit rows |
| E2E black-box (Go harness + Centrifugo) | happy flows across 2 clients; drop publish → gap → `SyncProject`; core kill/restart after acked mutation; Centrifugo restart; member removed from private project → channel auth revoke ≤60 s + `ProjectAccessChanged`; notification summary read sync across sessions; message→task→share to room; attachment bind/unbind; conflict + retry with same `client_request_id`; limits ladder; mock vs real contract parity |
| Perf/load | 500-task board (20 sections) load; 10k-task project list/filter/pagination; 50 concurrent editors moving/updating tasks in one project; 100 subscribers on one project channel with fan-out latency; search query latency; write p99 vs SLO; rebalance trigger test |
| Web | Node tests for PM core/data/mock (state machine, optimistic rollback, queue replay, conflict, API mapping), Playwright board/list/detail/drag + keyboard move + a11y smoke, typecheck/lint/build gates, mock network-free assertions |
| Chaos / limit ladder | Postgres stop during writes (no fake ack), publish blackhole, activity compaction → full snapshot, rate-limit boundaries, oversized payloads/checklists/labels/sections/links |

## 13. Acceptance criteria (PM v1)

1. Projects: create (five seeded sections, creator LEAD, key rules, per-project task numbers like `OPS-12`), list/get/update, archive/unarchive,
   soft delete with confirm key, workspace/private visibility, join-on-open, member/role management,
   last-LEAD protection; all RBAC rows §4 verified by automated matrix tests.
2. Sections/labels: CRUD, reorder, kind changes updating completion state, delete-with-move, limits.
3. Tasks: CRUD, move with authoritative rank/order, single assignee, priority, due date, labels,
   checklist, watcher, soft delete; stale `base_version` always rejected with `version_conflict`;
   retries with same `client_request_id` never duplicate effects/events.
4. Comments/attachments/links: flat comments with edit/delete tombstones + mentions; attachment
   upload/bind/unbind through existing presigned flow; message/document-room/forum-post links resolve
   by caller permission and hide inaccessible targets; external URLs validated `https`, never fetched.
5. Chat-native: create task from message (source link stored), share task to room via `task_refs`,
   `ResolveTaskRefs` hides inaccessible tasks; task links never grant access.
6. Realtime: `project:<id>` events deliver in `activity_seq` order; dropped events/restarts converge
   via `SyncProject`; membership/visibility changes revoke channel access and purge client cache;
   notification summary syncs unread counts across devices.
7. Search: `SearchTasks` BM25 results with visibility filtering, pagination/cursor, deleted/archived
   exclusion, trigger sync + rebuild command verified.
8. Clients: Qwik web board/list/task detail/My Tasks/notifications implemented per
   `design/project-management.md` and docs/04; mock mode parity with deterministic fixtures and no
   network calls; keyboard/a11y paths verified; Rune parity contract updated in docs/04/11 by owner.
9. Non-functional: §10 SLOs measured on reference hardware and recorded; limits/errors match docs/10
   §3.13 with boundary tests; logs/metrics contain no task/comment content.
10. Durability/privacy: acked mutations survive core kill -9; deletion/retention/account deletion/
    audit behaviors verified; feature flag rollout + rollback exercised; docs 01–13 + proto consistent.

## 14. Risks

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| P1 | Scope creep toward full PM suite (Jira/Linear parity pressure) | Timeline slips, bloat contradicts lightweight positioning | §2 MVP/deferred list is normative; new requests go to v2/deferred; reject in review unless measured demand |
| P2 | Board rank contention / concurrent drag conflicts | Lost moves or janky UX under many editors | Per-project advisory lock serializes rank writes; `version_conflict`/`aborted` honest; optimistic rollback + refetch; 50-concurrent-editor test |
| P3 | Private project data leak via search, links, events, audit, message refs | Trust breach | Single shared visibility resolver used by every read path; matrix tests for each path; links store no snapshots; live resolution |
| P4 | Notification noise / fatigue | Users mute or ignore inbox | Conservative triggers (no ticks/reorders), transactional dedupe, v1 action-only, opt-out per kind deferred if needed |
| P5 | Write amplification (task update + activity + notification + search trigger + audit in one tx) | Latency/throughput regression | Keep transactions short, index-only checks, search trigger fires only on title/description/deletion/project changes, benchmark p99; async indexer seam exists |
| P6 | Large project channel fan-out (many watchers/viewers) | Centrifugo CPU/bandwidth pressure | Explicit member cap (500), channel caps (50 project channels/session), coalesce/re-auth; coarse invalidation fallback seam if measured |
| P7 | Offline/optimistic conflicts confuse users | Stale drafts or lost edits feeling | Conflict banner + "show latest", draft preservation where safe, never silent overwrite; e2e conflict tests |
| P8 | Client parity drift (Qwik vs Rune vs mock) | Inconsistent behavior, slow native ship | Proto-first contract tests, shared contract suite, mock parity requirements, docs/04/11 parity contract updated before implementation |
| P9 | Migration/rollout coupling with single-node upgrade window | Downtime / schema risk | Additive zero-backfill migration, flag gating, no destructive rollback, forward-only retention |
| P10 | Attachment presigned URL bearer leakage or link SSRF | Data exposure | 15-min expiry, no public listing, no server-side external fetch, bind validates task access + ownership |

## 15. Open questions

Proposed defaults are in brackets; resolve at PM0.

1. Default project visibility: `WORKSPACE` [proposed] vs `PRIVATE`?
2. May any workspace member create projects, or restrict to workspace owner/admin? [proposed: any
   member, matching room creation; workspace policy later]
3. Self-join `WORKSPACE` projects as `EDITOR` [proposed] vs invite-only (remove `JoinProject`)?
4. Single assignee + watchers in v1, multi-assignee in v2 [proposed]?
5. Due dates date-only with client-local overdue [proposed]; due reminders and times in v2?
6. Role set `LEAD`/`EDITOR`/`VIEWER` sufficient, or is a `COMMENTER` role needed? [proposed: three
   roles; implicit viewers read-only]
7. Activity retained 180 days + 30-day soft-delete purge [proposed] acceptable?
8. Task deletion: soft delete without restore UI in v1 [proposed]; trash/restore in v2?
9. Data export (JSON/Markdown/CSV) in v2 [proposed] vs v1 (account/workspace export expectations
   docs/08 §6)?
10. Should task comments be searchable in v1? [proposed: no — title/description/labels only]
11. Project channel fan-out threshold for moving to coarse invalidation/workspace-scoped events
    [proposed: measure at `pm_events_published_total` / fan-out p99; revisit at >5k project members or
    publish CPU saturation]?
12. Workspace admins implicit `LEAD` over private projects [proposed: yes, audited] acceptable to all
    workspaces?
13. `task_refs` stored as ids resolved live [proposed] vs frozen snapshot card (would leak after
    access loss)?
14. Blocking a workspace member from projects entirely (opt-out) needed? [proposed: no v1]

## 16. Cross-document change log

This spec is accompanied by concise additive updates in: docs/01 (module/dataflow/overview),
docs/02 (API/realtime additions), docs/03 (store split, schema pointer, search/realtime/durability),
docs/04 + `design/project-management.md` (client surfaces/visual spec — other worker owns),
docs/05 (phases/status/risks), docs/08 (task SLO rows), docs/09 (test plan), docs/10 (§3.13 limits +
errors), docs/12 (PM permissions/audit cross-reference), README (index + summary).
