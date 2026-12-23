/* Mock Projects domain: task checklist item add, update, and delete. */
import type {
  AddChecklistItemRequest,
  ChecklistItem,
  DeleteChecklistItemRequest,
  TaskVersionedResponse,
  UpdateChecklistItemRequest,
} from "../../../core/projects/types.ts";
import { CHECKLIST_PER_TASK_MAX } from "../../../core/projects/types.ts";
import { compareRank, rankAfter } from "../../../core/projects/rank.ts";
import {
  trimNfc,
  validateChecklistText,
} from "../../../core/projects/validation.ts";
import { clone, invalid, notFound, pmError } from "./helpers.ts";
import { TasksDomain } from "./tasks.ts";

export abstract class ChecklistDomain extends TasksDomain {
  addChecklistItem(req: AddChecklistItemRequest): ChecklistItem {
    const userId = this.caller();
    return this.idem("addChecklistItem", req.clientRequestId, () => {
      const { task, project, perms } = this.taskContext(req.taskId, userId);
      if (!perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      const err = validateChecklistText(req.text);
      if (err) throw invalid("invalid_checklist_text", err, "text", 200);
      const extra = (this.state.extras[task.id] ??= {
        checklist: [],
        links: [],
        attachmentIds: [],
        watchers: [],
      });
      if (extra.checklist.length >= CHECKLIST_PER_TASK_MAX) {
        throw pmError("checklist_limit_reached", "Checklist limit reached", {
          limit: CHECKLIST_PER_TASK_MAX,
        });
      }
      const lastRank =
        [...extra.checklist].sort(compareRank).at(-1)?.rank ?? null;
      const now = this.iso();
      const item: ChecklistItem = {
        id: this.id("chk"),
        taskId: task.id,
        text: trimNfc(req.text),
        done: false,
        rank: rankAfter(lastRank),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      extra.checklist.push(item);
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { ...clone(item), taskVersion: task.version };
    });
  }

  private checklistContext(itemId: string, userId: string) {
    for (const task of Object.values(this.state.tasks)) {
      const extra = this.state.extras[task.id];
      const item = extra?.checklist.find((c) => c.id === itemId);
      if (!item) continue;
      const access = this.projectAccess(task.projectId, userId);
      if (!access.perms.editTasks) {
        throw pmError(
          "project_permission_denied",
          "You do not have permission to do that",
          {
            code: "permission_denied",
          },
        );
      }
      return { task, item, extra, project: access.project };
    }
    throw notFound("checklist_not_found", "Checklist item not found");
  }

  updateChecklistItem(req: UpdateChecklistItemRequest): ChecklistItem {
    const userId = this.caller();
    return this.idem("updateChecklistItem", req.clientRequestId, () => {
      const { task, item, project } = this.checklistContext(req.itemId, userId);
      if (req.baseVersion !== item.version) {
        throw pmError(
          "version_conflict",
          "Checklist item changed on another device",
          {
            code: "failed_precondition",
            currentRevision: item.version,
          },
        );
      }
      if (req.text !== undefined) {
        const err = validateChecklistText(req.text);
        if (err) throw invalid("invalid_checklist_text", err, "text", 200);
        item.text = trimNfc(req.text);
      }
      if (req.done !== undefined) item.done = req.done;
      item.version += 1;
      item.updatedAt = this.iso();
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { ...clone(item), taskVersion: task.version };
    });
  }

  deleteChecklistItem(req: DeleteChecklistItemRequest): TaskVersionedResponse {
    const userId = this.caller();
    return this.idem("deleteChecklistItem", req.clientRequestId, () => {
      const { task, item, extra, project } = this.checklistContext(
        req.itemId,
        userId,
      );
      if (req.baseVersion !== item.version) {
        throw pmError(
          "version_conflict",
          "Checklist item changed on another device",
          {
            code: "failed_precondition",
            currentRevision: item.version,
          },
        );
      }
      extra.checklist = extra.checklist.filter((c) => c.id !== item.id);
      this.bumpTaskForDetail(task, project, userId);
      this.commit();
      return { taskVersion: task.version };
    });
  }
}
