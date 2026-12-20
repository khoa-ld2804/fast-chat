# Project Management — design brief, IA, components, tokens & Penpot handoff

Status: design brief/spec (2026-12-19), PM0 deliverable. **PM v1 as built: IMPLEMENTED v1, PM0–PM1 scope** (see `docs/13-project-management.md` status + known gaps: backend 42 `ProjectService` RPCs + `SearchTasks`, `project:<id>` realtime, web `/projects/` home + `/projects/[projectId]/` workspace/board/list/timeline placeholder/activity/task panel/links/attachments/settings). No Go/TS/proto code is changed by this document. Scope: chat-native **Projects** inside the existing Qwik web workspace (`clients/web`) with parity-ready pure views for Rune native (desktop + mobile). **Behavior, data, permissions, RPCs, limits and phases are normative in `docs/13-project-management.md`**; this document owns pixels, flows, components and token usage. Related: `docs/04-clients-and-design.md` §1.10, `docs/06-diagrams.md` §12, `docs/07-tech-choices.md` §Project management, `docs/11-frontend-architecture.md` §8.

## 1. Design brief & principles

Projects turn chat decisions into tracked work without leaving the conversation. The task list is not a separate SaaS app bolted on: tasks are born from messages, keep permission-checked links back to the conversation/document/forum post, and notify people where they already read.

1. **Quiet, fast, dense-but-clear.** Reuse the existing workspace shell (rail 52 / sidebar 260 / header 50). Board columns and List rows are information-dense but every row has one primary line and one meta line; actions appear on hover/focus. No dashboards, no decorative charts, no gradient headers, no card glow.
2. **Chat-native tasks.** Creating from a message is one action (`CreateTaskFromMessage`). Tasks carry permission-checked links (`MESSAGE`, `DOCUMENT_ROOM`, `FORUM_POST`, `EXTERNAL_URL`) and can be shared back into a room (`Message.task_refs`, ≤5). Comments reuse the chat composer/markdown/mention primitives.
3. **Canvas, not modal maze.** The project workspace is one screen: project sidebar (views/sections/labels), header + filter bar, view (Board/List/Timeline placeholder), optional right `TaskDetailPanel`. Overlays are limited to quick-create, pickers, project settings/members, and mobile sheets.
4. **Keyboard and pointer are equal citizens.** Every drag has a keyboard path (move mode + `Move to…` menu); every hover action is reachable by focus; every picker is a listbox/menu.
5. **Honest concurrency.** Moves/edits paint instantly with `base_version`; on `version_conflict` the optimistic state rolls back, drafts are preserved where safe, and a conflict notice with **Show latest** appears — never a silent overwrite or silent drop.
6. **Honest states.** Loading uses view-shaped skeletons; offline shows cached reads + queued mutations with one pending mutation per entity; Timeline is a truthful placeholder (real timeline/calendar is PM v2); no fake charts.
7. **Reuse the design system.** Existing semantic tokens only, 10 web themes (Discord / Slack / Linear / Mono / Notebook × light/dark), existing radii/density/fonts, existing UI primitives (`components/ui/*`) and chat primitives (`Avatar`, `Toast`, `Kbd`, `Spinner`, markdown renderer, attachment upload). No new dependency, no new palette, no raw hex.
8. **Fixed terminology** (docs/13 §9): **Project, Board, List, Task, Section, Label, Checklist, My Tasks, Activity**. No copy calls sections "statuses" or checklists "subtasks" in PM v1.

Anti-patterns from `skills/chat-design/SKILL.md`: no colored edge bars on cards, no gradient strips, no pill cards/inputs, no ALL-CAPS decorative eyebrows, no emoji as icons, no `A · B · C` meta strings, no `→` appended to links, no glassmorphism, no ad-hoc radii.

**PM v1 vs v2 boundary in this document.** Anything marked **[v2]** (milestones, real parent/child subtasks, custom views/swimlanes, calendar/real timeline, due-date reminders/push, multi-assignee, dependencies) is designed as a reserved extension and must not render as active UI in v1. Milestones and due-date reminders flows are included below because stakeholders asked for them, but they ship in v2 per docs/13 §2.

## 2. Information architecture & navigation

### 2.1 Placement in the workspace

```text
Workspace
├─ Rail 52px: workspace mark, Home, DMs, Activity, [Projects]  ← unread badge = NotificationSummary.unread_count
├─ Sidebar 260px
│   ├─ Chat mode (unchanged): channel list, rooms
│   └─ Projects mode (rail Projects active):
│       ├─ Project switcher (key badge e.g. WEB, project name, chevron)
│       ├─ Views: All tasks · My Tasks (unread notifications dot)
│       ├─ Activity (project activity/history feed)
│       ├─ Sections (ordered project sections with kind dot + open-task count; Lead/Editor sees "Add section" and section `...` menu)
│       ├─ Labels (top 6 + More; tone dot + name)
│       ├─ Filter presets live in FilterBar/URL, not sidebar
│       └─ Project settings (in `...` menu): General, Members, Archive/Unarchive, Delete
└─ Main pane
    ├─ ProjectHeader (key + title, visibility chip for Private, members avatars, search, New task, settings `...`)
    ├─ FilterBar (assignee, label, priority, section kind, due window, sort + result count)
    └─ ViewSwitcher: Board | List | Timeline (placeholder)  →  view body  + optional TaskDetailPanel 400px
```

- **Rail entry.** One icon button after existing chat entries, label `Projects`, `aria-current="page"` when active. Unread badge from `NotificationSummary.unread_count` (`--accent` bg, `--text-on-accent` text; 6px dot when style config prefers dot or count unavailable).
- **Entry state.** Clicking Projects opens the last visited project (`chat.projects.last`), else `/projects/` (Projects home): active projects the caller can view, most recently updated first, each row = key badge, name, visibility chip if PRIVATE, open task count, lead avatar; `New project` primary action; `Archived` toggle list. Route targets: `/projects/` and `/projects/[projectId]/` with optional `?view=board|list|timeline`, `?activity=1`, `?task=<taskId>`, filter query params (`assignee=me&priority=HIGH&due=week`). Routes thin + auth-guarded.
- **Modes are not nested.** Opening a linked message/document/forum post from a task switches the rail to Chat (or docs), keeps shell, highlights target; TaskDetailPanel closes. Browser Back returns to project/view/task through URL history.
- **Project switcher.** Button in project sidebar header (mobile: header title chevron). Menu (`role="menu"`): search field, recent projects, `All projects`, `New project`, `Archived`. `Ctrl/⌘+P` opens it. Selecting keeps current view/filters when valid, else Board (desktop) / List (mobile).
- **Project settings & members** (dialog on desktop, full-screen sheet mobile; route-less, focus-trapped). Tabs inside dialog: **General** (name, description, lead picker, visibility WORKSPACE/PRIVATE with helper "Anyone in the workspace can view" / "Only project members and workspace admins"), **Members** (list: avatar, name, role select LEAD/EDITOR/VIEWER, remove; `Add member` picker; for WORKSPACE projects, non-members see `Join project` ghost button on project page instead), **Danger** (Archive project; Unarchive when archived; Delete project requires typing the project key to confirm, danger solid button, explains 30-day purge). Permission-gated: only LEAD (or workspace admin) sees role/visibility/danger edits; EDITOR can edit content; VIEWER reads + comments if allowed per docs/13 §4 (UI hides/disables per `caller_permissions` from `GetProject`/`GetTask`, never guesses). Archived project: read-only banner + `Unarchive` (LEAD) / `Delete`. Delete confirms exact key; archive reversible.
- **Views.**
  - **Board** — default on desktop. Columns are the project's `ProjectSection`s ordered by `rank` (default: "To do" TODO, "In progress" IN_PROGRESS, "Done" DONE; up to 20; ≥1 per kind). Column header: kind dot, section name (inline editable for LEAD/EDITOR via `...` menu Rename), open count (Geist Mono 11px), `+` add-task button; `...` menu: Rename, Move left/right, Add section after, Delete section (asks target section for contained tasks; DONE deletion requires another DONE section — picker dialog). `+ Add section` ghost button at board end (LEAD/EDITOR). WIP limits are not enforced in v1.
  - **List** — default on mobile and when filters produce narrow results. Table-like rows on desktop with columns: checkbox-free task title (primary), Section, Assignee, Priority, Due date, Labels; grouped by section by default (collapsible group headers) or flat sorted (sort=BOARD default / DUE / PRIORITY / UPDATED). Mobile renders stacked two-line rows.
  - **Timeline (placeholder)** — visible third tab; renders `EmptyState` variant `coming-soon`: display heading "Timeline is coming in v2", one-line helper "Milestones, a calendar view and date-axis planning aren't part of Projects v1 yet.", secondary action "Back to Board". No fake bars, no disabled tab; docs/13 §2 defers real timeline/Gantt/calendar to v2.
  - **Activity** (`?activity=1`) — project-level `project_activity` history (who moved/created/commented/changed what, newest first, grouped by day, cursor "Load more"), replacing the view body; each row links to the task (`?task=`). Sidebar entry, not a ViewSwitcher tab.
  - **My Tasks** — sidebar view backed by `ListMyTasks` (assigned to caller across viewable active projects); List layout grouped by project or due window; shows project key + section kind + due date; `My Tasks` is its own route state (`/projects/?view=my`) with unread dot from local unread notifications.
- **Filters.** FilterBar under header: `Assignee` (Me, Unassigned, project members — for WORKSPACE projects also workspace members with tasks), `Priority` (Urgent, High, Medium, Low, None), `Labels` (multi-select, OR within labels per docs/13 contract), `Section` (kind OPEN/COMPLETED or specific section), `Due` (Overdue, Today, Next 7 days, No date, custom range→`due_before`/`due_after`), `Sort` (Board order, Due date, Priority, Updated). Active filters render as removable chips (`×`, `aria-label="Remove filter Assignee: Me"`), `Clear all` when ≥1 active. Filters live in URL + project last-view state. `My Tasks` supports status + project filters.
- **Search.** Two surfaces, one backend (`SearchService.SearchTasks`):
  1. **Global/workspace search** (existing search overlay/surface, `Ctrl/⌘+K` palette Projects group): query `SearchTasks(query, workspace_id, project_id?)`; results are task rows with project key, title, highlighted match, section kind/status and due; permission-filtered server-side; clicking opens `?task=` in project. No results → inline "No tasks match" + hint.
  2. **In-project filter** (`/` in ProjectHeader search input): narrows `ListTasks` results via `SearchTasks(project_id=this, query)` or client filter for tiny loaded sets; 200ms debounce; Esc clears; empty query restores view. Comments/checklists are not searched (docs/13 §5.3).
