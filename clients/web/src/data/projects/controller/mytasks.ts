/* Projects controller domain: My Tasks, notification inbox, search, and clearSearch. */
import { mergeTasks } from "../../../core/projects/events.ts";
import type {
  ListNotificationsRequest,
  Notification,
  SearchTasksRequest,
  TaskSearchHit,
  TaskSummary,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { SocialDomain } from "./social.ts";

export abstract class MyTasksDomain extends SocialDomain {
  /* ---------------- My Tasks, notifications, search ---------------- */

  async loadMyTasks(
    workspaceId?: string,
    status: "open" | "completed" | "all" = "open",
  ): Promise<ActionResult<TaskSummary[]>> {
    this.patchLoading({ myTasks: true });
    try {
      const all: TaskSummary[] = [];
      let cursor: string | undefined;
      let guard = 0;
      do {
        const res = await this.api.projects.listMyTasks({
          workspaceId: workspaceId ?? this.state.workspaceId,
          status,
          ...(cursor ? { cursor } : {}),
          limit: 200,
        });
        all.push(...res.tasks);
        cursor = res.nextCursor;
        guard += 1;
      } while (cursor && guard < 20);
      this.set({ myTasks: mergeTasks([], all), myTasksNextCursor: cursor });
      return { ok: true, data: this.state.myTasks };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ myTasks: false });
    }
  }

  async loadNotifications(
    input: Omit<ListNotificationsRequest, "cursor"> = {},
    append = false,
  ): Promise<ActionResult<Notification[]>> {
    this.patchLoading({ notifications: true });
    try {
      const cursor = append ? this.state.notificationsNextCursor : undefined;
      const res = await this.api.projects.listNotifications({
        workspaceId: input.workspaceId ?? this.state.workspaceId,
        unreadOnly: input.unreadOnly ?? false,
        ...(cursor ? { cursor } : {}),
        limit: input.limit ?? 50,
      });
      const existing = append ? this.state.notifications : [];
      const map = new Map(existing.map((n) => [n.id, n]));
      for (const n of res.notifications) map.set(n.id, n);
      const merged = [...map.values()].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
      );
      this.set({
        notifications: merged,
        notificationsUnread: res.unreadCount,
        notificationsNextCursor: res.nextCursor,
      });
      return { ok: true, data: res.notifications };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ notifications: false });
    }
  }

  async markNotificationsRead(input: {
    ids?: string[];
    all?: boolean;
    throughCreatedAt?: string;
  }): Promise<ActionResult<number>> {
    try {
      const res = await this.api.projects.markNotificationsRead(input);
      const now = new Date().toISOString();
      this.set({
        notifications: this.state.notifications.map((n) => {
          if (n.readAt) return n;
          if (
            input.all === true ||
            (input.ids && input.ids.includes(n.id)) ||
            (input.throughCreatedAt !== undefined &&
              n.createdAt <= input.throughCreatedAt)
          ) {
            return { ...n, readAt: now, version: n.version + 1 };
          }
          return n;
        }),
        notificationsUnread: res.unreadCount,
      });
      return { ok: true, data: res.unreadCount };
    } catch (error) {
      return this.fail(error);
    }
  }

  async searchTasks(
    input: Omit<SearchTasksRequest, "cursor"> & { append?: boolean },
  ): Promise<ActionResult<TaskSearchHit[]>> {
    if (!this.api.search.searchTasks) {
      return this.fail({
        reason: "not_implemented",
        message: "Task search is unavailable",
      });
    }
    this.patchLoading({ search: true });
    this.set({ searchQuery: input.query });
    try {
      const cursor = input.append ? this.state.searchNextCursor : undefined;
      const res = await this.api.search.searchTasks({
        query: input.query,
        ...(input.workspaceId !== undefined
          ? { workspaceId: input.workspaceId }
          : {}),
        ...(input.projectId !== undefined
          ? { projectId: input.projectId }
          : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
        ...(cursor ? { cursor } : {}),
      });
      const hits = input.append
        ? [...this.state.searchResults, ...res.tasks]
        : res.tasks;
      const dedup = new Map(hits.map((h) => [h.id, h]));
      this.set({
        searchResults: [...dedup.values()],
        searchNextCursor: res.nextCursor,
      });
      return { ok: true, data: res.tasks };
    } catch (error) {
      return this.fail(error);
    } finally {
      this.patchLoading({ search: false });
    }
  }

  clearSearch(): void {
    this.set({
      searchQuery: "",
      searchResults: [],
      searchNextCursor: undefined,
    });
  }
}
