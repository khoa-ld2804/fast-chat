/* Mock Projects domain: project sync, task search, notification listing, and mark-read. */
import type {
  ListNotificationsRequest,
  ListNotificationsResponse,
  MarkNotificationsReadRequest,
  Notification,
  NotificationsSummary,
  SearchTasksRequest,
  SearchTasksResponse,
  SyncProjectRequest,
  SyncProjectResponse,
  TaskSearchHit,
} from "../../../core/projects/types.ts";
import { clampLimit, clone, invalid, parseCursorOffset } from "./helpers.ts";
import { AttachmentsLinksDomain } from "./attachments-links.ts";

export abstract class SyncNotificationsDomain extends AttachmentsLinksDomain {
  syncProject(req: SyncProjectRequest): SyncProjectResponse {
    const userId = this.caller();
    const access = this.projectAccess(req.projectId, userId);
    const project = access.project;
    const limit = clampLimit(req.limit, 200, 200);
    const log = this.state.events[project.id] ?? [];
    const earliest = log[0]?.seq;
    // Retention window compaction: if caller's cursor predates retained
    // events and history is incomplete, return a full snapshot.
    const compacted =
      project.activitySeq > 0 &&
      req.afterSeq >= 0 &&
      log.length > 0 &&
      req.afterSeq + 1 < (earliest ?? 1);
    if (compacted) {
      return {
        events: [],
        nextSeq: project.activitySeq,
        hasMore: false,
        fullSnapshot: true,
        snapshot: {
          project: this.projectView(project, userId),
          sections: this.sortedSections(project.id).map((s) =>
            this.sectionView(s),
          ),
          labels: Object.values(this.state.labels)
            .filter((l) => l.projectId === project.id)
            .map((l) => clone(l)),
        },
      };
    }
    const pending = log
      .filter((e) => e.seq > req.afterSeq)
      .sort((a, b) => a.seq - b.seq);
    const page = pending.slice(0, limit);
    const hasMore = page.length < pending.length;
    const nextSeq = page.length > 0 ? page[page.length - 1].seq : req.afterSeq;
    return {
      events: clone(page),
      nextSeq,
      hasMore,
      fullSnapshot: false,
    };
  }

  searchTasks(req: SearchTasksRequest): SearchTasksResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 50);
    const offset = parseCursorOffset(req.cursor);
    const query = req.query.trim().toLowerCase();
    if (!query)
      return { tasks: [], ...(offset > 0 ? {} : {}) } as SearchTasksResponse;
    const hits: TaskSearchHit[] = [];
    for (const task of Object.values(this.state.tasks)) {
      if (task.deletedAt) continue;
      const project = this.state.projects[task.projectId];
      if (!project || project.deletedAt) continue;
      if (req.projectId && task.projectId !== req.projectId) continue;
      if (project.status === "archived" && !req.projectId) continue;
      if (req.workspaceId && project.workspaceId !== req.workspaceId) continue;
      try {
        this.projectAccess(task.projectId, userId);
      } catch {
        continue;
      }
      const haystack =
        `${task.title}\n${task.descriptionMarkdown}`.toLowerCase();
      if (!haystack.includes(query)) continue;
      const index = haystack.indexOf(query);
      const start = Math.max(0, index - 40);
      const snippet = `${start > 0 ? "…" : ""}${haystack.slice(start, index + query.length + 80).trim()}${index + query.length + 80 < haystack.length ? "…" : ""}`;
      const view = this.taskView(task, userId);
      hits.push({
        ...view,
        projectKey: project.key,
        projectName: project.name,
        score: 1,
        snippet,
      });
    }
    hits.sort((a, b) =>
      a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
    );
    const page = hits.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < hits.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      tasks: page,
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  /* ================= notifications ================= */

  listNotifications(req: ListNotificationsRequest): ListNotificationsResponse {
    const userId = this.caller();
    const limit = clampLimit(req.limit, 25, 50);
    const offset = parseCursorOffset(req.cursor);
    const all = Object.values(this.state.notifications)
      .filter((n) => n.userId === userId)
      .filter((n) =>
        req.workspaceId ? n.workspaceId === req.workspaceId : true,
      )
      .filter((n) => (req.unreadOnly ? !n.readAt : true))
      .map((n) => this.notificationView(n))
      .sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
      );
    const page = all.slice(offset, offset + limit);
    const nextCursor =
      offset + page.length < all.length
        ? `o:${offset + page.length}`
        : undefined;
    return {
      notifications: page,
      unreadCount: this.unreadCountFor(userId),
      ...(nextCursor ? { nextCursor } : {}),
    };
  }

  private notificationView(n: Notification): Notification {
    const actor = this.host.getUser(n.actorId);
    const project = this.state.projects[n.projectId];
    const task = n.taskId ? this.state.tasks[n.taskId] : undefined;
    return {
      ...clone(n),
      ...(actor
        ? { actorName: actor.displayName, actorHandle: actor.handle }
        : {}),
      ...(project
        ? { projectKey: project.key, projectName: project.name }
        : {}),
      ...(task ? { taskTitle: task.title, taskNumber: task.number } : {}),
    };
  }

  markNotificationsRead(
    req: MarkNotificationsReadRequest,
  ): NotificationsSummary {
    const userId = this.caller();
    if (req.ids && req.ids.length > 100) {
      throw invalid("invalid_notification_ids", "At most 100 ids", "ids", 100);
    }
    const now = this.iso();
    let changed = 0;
    for (const n of Object.values(this.state.notifications)) {
      if (n.userId !== userId || n.readAt) continue;
      const matchIds =
        req.ids && req.ids.length > 0 ? req.ids.includes(n.id) : false;
      const matchAll = req.all === true;
      const matchThrough =
        req.throughCreatedAt !== undefined &&
        n.createdAt <= req.throughCreatedAt;
      if (matchIds || matchAll || matchThrough) {
        n.readAt = now;
        n.version += 1;
        changed += 1;
      }
    }
    if (changed > 0) {
      this.host.publishUser(userId, {
        type: "notification_summary",
        notificationSummary: { unreadCount: this.unreadCountFor(userId) },
      });
      this.commit();
    }
    return { unreadCount: this.unreadCountFor(userId) };
  }
}