- **Share task to room.** In TaskDetailPanel `...` menu or `Share` button: picker of rooms the caller can post in (search + recent), optional note; sends `SendMessage` with `task_refs[]` (≤5 task ids) creating a task reference inside a chat message. Readers resolve through `ResolveTaskRefs` (permission-filtered; lost access renders "Task unavailable", never a stale snapshot). Reverse: a message with task refs renders `TaskChipRibbon` below it (key, title, section-kind dot, accessible name "Linked task WEB-12"; "Task unavailable" muted). Chat composer `Share task` inserts chips before send (phase PM3).

### 2.2 Task panel

`TaskDetailPanel` opens on the right of the main pane (400px, border-left `--border-subtle`, background `--surface-1`) on desktop ≥1024 without dimming the board (non-modal `complementary` region); board stays scrollable and droppable. On tablet it is a full-height modal panel with scrim; on mobile a full-screen sheet (`role="dialog"`, top rounded `--radius-2xl` on tablet/sheet presentation, grabber, focus trap). URL `?task=<id>` deep-links; refresh restores. Focus moves to panel heading on open; `Esc` closes and returns focus to the originating card/row.

PM v1 panel order: InlineTitle → Description (Markdown editor, shared renderer) → Checklist (progress `n/m`) → property rows (Section, Priority, Assignee, Due date, Labels) → Links (task links) → Attachments → Watchers (`Watching` toggle) → Comments (flat chronological) → Activity/history → Comment composer (sticky bottom on mobile). `[v2]` milestone row sits between Due date and Labels when enabled.

## 3. Detailed flows

### 3.1 Create project
1. Sidebar Projects mode → switcher `New project` (or Projects home primary button, or palette action).
2. Dialog `Create project`: Name (required, 1–80 code points, autofocus); Key (auto-derived 2–6 chars `[A-Z][A-Z0-9]*`, editable, immutable after create, helper "Used for task IDs like WEB-12"); Description (optional Markdown, ≤4,000 bytes); Visibility (segmented `Workspace` / `Private`, default Workspace, helper text); primary `Create project`, secondary `Cancel`. `Ctrl/⌘+Enter` submits.
3. Not optimistic (needs server key + sections): button shows inline spinner, input disabled, `Esc` cancels unless dirty (confirm discard). On success navigate to `/projects/<id>/` (Board on desktop), focus ProjectHeader title, `Toast` "Project created". Server seeds To do / In progress / Done and makes creator LEAD.
4. Errors: duplicate key → inline field error on Key; invalid → inline; offline → create disabled with tooltip "Needs connection" (docs/13 §7.2: no offline project/section/label creation); transport error → banner in dialog "Couldn't create project — try again" preserving input.

### 3.2 Quick-add task
- **In project:** `C` (when not typing), header `New task`, or column `+` opens `QuickCreateDialog` task mode: title (required 1–200, autofocus), and inline optional chips: Section (prefilled from column `+`, else first TODO section; when opened from My Tasks, project picker + section picker), Assignee (default Unassigned; Me when My Tasks), Due date, Priority, Labels. `Enter` creates + closes; `Shift+Enter` creates + opens `TaskDetailPanel`; `Tab` cycles fields. Created task paints optimistically at top of its section with 140ms opacity/translate settle (none under reduced motion); `Toast` "Task WEB-12 created" with `Undo` (DeleteTask, 5s; idempotent). Temp id via `client_task_id`, replaced on ack; realtime event deduped.
- **Create task from message:** hover/focus a chat message → overflow/action **Create task**. Opens `QuickCreateDialog` task-from-message mode: title prefilled with first 120 code points of message text (or attachment filename, or "Task from message"), editable; Project picker (defaults to last project the caller can edit; projects caller cannot edit omitted); Section picker (default first TODO section). Description starts empty (no message body copied; the MESSAGE link resolves the excerpt live). Submit calls `CreateTaskFromMessage({message_id, project_id, section_id?, client_request_id, client_task_id?})`; requires room read + project edit. On success: toast "Task WEB-12 created" + `View task` (navigates to project `?task=`), and an accessible task-link chip appears under the source message for viewers via realtime/message refresh. Failure keeps dialog open with calm inline error.
- **Validation & errors:** empty title disables primary; duplicate submit prevented by `client_request_id`; offline task create allowed (queued with temp id + queued glyph) but the message-initiated variant requires connection? Offline creation of task/comment is queued per docs/13 §7.2; `CreateTaskFromMessage` offline is blocked with tooltip "Needs connection" (source link resolution is server-side). Keep dialog open on failure, preserve input.
- **Inline column composer:** each column `+` also supports rapid entry: title input + Enter adds next task in that section without opening dialog (same RPC, `Shift+Enter` opens panel).

### 3.3 Move task across sections (drag / keyboard / menu)
- **Pointer (native Pointer Events, not HTML5 DnD, no library).** `pointerdown` on a card (ignoring buttons/links/inputs) arms drag after 4px movement or 180ms touch long-press; `setPointerCapture`; `touch-action: none` on the card while dragging. Overlay = cloned `TaskCard` (`--surface-2`, `--shadow-2`, `--radius-md`, 0° rotation, opacity 0.97) moved via `transform: translate3d` only. Source slot collapses to dashed drop placeholder (`--border-strong`, min 64px). Target column gets inset 1px `--accent-border` highlight; insertion indicator line (`--accent`, 2px) between cards. Board auto-scrolls near edges (12px zone, 12px/frame). Esc/pointercancel cancels; 120ms return (instant under reduced motion).
- **Drop → optimistic move.** Compute target `section_id` + neighbor (`after_task_id` = card above slot, or omit for top); apply locally immediately (temp fractional rank); call `MoveTask({task_id, base_version, client_request_id, target_section_id, after_task_id})`. Ack returns `Task` (new version, rank, derived `completed_at` when target section kind is DONE; cleared otherwise); reconcile and dedupe own event by `client_request_id`/version). Moving into DONE sets completed styling; moving out clears it (never client-writable).
- **Conflict (`failed_precondition/version_conflict`).** Roll back the optimistic card to its last confirmed section/rank, refetch the task and affected sections (`ListTasks`/`GetTask`), announce politely, and show conflict notice bar in the board/panel: "WEB-12 changed since you opened it. Your move wasn't applied." with actions **Show latest** (focus/highlight refreshed card) and `Dismiss` (auto-dismiss 8s unless focused); if the user had an open title/description/comment draft, keep the draft text and let them copy/reapply (draft preserved where safe). No automatic retry loop.
- **Transport failure / offline.** Card stays in target column with a 14px `queued` clock glyph and `aria-label="Waiting to sync"`; mutation stored in the outbox keyed `client_request_id`; **one pending mutation per entity** — if the user edits/moves the same task again before flush, later change coalesces or aborts with a visible notice (never silent drop). Replay on reconnect/foreground in order; conflict above applies.
- **Keyboard move (parity).** Focus card (`Tab`/arrows roving). `Space` enters move mode: card gets `--focus-ring` + raised style; polite `aria-live`: "Picked up WEB-12 in In progress. Use arrow keys to move, Enter to drop, Escape to cancel." Up/Down reorder inside the section (placeholder follows), Left/Right move to the previous/next section at the same index (clamped), `Enter`/`Space` drops (`MoveTask`), `Esc` cancels and restores focus. On drop announce "Moved WEB-12 to Done, position 1 of 11." Every card's `...` menu also has **Move to…** → section submenu + "Move to top"/"Move to bottom"; `TaskDetailPanel` Section property opens the same section listbox. All paths call one `moveTask` action.
- **Section-level rules.** Empty column accepts drops on its body. Dropping above/below a card passes the card above as `after_task_id` (top = none). Server assigns fractional rank between neighbors (rebalance per docs/13 §5.1); client temp rank is UX-only. Column `...` menu Move left/right calls `MoveSection`; hidden for single-kind/last constraints per server rules; errors surface toast + rollback.

### 3.4 Open task details & properties
- Click card/row → panel opens (`?task=<id>`), selected card gets `aria-current="true"` + inset `--accent-border` ring. Double-click title or `Enter` opens panel and focuses InlineTitle. `Shift+Enter` from quick create opens panel.
- **InlineTitle:** click or `Enter` enters edit (input styled identical, auto-height wrap); `Enter` saves, `Esc` cancels, blur saves; empty reverts; optimistic with `base_version`; conflict follows §3.3 notice (rollback + "Show latest", draft kept).
- **Description:** renders sanitized Markdown (shared renderer, docs/04 §1.7); click "Add description" / Edit switches to shared Markdown editor (toolbar as docs/04; preview toggle); Save (`Ctrl/⌘+Enter`) / Cancel; dirty-state guard on close; optimistic `UpdateTask` with `base_version`; conflict keeps draft + notice.
- **Section:** property row value = kind dot + section name; listbox of sections grouped by kind; selecting calls `MoveTask` (appends top: `after_task_id` omitted → server top). Shortcut `S` in panel cycles? No — open menu only (avoid accidental moves); shortcuts limited to `P` priority cycle, `E` assignee picker, `D` due picker.
- **Priority:** `PriorityBadge` menu button → None, Low, Medium, High, Urgent (`P` cycles forward when panel focused outside inputs).
- **Assignee:** single assignee in v1 (`AssigneePicker`: project members for PRIVATE; project members + workspace members for WORKSPACE; search, `Assign to me`, `Unassign`; assigning an implicit viewer doesn't change role). Card shows 20px avatar; panel row avatar + name. Loading shows spinner ring; optimistic patch with version.
- **Due date:** date-only `YYYY-MM-DD`; overdue/due-soon computed against the **viewer's local date** (docs/13 §3: no server due jobs). `DateBadge` shows `Dec 24` in Geist Mono 11px; overdue = `--danger` text on `--danger-soft`, today = `--warning` tone, done tasks neutral. `DatePicker` popover (desktop) / bottom sheet (mobile): month grid with weekday header, keyboard grid (arrows move day, PageUp/PageDown month, Home/End week bounds, Enter/Space select), quick actions Today / Tomorrow / Next week / Clear, `role="dialog"` with grid semantics. Clear sends `clear_due_date`.
- **Labels:** `LabelChip`s wrap (max 5 on task; adding a 6th disabled with helper "Up to 5 labels"); `+` opens `LabelPicker` (search, check list multi-select, `Create label` row with name + 5 tone swatches neutral/accent/success/warning/danger; max 50 labels/project). Remove via chip × (`aria-label="Remove label Bug"`) or Backspace/Delete on focused chip. Label edits send `UpdateTask` with `label_ids` (protocol uses explicit list) and `base_version`.
- **Watchers:** `Watching` switch row with helper "Get notified about comments and completion" (`ToggleTaskWatch(task_id, watching, client_request_id)`); auto-watch rules (creator, assignee, commenter, mentioned) explained in tooltip.
- **[v2] Milestones:** reserved property row (`MilestonePicker` list + `Create milestone…` inline name + optional due date). Not shown in PM v1; data/RPCs arrive with PM v2 roadmap. Wireframe positions reserved between Due date and Labels.
- All property updates optimistically patch card/panel/section counts, send only changed proto fields with `base_version` + `client_request_id`; conflict rolls back + keeps draft + notice; permission/validation failure reverts field with focus retained + inline/toast error.

### 3.5 Checklist (v1) and real subtasks [v2]
- **PM v1 Checklist** (docs/13 §3.3): up to 50 items per task. Panel section `Checklist` shows progress `2/5` (mono) + slim 4px bar (`--surface-3` track, `--success` fill when >0; flat, no gradient). Rows: checkbox (`role="checkbox"` real button, `aria-checked`), text (click/Enter inline edit; Enter save, Esc cancel), hover/focus drag-handle for reorder (`UpdateChecklistItem` rank or reorder field per docs/13) and `...`/Delete key remove (optimistic, undo toast). `Add checklist item` inline input at list end: `Enter` adds (`AddChecklistItem`) and keeps focus for rapid entry. Checking the last item does **not** auto-move the task to Done (docs/13: folds into TASK_UPDATED; no separate activity events). Card shows `☑ 2/5` with inline SVG checkbox glyph (not emoji). Checklist item add/toggle offline queues with temp id (task entity pending rule).
- **[v2] Real subtasks** (parent/child tasks, dependencies) replace/extend the card meta with subtask progress; panel would show `Subtasks` list of real tasks with open buttons and nested prevent (depth 1). Not in PM v1 UI.

### 3.6 Comments & activity
- **Comments (flat chronological, docs/13 §3.4):** panel section `Comments` shows oldest→newest with cursor "Show earlier comments" at top; each: 26px avatar, author name (600), relative time (mono 11px, `<time>` with full timestamp tooltip), sanitized Markdown body, hover/focus actions `Edit` (author only) / `Delete` (author, project LEAD, workspace admin — server-enforced; UI shows per `caller_permissions`). Edit opens shared Markdown inline editor with Save/Cancel. Delete = soft tombstone "Comment deleted" preserving order; moderator deletion not visually exposed in v1. Consecutive comments by same author within 5 minutes tighten spacing (avatar/name repeated only when needed? keep author shown for clarity; only spacing reduced).
- **Mentions:** typing `@` in comment or description opens mention listbox of users with project view access (`@handle`), arrows/Enter selects, Esc closes; unknown/invisible handles remain literal text (no notification, no existence leak) — client renders plain text, server resolves.
- **CommentComposer:** bottom of panel (sticky on mobile above safe-area). Shared Markdown composer pattern: auto-growing textarea 1–6 rows, attach button, labeled `Comment` button (disabled when blank; `Ctrl/⌘+Enter` submits), helper line with Markdown/mention hint. Optimistic pending comment (opacity .65 + sending glyph) with `client_comment_id`; on ack replace; failure inline Retry/Delete. Comment length ≤4,000 bytes; over limit shows live counter `3,980/4,000` and disables submit.
- **Activity/history:** `TaskActivity` merges system events from task history/`project_activity` (created, moved, field changed, assigned, commented, attachment added/removed, link added, completed) chronological (oldest→newest before comments? Spec: Activity section after comments lists events newest first, compact 12px `--text-secondary`, "Show more"). Consecutive same-actor events within 5 minutes grouped under "Alex made 3 changes" collapsible. Project-level Activity view (§2.1) shows the same events across tasks, day-grouped, newest first.
- **Realtime:** `ProjectEvent`s on `project:<id>` are applied in `seq` order (gap → `SyncProject(after_seq)`); full entity snapshots reconcile open panel/card; comments append live with polite announcement "New comment from Sam"; task deleted → panel shows calm "This task was deleted" state with Close and returns to view. Stale `?task=` (deleted/inaccessible) → panel empty state "Task unavailable" (no existence leak for private projects), mark read if opened from notification.

### 3.7 Attach files
- Paperclip in CommentComposer (attaches to comment/task) and `Attachments` section `Attach file` button + drag-drop onto panel. Reuses existing flow: `AttachmentService.CreateUpload(purpose=TASK_ATTACHMENT, room_id unset)` → direct presigned PUT → `BindTaskAttachment({task_id, attachment_id, client_request_id})`; ≤20 attachments/task, 25 MiB each (existing caps, docs/10). Progress = slim bar under chip; cancel removes; failure chip `Retry`/`Remove`. Attachment row reuses chat `Attachment` primitive: file-type glyph, name (middle truncate), size (mono), download/open (images open preview overlay), remove (`UnbindTaskAttachment`, uploader or permitted editor); note unbinding keeps blob until 24h sweeper. Inherits project visibility; short-lived presigned URLs, no public URLs. Online-only (disabled offline with tooltip "Needs connection"); optimistic placeholder chip until bind ack.

### 3.8 Links: chat, document, forum, external
- **Task → linked items.** Panel `Links` section → `Add link` menu: `Message` (search messages via existing `SearchMessages` + room picker), `Document room` (picker of viewable doc rooms), `Forum post` (picker/search of viewable forum posts), `External link` (URL input requiring `https`, ≤2,048 bytes). Calls `AddTaskLink({task_id, kind, ref_id?, url?, client_request_id})`; unique `(task_id, kind, ref_id)`. `TaskLinkCard` renders resolved data returned live by `GetTask` (titles/snippets never stored on link):
  - `message` available: room icon + `#room`, author, mono time, 2-line excerpt, `Open in chat` + unlink `×`. `document_room`: doc glyph + title + `Open document`. `forum_post`: post glyph + title + `Open post`. `external_url`: link glyph + hostname + path only (no fetch/unfurl; text truncated middle), `Open link` (new tab, `rel="noopener noreferrer"`). Inaccessible/deleted target (`accessible:false`) or lost access: muted card "Linked item unavailable" — **identical copy for missing vs private** (no existence leak), unlink still allowed to task editors.
  - Unlink `RemoveTaskLink({link_id, client_request_id})`; optimistic remove with Undo toast (re-add creates new link id).
- **Message → task:** §3.2. `CreateTaskFromMessage` stores `MESSAGE` link and title default. Reverse ribbon under message: `TaskChipRibbon` renders `ResolveTaskRefs` results (≤5 per message for sharing; incoming refs ≤20 batch): key + title + section-kind dot; inaccessible → "Task unavailable" muted chip; click opens project `?task=`. A task link never grants access to the target room/doc/forum/task.
- **Share task to room:** panel/board card menu `Share task…` → room picker + optional message text → `SendMessage({..., task_refs:[task_id]})`; ≤5 task refs per message. Chat composer `Share task` button opens task picker (search via `SearchTasks`), inserts removable task chips in the composer. Realtime/room event brings the message; readers resolve refs via `ResolveTaskRefs` on read/permission change (lost access → "Task unavailable").
- **[v2] Milestones / planning links** reserved; no v1 UI.

### 3.9 Notifications & unread (in-app v1)
- **Triggers (docs/13 §7.3):** `ASSIGNED` (assigned to me), `MENTIONED` (mentioned in description/comment), `COMMENTED` (new comment on watched task; commenter auto-watches), `COMPLETED` (task moved into a DONE section; watchers + assignee + creator except actor), `PROJECT_ACCESS` (access granted/revoked). Never notify actor for own action. No notifications for checklist ticks, rank reorders, label/section edits, watcher self-changes. **Due-date reminders/overdue and push/email are [v2]** (no v1 due notifications; overdue display is computed client-side only).
- **Surfaces:** rail Projects badge = `NotificationSummary.unread_count` (from `user:<user_id>` coalesced snapshot + `ListNotifications` on open/foreground); project switcher rows + My Tasks show local unread dot for that project; notification inbox (existing Activity/notification panel surface receives a `Projects` filter/tab, day-grouped rows): actor avatar, text like "Alex assigned you WEB-12 · Launch checklist", relative time, unread dot; click marks read (`MarkNotificationsRead`) and deep-links `?task=`; stale/inaccessible target row renders "Task unavailable" and marks read. Task card unread dot (`--accent`, 6px, `aria-label="Unread updates"`) when local unread notification exists for that task. Opening a task panel doesn't auto-mark all; clicking notification does (plus optional "Mark all as read" in inbox).
- **Error states:** notification fetch error → inline "Couldn't load notifications" + Retry; mark-read failure leaves unread dot + silent retry on next open (no toast spam).

### 3.10 Archive, permission, empty, loading, error, offline

| State | Surface | Spec |
|---|---|---|
| Empty project | Board/List body | Seeded sections exist; first column shows inline add composer placeholder "Add the first task…". Feature `EmptyState` panel optional: display "No tasks yet", one-liner "Create a task or turn a chat message into one.", primary `New task`, secondary `Create task from message` hint (opens chat?). Compact, `--surface-1`, `--border-subtle` dashed where theme uses it, `--radius-2xl`. |
| Empty filter/search | View body | Inline compact `EmptyState`: "No tasks match these filters" + `Clear filters` / `Clear search`. Global search no-results: "No tasks match" + scope hint. |
| Empty column | Column body | Muted 12px "No tasks" + inline composer focus target; while dragging, dashed drop zone "Drop tasks here". |
| Loading initial | Main pane | View-mirroring `Skeleton`: Board = section column shells (`--surface-1`) with 3 card skeletons each (`--surface-2`, 1.2s opacity pulse disabled under reduced motion); List = 8 row skeletons; Panel = title + 5 property bars + 3 comment blocks; Activity = 6 rows. Region `aria-busy="true"` + visually hidden "Loading tasks". |
| Loading more / refetch | Inline | 14px `Spinner` footer in list/column; existing content stays interactive; `aria-busy` only on loading region. |
| Stale navigation | Main pane | Keep previous project visible, `aria-busy`, 1px top indeterminate bar `--accent`; swap on data. |
| Permission denied / not found | Main pane | Calm full-pane state: "This project isn't available" + one line "It may be private or removed." + `Back to Projects`. Identical copy for private vs missing (no existence leak); no retry loop. Task panel stale: "Task unavailable". |
| Error load | Main pane | Inline panel "Couldn't load tasks" + `Retry` + request id mono (copyable); sidebar remains usable. |
| Conflict | Board/panel | Inline notice bar (`--warning-soft` bg, `--text-primary` text, warning glyph): "[Task] changed since you opened it." + **Show latest** + `Dismiss`; optimistic state already rolled back; draft preserved where safe. Not a blocking dialog. |
| Error mutation (non-conflict) | Context | Rollback + toast (`--danger` glyph, calm copy); field reverts, focus retained; validation error inline on field (`role="alert"`). |
| Offline read | Header strip | Slim strip under ProjectHeader (`--surface-2`, 12px `--text-secondary`): "Offline — showing saved tasks. Edits will sync." Cached project/tasks render read-only for online-only actions. |
| Offline write | Optimistic entity + strip | Allowed/queued per docs/13 §7.2: task field edits, task move, checklist changes, comments (queued temp id `client_task_id`/`client_comment_id`); one pending mutation per entity (later edits coalesce or abort with visible notice). Blocked with disabled + tooltip "Needs connection": create project/section/label, attach files, links/share search, invite/member changes. Entity shows queued glyph + `aria-label="Waiting to sync"`; strip shows "N changes waiting to sync". Reconnect replays with `client_request_id`; conflict → §3.3/3.4 notice; permanent failures open "Sync issues (N)" popover with Retry / Discard. |
| Offline no cache | Main pane | `EmptyState` "You're offline and this project isn't saved yet." + `Retry`. |
| Archived project | Banner + read-only | Banner under header (`--surface-2`): "This project is archived — read-only." + `Unarchive` (LEAD/admin) + `Back to Projects`. All editors disabled; Board/List/Activity/search still readable at route (docs/13 §3.1). |
| Viewer / no edit permission | Controls | Edit affordances hidden or disabled per `caller_permissions`; tooltip "Viewers can't edit tasks"; comment composer hidden if comments not permitted. |
| Project deleted while open | Main pane | Realtime `PROJECT_DELETED` → calm empty state "This project was deleted" + `Back to Projects`; remove from switcher/cache. |

### 3.11 Mobile (≤ 767px, reference 390×844)
- Rail collapses; workspace sidebar becomes left drawer (existing mobile pattern). Projects entry lives in drawer. Inside a project, top app bar: back/menu, project key + name + chevron (opens project drawer), search icon, `+` new task, `...` project menu.
- Projects home = stacked project rows/cards (key badge, name, visibility chip if private, open count, lead avatar) + `New project`; Archived toggle.
- Project screen: `ViewSwitcher` segmented `Board | List | Timeline`; **List is default on mobile** (Board is desktop default; stored preference honored if present and valid). FilterBar collapses to horizontal scroll chips + `Filters` button opening bottom sheet (all facets + `Show N tasks`).
- Board: horizontal snap-scroll columns `min(86vw, 320px)` with 12px next-column peek; column header sticky; long-press 180ms then drag, but **`Move to…`/section sheet is the primary reliable move path on touch**; cards do not start drag while scrolling.
- Task detail: full-screen sheet (role dialog, focus trap, top back + `...`, heading title), sticky bottom `CommentComposer` above `env(safe-area-inset-bottom)`; property rows ≥44px; pickers (section, assignee, date, labels, link picker) become bottom sheets; description edit full-screen editor.
- Touch targets ≥44px; hover-only actions (`...`, unlink) always visible on `(hover: none)`. Sheets: `--surface-1`, top corners `--radius-2xl`, 36×4 grabber `--border-strong`, max-height 90dvh, internal scroll, focus trap, Esc/backdrop/swipe-down on header closes, body scroll locked.
- Quick-add: FAB 56px (`--accent`, `--text-on-accent`, bottom-right above safe area, `aria-label="New task"`) or header `+` opens bottom sheet: title autofocus, section/assignee/due/priority/labels chips, keyboard-aware (rises above visual viewport).
- Share task / link pickers and project settings/members are full-screen sheets on mobile; member role selects use radio list sheet rather than inline select.

## 4. ASCII wireframes

### 4.1 Desktop 1440×900 — Board, light, task panel open

```text
┌────┬──────────────────────┬─────────────────────────────────────────────────────────────┬───────────────────────────┐
│ ▣  │  Acme Workspace   ▾  │  Projects / WEB / Website Refresh        [Search tasks… /]  │  ◧ WEB-14   Task details  │
│ 52 │  ──────────────────  │  Website Refresh      [List | ▣ Board | Timeline]     + New│  ───────────────────────  │
│    │  [WEB Website Refr. ▾]│  ┌FilterBar──────────────────────────────────────────────┐ │  Launch checklist          │
│ #  │  Views               │  │ [Assignee: Me ×] [Priority: High ×]  + Filter   Sort ▾ │ │  ── Description ────────── │
│ @  │   All tasks      24  │  └────────────────────────────────────────────────────────┘ │  Ship the v1 launch: copy,│
│ ◷  │   My Tasks        5 •│  ┌To do 4──────┬In progress 3─┬Review 2─────┬Done 11──────┐│  assets, QA signoff.      │
│ ◆  │   Activity           │  │ ┌──────────┐ │┌───────────┐ │┌──────────┐ │┌──────────┐ ││  ── Checklist      2/5 ▓░ │
│    │  Sections            │  │ │ Fix nav  │ ││ ▸ Launch  │ ││ Copy pass│ ││ Hero img │ ││  ☑ Copy hero              │
│    │   ● To do       4    │  │ │ #design  │ ││ checklist │ ││ #copy    │ ││ ✓ Done   │ ││  ☑ QA signoff             │
│    │   ● In progress 3    │  │ │ ⚑ Dec 20 │ ││ (AL) ⚑24  │ ││ (JS)     │ ││          │ ││  ☐ Update FAQ             │
│    │   ◐ Review      2    │  │ └──────────┘ │└───────────┘ │└──────────┘ │└──────────┘ ││  + Add checklist item     │
│    │   ✓ Done       11    │  │ ┌──────────┐ │┌───────────┐ │┌──────────┐ │┌──────────┐ ││  ── Properties ─────────── │
│    │   + Add section      │  │ │ Add skip │ ││ API wiring│ ││ QA signoff│ ││ …        │ ││  Section  ◐ In progress   │
│    │  Labels              │  │ │ #web     │ ││ (JS) ▣2/5 │ ││ (AL)     │ ││          │ ││  Priority ▲ High          │
│    │   ● Bug  ● Web  ● …  │  │ └──────────┘ │└───────────┘ │└──────────┘ │└──────────┘ ││  Assignee (AL) Alex Lee   │
│    │  Notifications  3    │  │              │              │              │             ││  Due      Dec 24          │
│    │                      │  │              │              │              │             ││  Labels   [Bug ×] [Web ×] │
│    │                      │  │              │              │              │             ││  ── Links ──────────────── │
│    │                      │  │              │              │              │             ││  #design · Alex · 10:24   │
│    │                      │  │              │              │              │             ││  “Let's ship the checkl…  │
│    │                      │  │              │              │              │             ││  Open in chat          ×  │
│    │                      │  │              │              │              │             ││  ── Comments ───────────── │
│    │                      │  │              │              │              │             ││  (AL) Looks good — merge  │
│    │                      │              │              │              │             ││  [ Write a comment…   📎 ]│
└────┴──────────────────────┴─────────────────────────────────────────────────────────────┴───────────────────────────┘
```

Column header: kind dot (`●` TODO `--text-secondary`, `◐` IN_PROGRESS `--accent`, `✓` DONE `--success`), section name, mono count, `+`, `...` menu (LEAD/EDITOR). Card: title 13/18 2-line clamp, labels row ≤2 chips + `+N`, meta row (20px assignee avatar, due DateBadge, checklist `2/5`, link glyph, unread dot). Hover `--surface-2`, ghost `...` top-right. Focus-visible 2px `--focus-ring` offset 2. Flat cards: border only, no resting shadow. Section kind mapping replaces fixed "In review" status — any section names are allowed (e.g. "Review" is IN_PROGRESS kind or a custom kind chosen at creation). Project sidebar labels use tone dots, not pills.

### 4.2 Mobile 390×844 — List view + task detail sheet

```text
┌──────────────────────────────┐   ┌──────────────────────────────┐
│ ☰   WEB · Website Refr. ▾ 🔍 +│   │ ‹          WEB-14        ⋯   │
│ ──────────────────────────── │   │ Launch checklist             │
│ [List] [Board] [Timeline]    │   │ ── Description ───────────── │
│ [Me ×] [High ×]  Filters  ⇅  │   │ Ship the v1 launch: copy,    │
│ ── ● In progress 3 ────────  │   │ assets, QA signoff.          │
│ Launch checklist        12/24│   │ ── Checklist        2/5 ▓░   │
│ WEB-14 · (AL) ▣ 2/5        • │   │ ☑ Copy hero                  │
│ API wiring               12/22│   │ ☑ QA signoff                 │
│ WEB-12 · (JS) ▣ 2/5          │   │ ☐ Update FAQ                 │
│ Copy pass                12/23│   │ + Add checklist item         │
│ ── ● Review 2 ─────────────  │   │ Section   ◐ In progress      │
│ QA signoff               12/23│   │ Priority  ▲ High             │
│ WEB-9 · (AL)                 │   │ Assignee  (AL) Alex Lee      │
│ ── ✓ Done 11 ──────────────  │   │ Due       Dec 24             │
│ ✓ Hero image             12/18│   │ Labels    [Bug ×] [Web ×] +  │
│                              │   │ ── Links ─────────────────── │
│                         ┌──┐ │   │ ┌──────────────────────────┐ │
│                         │ +│ │   │ │ #design · Alex · 10:24   │ │
│                         └──┘ │   │ │ “Let's ship the checklist…│ │
│                              │   │ │ Open in chat           × │ │
│                              │   │ └──────────────────────────┘ │
│                              │   │ ── Comments ──────────────── │
│                              │   │ (AL) Looks good — merge…     │
│                              │   │ [ Write a comment…     📎 ↑ ]│
└──────────────────────────────┘   └──────────────────────────────┘
```

Mobile list rows: 2-line (title + section-key/assignee/due/checklist/links/unread meta), 48px+ touch height, bottom padding 88px so FAB never overlaps last row. Sheet full-screen; sticky composer above safe-area inset.

## 5. Component inventory

Components live in `clients/web/src/components/projects/` as pure views + thin Qwik containers; primitives reused from `components/ui/*` and chat primitives (Avatar, IconButton, Spinner, Kbd, Toast, Switch, Dropdown, Attachment, EmptyState, Badge, markdown editor/renderer). Glyphs are inline SVG in existing `Icon.tsx` (no icon library, no emoji).

| Component | Props (essentials) | Variants / states | ARIA & keyboard |
|---|---|---|---|
| `ProjectsHome` | `projects`, `archived`, `loading`, `error`, `onOpen`, `onCreate`, `onToggleArchived` | populated / empty ("No projects yet" + New project) / loading skeleton rows / error+retry | `<main>` heading "Projects"; list of links; `New project` button |
| `ProjectHeader` | `project`, `permissions`, `members`, `onOpenSwitcher`, `onSearch`, `onNewTask`, `onOpenSettings`, `onOpenActivity` | desktop / compact mobile; PRIVATE chip; archived banner slot; viewer (no New task) | `<header>`; `h1` project name; search input labeled "Search tasks" + `/` shortcut; buttons labeled `New task`, `Project settings`, `Project switcher`; members avatar stack with `aria-label="4 members"` |
| `ViewSwitcher` | `value: 'board'\|'list'\|'timeline'`, `onChange` | 3-up segmented (desktop) / full-width (mobile) | `role="tablist"` or radiogroup roving tabindex, Left/Right/Home/End, `aria-selected`; Timeline label includes "placeholder" in accessible description |
| `FilterBar` | `filters`, `facets`, `count`, `sort`, `onChange`, `onClear`, `onSort` | desktop inline / mobile chips + `Filters` bottom sheet; active vs empty; loading count | chips = buttons `aria-label="Remove filter …"`; facet triggers `aria-haspopup="listbox"` + `aria-expanded`; `Clear all`; result count `aria-live="polite"` |
| `TaskBoard` | `sections`, `tasksBySection`, `selectedTaskId`, `dragging`, `conflict`, `loading`, `permissions`, `onMove`, `onOpen`, `onAddTask`, `onSectionMenu`, `onDismissConflict` | populated / empty project / filtered-empty / dragging-over / conflict-notice; > 60 cards per column windowed or `content-visibility` | columns `role="group" aria-label="In progress, 3 tasks"`; cards in `role="list"`; roving focus; move mode via one `aria-live="polite"` region; `aria-roledescription="draggable task"` |
| `BoardColumn` | `section`, `count`, `children`, `isOver`, `canEdit`, `onAdd`, `onMenu`, `onMoveSection` | default / drop-target / empty / dragging-empty drop zone | header `h2` section name; count `aria-label="3 open tasks"`; `+` `aria-label="Add task to In progress"`; `...` menu `aria-label="In progress section menu"` |
| `TaskCard` | `task`, `sectionKind`, `selected`, `dragging`, `pending`, `unread`, `onOpen`, `onMoveMenu`, `onShare`, `onDragStart`, `onDragEnd` | default / hover / focus / selected / dragging-source / drag-overlay / done / queued-offline; density compact/comfortable/roomy | `<article>`; title primary `<button>` (Enter opens, Space enters move mode, `M` move menu); `...` `aria-haspopup="menu"`; `aria-current` when selected; queued glyph label "Waiting to sync"; unread dot "Unread updates"; `aria-busy` while pending |
| `TaskList` / `TaskListRow` | `groups` or `rows`, `columns`, `sort`, `density`, `selectedTaskId`, `onOpen`, `onMoveMenu`, `onSortChange` | grouped by section / flat; desktop table-like / mobile 2-line; empty group; loading skeleton; done neutral | semantic `<table>` on desktop? Use list rows with column headers (`role="table"`/`row`/`cell` or `<table>` for desktop) — choose `<table>` desktop for sortable column header buttons (`aria-sort`); mobile stacked list rows with `aria-label` combining fields; primary cell is a button; selected row `aria-current` |
| `TimelinePlaceholder` | `onBack` | single honest coming-soon state | `<section aria-labelledby>` heading "Timeline is coming in v2"; `Back to Board` button |
| `TaskDetailPanel` | `task`, `project`, `permissions`, `members`, `sections`, `labels`, `comments`, `activity`, `links`, `attachments`, `conflict`, `mode: 'side'\|'modal'\|'sheet'`, handlers | loading skeleton / loaded / viewer read-only / archived / deleted ("Task unavailable" / "This task was deleted") / error+retry / conflict notice; desktop side (non-modal) vs tablet/mobile modal | desktop `<aside aria-label="Task details">`; modal/sheet `role="dialog" aria-modal="true"` + focus trap + restore focus; `Esc` closes; heading focused on open; close button labeled |
| `PropertyRow` | `label`, `icon`, `value`, `onOpen`, `disabled`, `tooltip` | default / hover / focus / editing / saving / error; 32px desktop, 44px mobile | `<button aria-haspopup="listbox\|dialog" aria-expanded>` with visible label (12px `--text-tertiary`) + value |
| `InlineTitle` | `value`, `editable`, `onSave`, `level`, `error` | display / editing / saving / error / read-only; auto-height | display `h2` + "Edit title" button; edit input Enter save, Esc cancel, blur save; `aria-invalid`; focus retained after save |
| `DescriptionEditor` | `value`, `editable`, `onSave`, `onCancel`, `saving`, `error` | empty ("Add description") / preview / editing (shared Markdown toolbar) / saving / conflict-kept draft | preview region + Edit button; editor textarea labeled "Description" with toolbar buttons; `Ctrl/⌘+Enter` save, `Esc` cancel (confirm if dirty); `aria-busy` while saving |
| `SectionBadge` | `section` (name + kind), `interactive`, `onSelect` | static / listbox button; kind dot TODO secondary, IN_PROGRESS accent, DONE success | static span; interactive `aria-haspopup="listbox"`; items grouped by kind with type-ahead |
| `PriorityBadge` | `priority: NONE\|LOW\|MEDIUM\|HIGH\|URGENT`, `showLabel`, `interactive` | icon-only on card (label via `aria-label`/tooltip) / icon+label panel; listbox | listbox arrows/Enter/Esc; NONE = muted dash + "No priority" |
| `AssigneeStack` / `AssigneePicker` | `assignee` (single), `members`, `onSelect`, `query` | avatar / avatar+name / empty dashed circle ("Unassigned"); picker popover or sheet, search, Assign to me, Unassign, no-results | avatar `aria-label="Assigned to Alex Lee"`; picker `role="listbox"`, search combobox with `aria-activedescendant`, arrows/Enter/Esc |
| `DateBadge` / `DatePicker` | `date`, `overdue`, `done`, `onSelect`, `onClear` | empty ("Set due date") / normal / today / overdue / done; popover or sheet with month grid + quick actions | `<time datetime="YYYY-MM-DD">`; picker `role="dialog"` with `role="grid"` (arrows, PageUp/Down, Home/End, Enter/Space), Esc close & return focus |
| `LabelChip` / `LabelPicker` | `label {name, tone}`, `selectedIds`, `onToggle`, `onCreate`, `query`, `removable` | 5 tones neutral/accent/success/warning/danger; static / removable / option / overflow `+N`; picker with create row + 5 swatches; 5-label cap message | option `role="option" aria-selected`; listbox `aria-multiselectable="true"`; Space toggles; arrows; Esc; remove button labeled |
| `ChecklistList` | `items`, `progress`, `canEdit`, `onToggle`, `onEditText`, `onAdd`, `onDelete`, `onReorder` | loading / empty ("No checklist items") / list + `n/m` progress / adding / >50 disabled with helper | `<ul>`/`<li>`; checkbox `role="checkbox" aria-checked`; add input Enter adds + keeps focus; inline edit Enter/Esc; reorder via menu "Move up/down" + keyboard (drag optional handle) |
| `CommentsList` | `comments`, `currentUserId`, `canModerate`, `hasMore`, `onLoadMore`, `onEdit`, `onDelete` | loading / empty ("No comments yet") / list / tombstone / editing / >limit counter | `<ol>` chronological; `<article>` with author + `<time>`; action buttons appear on hover/focus; "Show earlier comments" button; live append announced politely |
| `CommentComposer` | `value`, `pending`, `members`, `onSubmit`, `onAttach`, `onShareTask?`, `byteLimit` | empty / drafting / mention-open / submitting / error-retry / needs-connection | textarea labeled "Write a comment"; `Ctrl/⌘+Enter`; mention listbox arrows/Enter/Esc; `Comment` disabled when blank; byte counter near limit |
| `TaskActivity` | `items`, `hasMore`, `onLoadMore` | loading / empty / timeline / grouped "N changes" / deleted task | `<ol>`; compact system rows; "Show more" button |
| `ChecklistProgress` | `done`, `total` | `0/0` hidden; progress bar 4px | text `2/5`, `aria-label="2 of 5 checklist items done"` |
| `TaskLinkCard` | `link {kind, accessible, title?, roomName?, author?, time?, excerpt?, hostname?, path?}`, `onOpen`, `onUnlink` | message / document_room / forum_post / external_url / unavailable (`accessible:false`, identical copy) / pending-add | `<article aria-label="Linked message in design">`; `Open…` anchor/button + `Unlink` labeled; unavailable card no link (text only) |
| `AddLinkDialog` | `taskId`, `onAdd`, `mode: 'message'\|'doc'\|'forum'\|'url'` | picker search loading/empty/error; URL validation inline (https required, ≤2048) | `role="dialog"` or popover, focus trap/return, search combobox, Enter selects |
| `AttachmentList` / attach dropzone | `attachments`, `canEdit`, `onAttach`, `onRemove`, `uploading` | empty / rows / uploading progress chip / failed retry / 20-limit helper / offline disabled | list of rows with Open anchor + Remove labeled; dropzone is an optional enhancement, button is primary; status region polite |
| `WatcherToggle` | `watching`, `members?`, `onChange` | on/off; pending | `role="switch" aria-checked`; label "Watching task"; helper describedby |
| `EmptyState` | `variant: 'feature'\|'inline'\|'coming-soon'\|'calm'`, `title`, `body`, `primary?`, `secondary?`, `icon?` | empty project / filtered / offline-no-cache / timeline placeholder / permission-denied / deleted | heading level context; real buttons/links; not focus-trapped |
| `Skeleton` | `variant: 'card'\|'row'\|'column'\|'panel'\|'text'`, `lines?` | opacity pulse 1.2s (disabled reduced motion) | `aria-hidden="true"`; parent `aria-busy` + hidden loading label |
| `QuickCreateDialog` | `mode: 'task'\|'project'\|'task-from-message'`, `initial`, `projects`, `sections`, `members`, `labels`, `onSubmit`, `onCancel` | popover (column +) / centered dialog / mobile bottom sheet; compact vs expanded chips; submitting; field errors; offline; duplicate-key error | `role="dialog" aria-modal="true"`, labelled by heading, focus trap + return; autofocus title; Enter submit, Shift+Enter create+open, Esc cancel (confirm if dirty); errors `aria-describedby`, `role="alert"` |
| `SectionMenu` / `SectionDialog` | `section`, `permissions`, `sections`, `onRename`, `onMove`, `onDelete(target)`, `onAddSection` | menu items per permission; delete-with-tasks target picker; add-section dialog (name + kind) | `role="menu"` arrows/Enter/Esc; dialog focus trap; destructive action requires explicit target |
| `ProjectSettingsDialog` / `ProjectMembers` | `project`, `members`, `permissions`, `onUpdate`, `onInvite`, `onRoleChange`, `onRemove`, `onArchive`, `onDelete` | tabs General/Members/Danger; role edit pending; delete confirm-key disabled until match; viewer read-only | `role="dialog" aria-modal="true"` tabs (`role="tablist"`), labelled fields, errors inline; role selects listbox; delete confirm input tied to label |
| `NotificationInbox` (existing surface extension) | `items`, `unreadCount`, `filter: 'all'\|'projects'`, `onOpen`, `onMarkAll` | loading / empty / day groups / unread vs read / stale "Task unavailable" | list rows as buttons; unread dot + visually hidden "Unread"; click marks read; "Mark all as read"; polite count |
| `TaskChipRibbon` | `refs: TaskRef[]` (`accessible`, `key`, `title`, `sectionKind`), `onOpen` | available / unavailable ("Task unavailable") / many (wrap) | `<ul>` of links/buttons `aria-label="Task WEB-12, In progress"`; unavailable text muted, not a link |
| `ConflictNotice` | `message`, `onShowLatest`, `onDismiss`, `tone` | warning; focusable actions; auto-dismiss paused on hover/focus | `role="status"` (polite) or `role="alert"` for immediate; buttons reachable; dismiss returns focus |
| `Toast` (reuse) | `tone`, `message`, `action?`, `duration` | info/success/danger; action (`Undo`, `View task`, `Retry`); max 3 stacked | `role="status"` polite (errors `role="alert"`), pause on hover/focus, 5s (8s with action) |

Shared mechanics: existing focus-ring helper, existing `Dropdown` positioning/outside-click/Esc; one internal windowing helper `components/projects/virtual.ts`; all date math through a pure `core/projects/dates.ts` using viewer local date; no Date library.

## 6. Token specs (semantic tokens only, no raw hex)

### 6.1 Surfaces, borders, text

| Role | Token |
|---|---|
| Board/list canvas, main pane | `--surface-0` |
| Project sidebar, TaskDetailPanel, column body, resting cards | `--surface-1` |
| Card hover, popover/menu, dialog, toast, drag overlay, skeleton blocks on surfaces | `--surface-2` |
| Column drag-target tint | `--accent-soft` |
| Pressed/selected neutral, separators inside panels | `--surface-3` |
| Inputs, search, inline code/quote, progress track, linked-item card bg | `--surface-inset` |
| Hairlines, column/card borders, panel border | `--border-subtle` |
| Card hover border, drop placeholder, sheet grabber, strong dividers | `--border-strong` |
| Titles, column names, values | `--text-primary` |
| Meta, descriptions, activity, helpers | `--text-secondary` |
| Property labels, counts, placeholders, tertiary meta | `--text-tertiary` |
| Text on accent fills (primary buttons, unread badge, FAB) | `--text-on-accent` |
| Focus ring (2px outline, 2px offset) | `--focus-ring` |
| Modal scrim (tablet panel, dialogs, sheets) | `--overlay` |
| Popover/menu/drag overlay | `--shadow-1` |
| Dialog/sheet/toast (and transient drag overlay lift) | `--shadow-2` |

Flat cards in Board/List use borders only (no resting shadow). Feature empty-state panel: `--surface-1`, `--border-subtle` (dashed where theme uses dashed borders, e.g. Notebook moderate dashed), `--radius-2xl`.

### 6.2 Section kinds, priority & label tones mapped to existing tokens (all 10 themes)

Raw colors live only in `clients/web/src/styles/palettes.css` + `notebook.css` (Discord/Slack/Linear/Mono/Notebook × light/dark). Components reference semantic vars; no new colors, no hex, no `color-mix`, no opacity-tinted status backgrounds.

**Section kinds** (sections have free names; visual tone derives from `kind`):

| Kind | Dot / glyph | Badge / column accent | Badge label |
|---|---|---|---|
| TODO | `--text-secondary` (or `--text-tertiary` for empty) | `--surface-2`; border `--border-subtle` | `--text-primary` / `--text-secondary` |
| IN_PROGRESS | `--accent` | `--accent-soft`; optional 1px `--accent-border` | `--accent-text` (verified on `--accent-soft`) |
| DONE | `--success` | `--success-soft` | `--text-primary` on `--success-soft`; done task title `--text-secondary` + line-through |

**Priority:**

| Priority | Glyph | Badge background | Glyph / label |
|---|---|---|---|
| NONE | muted dash | none | `--text-tertiary` ("No priority") |
| LOW | down chevron | `--surface-2` | `--text-secondary` |
| MEDIUM | equal bars | `--accent-soft` | `--accent-text` |
| HIGH | up chevron | `--warning-soft` | `--text-primary` label, `--warning` glyph |
| URGENT | double up / alert glyph | `--danger-soft` | `--text-primary` label, `--danger-solid` glyph |

**Label tones (closed enum from docs/13 §3.3: 5 tones — neutral, accent, success, warning, danger):**

| Tone | Chip bg | Chip text | Dot |
|---|---|---|---|
| neutral | `--surface-2` | `--text-secondary` | `--text-tertiary` |
| accent | `--accent-soft` | `--accent-text` | `--accent` |
| success | `--success-soft` | `--text-primary` | `--success` |
| warning | `--warning-soft` | `--text-primary` | `--warning` |
| danger | `--danger-soft` | `--text-primary` | `--danger` |

No "info" tone in PM v1. Label chips use `--radius-sm`, border `--border-subtle` only when sitting on `--surface-1` (not on soft fills); not pills. Avatars/status dots are true circles. Destructive controls: solid `--danger-solid` + `--danger-fg`; ghost destructive `--danger` text on `--surface-1` (existing verified pair). Conflict notice: `--warning-soft` bg, `--text-primary` text, `--warning` glyph. Watcher switch/checkbox reuse existing primitives tokens.

**Contrast rule:** tone vars are for dots, icons, glyphs and fills; badge label text defaults to already-verified pairs (`--text-primary`/`--text-secondary` on soft/neutral fills, `--accent-text` on `--accent-soft`). If any label uses a tone var as text, verify ≥4.5:1 against its fill in all 10 themes first (39/39 pairs per mode contract, docs/04 §4). Never put `--accent-text` on `--accent`.

**Theme notes:** all 10 themes resolve through the same semantic names, so no per-theme component code. Notebook gets its sage accent/success, graphite/paper surfaces, hand-cut radii/shadows automatically. Slack light keeps aubergine chrome/sidebar tokens. Dark themes avoid pure black; drag overlay `--surface-2` + `--shadow-2`. Penpot currently carries 8 boards (Discord/Slack/Linear/Mono × light/dark); Notebook is verified on web tokens and included when Penpot expands (§11).

### 6.3 Typography, spacing, radii, elevation, motion

**Type** (sentence case; mono only for keys/counts/dates/shortcuts/timestamps, never decorative uppercase eyebrows):

| Role | Family | Size / line | Weight / tracking |
|---|---|---|---|
| Project title (header), panel task title | `--font-display` | 20 / 24 (mobile 18 / 22) | 700, -0.01em |
| Dialog/section heading ("New task") | `--font-display` | 16 / 20 | 650–700, -0.005em |
| Column header, view tabs, buttons | `--font-sans` | 13 / 18 | 600 |
| Card title, list row title, comment author | `--font-sans` | 13 / 18 (list title 14 / 20) | 500–600 (done: 500 + line-through) |
| Body, description, comment body | `--font-sans` | 13 / 20 | 400 |
| Meta, property label, helper, activity event | `--font-sans` | 12 / 16 (meta 11.5 / 16) | 400–500 |
| Keys, counts, due dates, timestamps, shortcuts | `--font-mono` | 11 / 14 (count 10.5) | 500; uppercase only for key data like `WEB-12` |

Density (compact / comfortable / roomy) scales vertical rhythm only, never font size: card padding 8 / 10 / 12; card gap 6 / 8 / 10; column gap 8 / 12 / 16; column width 280 / 296 / 316; list row height 36 / 40 / 44; sidebar row 28 / 32 / 36. Spacing on 4px grid (2px chip gaps allowed). Touch layouts force ≥44px targets independent of density.

**Radii** (existing presets Sharp/Soft/Round via tokens): buttons/inputs/chips/badges `--radius-sm`; columns/cards/menus/popovers/quick-create dialog/drag overlay `--radius-md`; empty-state feature panels + mobile sheet top corners `--radius-2xl` (full-screen sheet bottom 0); avatars/dots/checkboxes existing circle/pill.

**Elevation:** resting cards/columns flat; popovers/menus/drag overlay `--shadow-1`; dialog/sheet/toast `--shadow-2`; no glow, no stacked heavy borders + shadow.

**Motion:**

| Interaction | Spec |
|---|---|
| Hover/focus color changes | 140ms ease-out (existing token convention) |
| Card created / list insertion | opacity 0→1 + 4px translateY→0, 140ms ease-out |
| Panel open/close desktop | 180ms ease-out translateX slide (transform only) |
| Mobile/tablet sheet | 200ms ease-out translateY; scrim `--overlay` fade 160ms |
| Card drag pickup / drop settle | 120ms; overlay follows pointer 1:1, no lag; placeholder 140ms |
| Conflict notice | appears 160ms fade/slide, no bounce |
| Toast | existing `ui-toast-in` |
| Skeleton | 1.2s ease-in-out opacity pulse 0.55↔1 |
| Reduced motion (`prefers-reduced-motion: reduce`) | transforms/slides/pulse off; opacity crossfade ≤100ms allowed; drag overlay snaps; edge autoscroll and live announcements unchanged |

## 7. Responsive breakpoints & mobile sheets

| Breakpoint | Width | Rail / sidebar | Board | Panel | Header/filters |
|---|---|---|---|---|---|
| Desktop L | ≥1280 | Rail 52 + sidebar 260 | 3–5 columns visible, horizontal scroll overflow | Side 400 non-modal | Full header + inline FilterBar |
| Desktop M | 1024–1279 | Rail 52 + sidebar 240 (collapsible icons) | 2–3 columns, horizontal scroll | Side 380 non-modal | Full header; overflow facets collapse into `Filters` menu |
| Tablet | 768–1023 | Rail 52; sidebar overlay drawer via header button | 1–2 columns clamp(280px, 60vw, 320px), horizontal scroll | Full-height modal panel + scrim `--overlay` | Compact header; chips row + `Filters` sheet |
| Mobile | ≤767 (ref 390×844, min 360) | No rail; top bar 50 + left drawer | Horizontal snap columns `min(86vw, 320px)`; List default | Full-screen sheet modal | Compact header; chips row + `Filters` bottom sheet; FAB quick-add |

No centered max-width tuck for board/list; full pane width like forum. Safe areas: composer + FAB respect `env(safe-area-inset-bottom)`; headers respect top inset in standalone PWA.

## 8. Accessibility checklist

- **Focus:** 2px `--focus-ring` outline offset 2 on every interactive element; focus trapped only in modal dialogs/sheets; panel/sheet/dialog moves focus to heading on open and returns to trigger on close; conflict notice buttons reachable without stealing focus mid-typing.
- **Keyboard map:** `/` focus search, `C` new task (not while typing in inputs/contenteditable), `Ctrl/⌘+Shift+K` quick-add anywhere, `Ctrl/⌘+P` project switcher, `Space` move mode pick/drop, arrows move, `Enter` open/confirm, `Esc` cancel/close, `M` move-to menu on focused card, `P` cycle priority in panel, `Ctrl/⌘+Enter` submit quick-create/description/comment, `Shift+Enter` create+open.
- **Screen reader:** board columns labeled groups with counts; one polite `aria-live` region announces move mode ("Picked up WEB-12 in In progress. Position 2 of 6."), column arrival ("In Done column, 3 tasks."), drop ("Moved WEB-12 to Done, position 1 of 11."), creates ("Task created, syncing" when queued), conflicts ("WEB-12 changed since you opened it. Move not applied."); errors `role="alert"`; color never sole signal (kind dot + section name, priority icon + label in panel, label names, overdue text + icon).
- **Contrast:** text ≥4.5:1 (primary ≥7:1 on surface-0/1 per palette contract), focus ring/border-strong/icons ≥3:1; §6.2 mapping preserves verified pairs across 10 themes; disabled controls ≥3:1 text where state must be readable.
- **Motion:** honor `prefers-reduced-motion`; only skeleton pulse loops (disabled); toasts pause on hover/focus.
- **Touch:** 44px minimum on coarse pointers/mobile/tablet, 32px desktop compact; every drag has `Move to…` non-drag path; long-press drag doesn't block scroll (activation only on card after hold).
- **Zoom/reflow:** usable at 200% zoom (1280 → 640 = mobile sheet layout); no horizontal page scroll except intentional board column scroller (keyboard-scrollable region with visible scrollbar).

## 9. Performance notes

- **Lazy per route/view.** `/projects/` and `/projects/[projectId]/` own route chunks; `TaskBoard`, `TaskList`, `TimelinePlaceholder`, `TaskDetailPanel`, `QuickCreateDialog`, `ProjectSettingsDialog`, pickers are lazy Qwik QRL components loaded on first use (view choice restored from cache; List default while Board chunk loads → view skeleton). Prefetch project route on rail/sidebar hover/focus using `lib/route-prefetch.ts`. No projects code in chat initial bundle; no new runtime dependency.
- **Virtualized views.** `TaskList` fixed-row-height windowing (36/40/44px density, overscan 8) once a group exceeds 80 rows; Board columns use `content-visibility: auto` + `contain-intrinsic-size` on cards first, optional per-column windowing beyond 60 cards. `will-change: transform` only on active drag overlay (removed on pointerup). Cards memoized by task `id + version` so one realtime update re-renders one card.
- **Data fetching.** `GetProject` returns project + sections + labels + members summary + permissions + `activity_seq` (one call); `ListTasks` returns task summaries cursor-paged ≤100 (no descriptions/links/comments); `GetTask` loads detail (links resolved, attachments, watcher, permissions) + comments/checklist when panel opens, cached in memory + IndexedDB LRU (≤5 projects / ~5k task summaries). Sidebar counts from loaded tasks + `ListMyTasks` badge; unread from `NotificationSummary`.
- **Optimistic + version reconcile.** Local mutation log entry `{client_request_id, entity, fields, before, after}`; UI applies `after` immediately; single authoritative rule: entity `version` (server) wins on conflict; ack/own `ProjectEvent` reconcile by version and dedupe by request id. One pending mutation per entity offline; replay FIFO with `client_request_id` (idempotent); conflict notice per §3.3/3.4; transport retry exponential 1s→30s cap + jitter for transport errors only; validation/permission errors resolve immediately (rollback + inline/toast).
- **Realtime.** One `project:<project_id>` subscription + existing `user:<user_id>`; `ProjectEvent`s applied strictly in `seq` order; gap → `SyncProject(after_seq)`; `full_snapshot` → replace project/sections/labels + refetch tasks; coalesce bursts per animation frame before updating signals; hidden tab defers DOM application and refetches visible entities on visibility; max 50 project channels per session handled by existing connection cap (only active project subscribed). On subscribe/reconnect/foreground: `GetProject` → `SyncProject(after_seq=last_seq)`.
- **Budgets.** Cached project screen first paint < 150ms reference laptop; optimistic move paint < 16ms; 500-task board render p95 ≤ 300 ms (docs/13 §10); 60fps scroll with windowed columns; zero chat-only dependencies loaded. Verified by preview smoke + benchmarks (docs/09, docs/13 PM2 exit).

## 10. Engineering handoff

### 10.1 Contracts — normative in `docs/13-project-management.md`

This design consumes, without redefining, the contract in docs/13 §6–§7:

- **Services:** `ProjectService` (CreateProject, GetProject → ProjectView, ListProjects, UpdateProject, ArchiveProject/UnarchiveProject, DeleteProject with `confirm_key`, JoinProject, ListProjectMembers, SetProjectMember, RemoveProjectMember, CreateSection/UpdateSection/MoveSection/DeleteSection, CreateLabel/UpdateLabel/DeleteLabel, task RPCs CreateTask/GetTask/ListTasks/ListMyTasks/UpdateTask/MoveTask/DeleteTask/ToggleTaskWatch, checklist Add/Update/DeleteChecklistItem, comments List/Create/Update/DeleteTaskComment, BindTaskAttachment/UnbindTaskAttachment, AddTaskLink/RemoveTaskLink, CreateTaskFromMessage, ResolveTaskRefs, SyncProject, ListNotifications/MarkNotificationsRead). `AttachmentService.CreateUpload(purpose=TASK_ATTACHMENT)` reused; `MessageService.SendMessage` gains optional `task_refs[]`; `SearchService.SearchTasks`; proto additions land in `proto/chat/v1/chat.proto` + `events.proto` at PM0 (exact fields docs/13 §6).
- **Concurrency/idempotency:** every mutation carries `base_version` (where applicable) + `client_request_id`; conflict = `failed_precondition/version_conflict`; optimistic creates use `client_task_id` / `client_comment_id`; offline one pending mutation per entity.
- **Realtime:** `project:<project_id>` channel, `ProjectEvent` with `seq` + full entity snapshot, `activity_seq`, `SyncProject(after_seq)` gap/snapshot; `user:<user_id>` `UserEvent` notification summary. `ProjectEventType`: PROJECT_UPDATED/DELETED, SECTION_CREATED/UPDATED/DELETED, LABEL_CREATED/UPDATED/DELETED, TASK_CREATED/UPDATED/MOVED/DELETED, COMMENT_CREATED/UPDATED/DELETED.
- **Limits (docs/13 §3 + docs/10 §3.13):** title 1–200 code points; description ≤16,384 bytes; project name 1–80, key 2–6 `[A-Z][A-Z0-9]*` immutable; 20 sections max (names 1–48 unique; ≥1 per kind); 50 labels/project (name 1–24 unique, tone 5-enum), 5 labels/task; checklist 50/task (text 1–200); comments 1–4,000 bytes flat; attachments 20/task, 25 MiB each; links: unique `(task,kind,ref_id)`, external URL https ≤2,048 bytes, message refs ≤20 resolve / ≤5 outgoing per message; task delete soft + 30-day purge.
- **Permissions:** effective permission = workspace role + project role LEAD/EDITOR/VIEWER; PRIVATE visible to explicit members + workspace owners/admins; WORKSPACE visible to all workspace members; UI reads `caller_permissions` and never relies on client checks alone.

### 10.2 Client structure

`clients/web/src/core/projects/**` (pure state/selectors/section moves/validation/dates/reconcile/outbox; no Qwik/DOM), `src/data/projects/**` (Qwik hook, remote adapter, deterministic mock backend with PM fixture workspace + localStorage namespace versioned + simulated latency + conflict paths, IndexedDB cache/outbox, `project:<id>` realtime bridge, upload binding, fixtures), `src/components/projects/**` (pure views + thin containers), routes thin. Details: docs/11 §8. Pure core/store and pure views must stay portable to Rune native (parity contract docs/11 §2; Rune renders same state semantics with native primitives).

### 10.3 Phases — aligned with `docs/13-project-management.md` §14 (PM0–PM3) and scope tiers (§2)

| Phase | Design / UI scope | Contract / core scope (normative: docs/13) |
|---|---|---|
| **PM0 — contract + design** (this doc) | `design/project-management.md` (IA, flows, components, tokens, wireframes, Penpot handoff), docs/04 §1.10/§4, docs/06 §12, docs/07 §Project management, docs/11 §8, Penpot pages when MCP reachable. | Proto messages/RPCs/events per docs/13 §6; draft migration `0008_project_management.sql`; docs/10 §3.13 reason table; `design/project-management.md` finalized. |
| **PM1 — core data + RPCs** | No UI required; mock fixtures + pure `core/projects` model/tests can land alongside (mock parity ready). | Migrations 0008, Bun store, RBAC resolver, sections/labels/tasks/checklist/comments/links/attachments, `base_version`/`pm_idempotency`, rank rebalance, activity log, notifications table, `search_tasks` trigger + rebuild, `SearchTasks`, unit/integration tests. |
| **PM2 — realtime + notifications + web** | **All PM v1 web UI:** rail Projects entry, Projects home, project switcher, Board (default desktop, sections, drag + keyboard move + menus, conflict notice), List, Timeline placeholder, Activity view, FilterBar, in-project search + global `SearchTasks` integration, TaskDetailPanel (desktop side / tablet modal / mobile sheet: title, description editor, checklist, section/priority/assignee/due/labels, links, attachments, watcher, comments, activity), QuickCreate task/project, project settings & members dialog, My Tasks, notification inbox + badges, archived/viewer/private/empty/loading/error/offline states, mobile sheets/FAB, mock backend parity, 10-theme + a11y/keyboard checks. | `project:<id>` channel auth/publish, `ProjectEvent` + `UserEvent`, `SyncProject` gap/snapshot, notification creation/summary/inbox, web implementation docs/04, mock parity tests, perf budget measurement. |
| **PM3 — chat-native glue + hardening** | Message `Create task` action + `QuickCreateDialog` task-from-message + reverse `TaskChipRibbon`; panel `Add link` (message/doc/forum/external) + `TaskLinkCard` resolved/unavailable states; `Share task to room` picker + chat composer task chips; workspace command palette Projects group; audit UI for workspace admins; sync-issues popover polish; final performance/a11y passes. | `CreateTaskFromMessage`, task link resolution (`GetTask`), `Message.task_refs` + `ResolveTaskRefs`, share task to room, search UI integration, audit UI, load/chaos/limit-ladder runs, runbook + flag rollout, deletion/purge sweeper tests. |
| **PM v2 (later)** | **[v2] items:** Milestones + roadmap, real subtasks + dependencies, calendar view + real Timeline (replaces placeholder), saved/custom views + board swimlanes, multi-assignee, due-date reminders + push + email digests, bulk actions, custom fields, unfurls, import/export, automation-lite, optional public read-only share. | Per docs/13 §2 next phase; not in PM0–PM3. |

## 11. Penpot handoff (MCP was unreachable at authoring time)

### 11.1 Attempted calls & exact result (2026-12-19)

1. First attempt (earlier): `tools.penpot.high_level_overview({})` (via `execute`) → error: `MCP server "penpot" lost its connection: Version negotiation probe failed: fetch failed. It reconnects on the next call; try again shortly.` Retried twice more → same error.
2. **After backend+frontend restart (retry):** `tools.penpot.high_level_overview({})` succeeded and returned the Penpot API overview (tools `penpot_api_info`, `high_level_overview`, `execute_code`, `export_shape`). However every live call — `tools.penpot.execute_code` attempted 6 times across retries (simple ping, file/page/storage inspection) — returned: `Tool execution failed: Error: No Penpot sessions are connected. Please connect the Penpot MCP plugin and retry.` No session was listed, so no file/page inspection, shape creation, `shapeStructure` check, or `export_shape` verification could run.

**Result (2026-12-19):** no live Penpot edits were made; no page IDs/shape counts exist yet; `design/penpot/build_penpot.py` and `design/penpot/chat-design-system.penpot` were not touched (per rules). Pages `03.17`–`03.19` remain specified below and **still blocked/ready to apply once the Penpot MCP Plugin shows a connected session**; PM v1 web implementation itself is not blocked by this Penpot handoff.

### 11.2 When MCP reconnects — apply via MCP only

Read `tools.penpot.high_level_overview` first; inspect live file `Chat Design System` (`b3563a75-f2e8-801a-8009-1bf4b860dfe0`) pages `03.1`–`03.16` (especially `03.9` responsive, `03.14`/`03.15` variants, `03.16` themes & tokens) to match layer naming, frame grids, auto-layout, typography and `#E8EAED` canvas. Use `tools.penpot.execute_code` / `export_shape` only; guard shared live-file writes against concurrent workers (shared `storage.__penpotLock` pattern if present; save/restore current page).

**New pages to append (keep `---` separator conventions, canvas `#E8EAED`):**

1. **`03.17 · Projects — desktop`**
   - Board grids at 1440×900; theme rows 4×2 (row 1 light, row 2 dark × Discord, Slack, Linear, Mono) matching existing pages; Notebook verified on web tokens and added when Penpot expands to 10 themes.
   - **Board A (4×2 themes): Board view + filters:** rail 52 (Projects active + unread badge), sidebar 260 (switcher with key badge "WEB" + Website Refresh; Views All tasks / My Tasks dot; Activity; Sections To do 4 / In progress 3 / Review 2 / Done 11 + Add section; Labels tone dots; Notifications 3), ProjectHeader (key + title, PRIVATE chip where applicable, member avatars, search, `New task`), ViewSwitcher `Board | List | Timeline`, FilterBar chips (`Assignee: Me ×`, `Priority: High ×`), columns from sections with kind dots/counts/`+`/`...`, cards per §4.1 (one selected, one unread dot, one checklist `2/5`, one linked-item glyph, one queued glyph), horizontal board.
   - **Board B (4×2): List view** grouped by section, table-like rows (Title, Section, Assignee, Priority, Due, Labels), search active, one Done row.
   - **Board C (4×2): Task detail panel open** (400px over board, no dim): Launch checklist; Description preview; Checklist `2/5` with checked/unchecked/add row; properties Section `In progress`, Priority `High`, Assignee `Alex Lee`, Due `Dec 24`, Labels `Bug`, `Web`; Links (`TaskLinkCard` message resolved + external URL hostname/path); Attachments; Watching switch; Comments; composer. Focus ring on selected card.
   - **Board D (4×2): States sheet:** empty project (empty column + feature EmptyState), filtered-empty, Board loading skeleton, List loading skeleton, error inline, conflict notice bar with `Show latest`, offline strip + queued card, archived read-only banner + Unarchive, viewer read-only hint, project-unavailable calm state.
   - **Board E (4×2): Dialogs & overlays:** QuickCreate task (compact + expanded chips), QuickCreate project (name/key/description/visibility), project settings General/Members/Danger (delete confirm key), section `...` menu + delete-section target picker, Add link menu/dialog, DatePicker grid, LabelPicker + create swatch row (5 tones), AssigneePicker, Move-to submenu, drag overlay + placeholder + insertion indicator, move-mode card caption.
   - **Board F (4×2): Chat-native surfaces (PM3):** chat message hover actions (`Create task`), QuickCreate task-from-message prefilled with project/section pickers, task chip ribbon under message (available + "Task unavailable"), Share task to room picker, chat composer with task chip, notification inbox day-grouped with unread dots, My Tasks list, Activity view.
   - Reuse existing `Button`, `Icon Button`, `Badge`, `Dropdown`, `Input`, `Composer`, `Avatar`, `Card`, `Toast`, `Loading`, `Attachment`, `Empty State`, `Tabs`, `Segmented Control` instances/component sets where practical; new components in 03.19.

2. **`03.18 · Projects — mobile`**
   - Breakpoints per docs/04 §3.2: 390×844 + 360×800 primary, 768×1024 and 1024×768 tablet, 1440×900 continuity; light row + dark row (existing theme boards).
   - Screens: Projects home, project List view default (grouped by section, 2-line rows, FAB, chips row), Board view (horizontal snap columns with peek), Filters bottom sheet, Quick-add bottom sheet (task), QuickCreate project sheet, Task detail full-screen sheet (top `--radius-2xl`, sticky comment composer + safe-area inset, checklist, property rows ≥44px, links), project settings/members sheets, project switcher drawer, Timeline placeholder, notification inbox, empty/offline/conflict mobile states. Match §4.2; 44px touch targets.

3. **`03.19 · Projects — components & tokens`**
   - Component frames (auto-layout, text auto-width/auto-height, named layers, no overlaps) with variants × states for every §5 component: ProjectHeader, ViewSwitcher, FilterBar + chips, BoardColumn, TaskCard (default/hover/focus/selected/done/queued/dragging/overlay × 3 section kinds × 5 priorities × 3 densities), TaskListRow, TaskDetailPanel (side/modal/sheet/viewer/archived/deleted/skeleton/error/conflict), PropertyRow, InlineTitle, DescriptionEditor, SectionBadge, PriorityBadge, AssigneeStack/AssigneePicker, DateBadge/DatePicker, LabelChip/LabelPicker (5 tones), ChecklistList, CommentsList, CommentComposer, TaskActivity, ChecklistProgress, TaskLinkCard (message/document_room/forum_post/external_url/unavailable/pending), AddLinkDialog, AttachmentList, WatcherToggle, EmptyState variants, Skeleton, QuickCreateDialog (task/project/task-from-message/mobile sheet), SectionMenu/SectionDialog, ProjectSettingsDialog/Members, NotificationInbox, TaskChipRibbon, ConflictNotice, Toast usage. Put ARIA/keyboard notes as separate text blocks outside interactive bounds.
   - Token sheet: semantic token mapping §6.1–6.3, section-kind/priority/5-tone label grids across the 8 Penpot theme boards with note that web ships 10 themes incl. Notebook; focus/reduced-motion/density annotations; reference 39/39 contrast pairs per mode (docs/04 §4). No raw hex annotations; swatch fills mirror `palettes.css`/`notebook.css`.

**Authoring constraints:** MCP `execute_code` on live file only; text layers auto sized, no clipped spec text; frames mirror CSS flex/grid layout; each cell labeled theme/mode; append pages without touching `design/penpot/build_penpot.py` or `.penpot` on disk; verify via `export_shape` PNGs at 1440×900 and 390×844 light+dark, check no overlapping boxes/text clipping, then record page ids/counts in docs/04 §3.2 (docs worker) or a follow-up note here.
