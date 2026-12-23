/* Mock Projects domain: sections and labels CRUD, reorder, and delete with task move/rebalance. */
import type {
  CreateLabelRequest,
  CreateSectionRequest,
  DeleteLabelRequest,
  DeleteSectionRequest,
  EmptyResponse,
  Label,
  MoveSectionRequest,
  ProjectSection,
  UpdateLabelRequest,
  UpdateSectionRequest,
} from "../../../core/projects/types.ts";
import {
  PROJECT_LABELS_MAX,
  PROJECT_SECTIONS_MAX,
  SECTION_NAME_MAX,
  LABEL_NAME_MAX,
} from "../../../core/projects/types.ts";
import {
  rankAfter,
  rankForPlacement,
  rebalanceRanks,
} from "../../../core/projects/rank.ts";
import {
  checkSectionDelete,
  planSectionMove,
} from "../../../core/projects/move.ts";
import {
  trimNfc,
  validateLabelName,
  validateLabelTone,
  validateSectionKind,
  validateSectionName,
} from "../../../core/projects/validation.ts";
import { clone, invalid, notFound, pmError } from "./helpers.ts";
import { ProjectMembersDomain } from "./project-members.ts";

export abstract class StructureDomain extends ProjectMembersDomain {
  createSection(req: CreateSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("createSection", req.clientRequestId, () => {
      const { project } = this.requirePerm(
        req.projectId,
        userId,
        "manageSections",
      );
      const nameError = validateSectionName(req.name);
      if (nameError)
        throw invalid(
          "invalid_section_name",
          nameError,
          "name",
          SECTION_NAME_MAX,
        );
      const kindError = validateSectionKind(req.kind);
      if (kindError) throw invalid("invalid_section_kind", kindError, "kind");
      const sections = this.sortedSections(project.id);
      if (sections.length >= PROJECT_SECTIONS_MAX) {
        throw pmError("section_limit_reached", "Section limit reached", {
          limit: PROJECT_SECTIONS_MAX,
        });
      }
      const name = trimNfc(req.name);
      if (sections.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
        throw pmError("section_name_exists", "Section name already exists", {
          field: "name",
        });
      }
      const afterId = req.afterSectionId ?? null;
      let rank: string;
      if (afterId && !sections.some((s) => s.id === afterId)) {
        throw pmError("conflict", "Anchor section vanished", {
          retryable: true,
        });
      }
      const ordered = sections.map((s) => ({ id: s.id, rank: s.rank }));
      if (afterId === null) {
        const first = ordered[0]?.rank ?? null;
        rank = rankForPlacement(ordered, "", null) ?? rankAfter(null);
        void first;
      } else {
        const idx = ordered.findIndex((s) => s.id === afterId);
        const prev = idx >= 0 ? ordered[idx].rank : null;
        const next =
          idx >= 0 && idx + 1 < ordered.length ? ordered[idx + 1].rank : null;
        try {
          rank = rankForPlacement(ordered, "", afterId) ?? rankAfter(prev);
        } catch {
          const seq = [...sections];
          const insertAt = idx + 1;
          const placeholder = { id: "__new__", kind: "todo" as const };
          const rebalancedOrder = [
            ...seq.slice(0, insertAt).map((s) => s.id),
            placeholder.id,
            ...seq.slice(insertAt).map((s) => s.id),
          ];
          const map = rebalanceRanks(rebalancedOrder);
          for (const s of seq) {
            s.rank = map[s.id];
            s.version += 1;
            s.updatedAt = this.iso();
          }
          rank = map.__new__;
        }
        void next;
      }
      const now = this.iso();
      const section: ProjectSection = {
        id: this.id("sec"),
        projectId: project.id,
        name,
        kind: req.kind,
        rank,
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.sections[section.id] = section;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "section_created", {
        section: this.sectionView(section),
      });
      this.commit();
      return this.sectionView(section);
    });
  }

  private sectionWithAccess(sectionId: string, userId: string) {
    const section = this.state.sections[sectionId];
    if (!section) throw notFound("section_not_found", "Section not found");
    const access = this.requirePerm(
      section.projectId,
      userId,
      "manageSections",
    );
    return { section, ...access };
  }

  updateSection(req: UpdateSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("updateSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(
        req.sectionId,
        userId,
      );
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      if (req.name !== undefined) {
        const nameError = validateSectionName(req.name);
        if (nameError)
          throw invalid(
            "invalid_section_name",
            nameError,
            "name",
            SECTION_NAME_MAX,
          );
        const name = trimNfc(req.name);
        const clash = this.sortedSections(project.id).some(
          (s) =>
            s.id !== section.id && s.name.toLowerCase() === name.toLowerCase(),
        );
        if (clash)
          throw pmError("section_name_exists", "Section name already exists", {
            field: "name",
          });
        section.name = name;
      }
      if (req.kind !== undefined && req.kind !== section.kind) {
        const kindError = validateSectionKind(req.kind);
        if (kindError) throw invalid("invalid_section_kind", kindError, "kind");
        const sameKind = this.sortedSections(project.id).filter(
          (s) => s.id !== section.id && s.kind === section.kind,
        );
        if (sameKind.length === 0) {
          throw pmError(
            "last_section_required",
            "Each kind must keep at least one section",
          );
        }
        section.kind = req.kind;
        // Completion is derived from section kind; update tasks in section.
        for (const task of this.sortedTasksInSection(section.id)) {
          if (req.kind === "done" && !task.completedAt) {
            task.completedAt = this.iso();
            task.version += 1;
            task.updatedAt = this.iso();
          } else if (req.kind !== "done" && task.completedAt) {
            task.completedAt = null;
            task.version += 1;
            task.updatedAt = this.iso();
          }
        }
      }
      section.version += 1;
      section.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = section.updatedAt;
      this.emit(project, "section_updated", {
        section: this.sectionView(section),
      });
      this.commit();
      return this.sectionView(section);
    });
  }

  moveSection(req: MoveSectionRequest): ProjectSection {
    const userId = this.caller();
    return this.idem("moveSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(
        req.sectionId,
        userId,
      );
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      const sections = this.sortedSections(project.id);
      const afterId = req.afterSectionId ? req.afterSectionId : null;
      const plan = planSectionMove(
        sections,
        section.id,
        afterId,
        req.baseVersion,
      );
      if (!plan.ok) {
        if (plan.reason === "anchor_not_found") {
          throw pmError("conflict", "Anchor section vanished", {
            retryable: true,
          });
        }
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: plan.currentRevision,
        });
      }
      if (plan.rebalance) {
        for (const s of sections) {
          if (s.id === section.id) continue;
          if (plan.rebalance[s.id]) s.rank = plan.rebalance[s.id];
        }
      }
      section.rank = plan.rank;
      section.version += 1;
      section.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = section.updatedAt;
      this.emit(project, "section_updated", {
        section: this.sectionView(section),
      });
      this.commit();
      return this.sectionView(section);
    });
  }

  deleteSection(req: DeleteSectionRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteSection", req.clientRequestId, () => {
      const { section, project } = this.sectionWithAccess(
        req.sectionId,
        userId,
      );
      if (req.baseVersion !== section.version) {
        throw pmError("version_conflict", "Section changed on another device", {
          code: "failed_precondition",
          currentRevision: section.version,
        });
      }
      const sections = this.sortedSections(project.id);
      const tasks = Object.values(this.state.tasks).filter(
        (t) => t.projectId === project.id && !t.deletedAt,
      );
      const targetId = req.targetSectionId || null;
      const check = checkSectionDelete(sections, tasks, section.id, targetId);
      if (!check.ok) {
        if (check.reason === "last_section_required") {
          throw pmError(
            "last_section_required",
            "Each kind must keep at least one section",
          );
        }
        if (check.reason === "section_not_empty") {
          throw pmError(
            "section_not_empty",
            "Choose a section for the remaining tasks",
            {
              field: "targetSectionId",
            },
          );
        }
        if (check.reason === "section_not_found") {
          throw notFound("section_not_found", "Section not found");
        }
        throw invalid(
          "invalid_target_section",
          "Invalid target section",
          "targetSectionId",
        );
      }
      const target = targetId ? this.state.sections[targetId] : null;
      if (target) {
        const existing = this.sortedTasksInSection(target.id);
        let lastRank: string | null = existing.at(-1)?.rank ?? null;
        for (const task of this.sortedTasksInSection(section.id)) {
          lastRank = rankAfter(lastRank);
          task.sectionId = target.id;
          task.rank = lastRank;
          task.version += 1;
          task.updatedAt = this.iso();
          const shouldComplete = target.kind === "done";
          const wasComplete = !!task.completedAt;
          if (shouldComplete && !wasComplete) task.completedAt = this.iso();
          if (!shouldComplete && wasComplete) task.completedAt = null;
          this.emit(project, "task_moved", {
            task: this.taskView(task, userId),
          });
        }
      }
      delete this.state.sections[section.id];
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "section_deleted", {
        sectionDeleted: {
          id: section.id,
          projectId: project.id,
          version: section.version + 1,
          ...(targetId ? { targetSectionId: targetId } : {}),
        },
      });
      this.commit();
      return {};
    });
  }

  createLabel(req: CreateLabelRequest): Label {
    const userId = this.caller();
    return this.idem("createLabel", req.clientRequestId, () => {
      const { project } = this.requirePerm(
        req.projectId,
        userId,
        "manageSections",
      );
      const nameError = validateLabelName(req.name);
      if (nameError)
        throw invalid("invalid_label_name", nameError, "name", LABEL_NAME_MAX);
      const toneError = validateLabelTone(req.tone ?? "neutral");
      if (toneError) throw invalid("invalid_label_tone", toneError, "tone");
      const labels = Object.values(this.state.labels).filter(
        (l) => l.projectId === project.id,
      );
      if (labels.length >= PROJECT_LABELS_MAX) {
        throw pmError("label_limit_reached", "Label limit reached", {
          limit: PROJECT_LABELS_MAX,
        });
      }
      const name = trimNfc(req.name);
      if (labels.some((l) => l.name.toLowerCase() === name.toLowerCase())) {
        throw pmError("label_name_exists", "Label name already exists", {
          field: "name",
        });
      }
      const now = this.iso();
      const label: Label = {
        id: this.id("lbl"),
        projectId: project.id,
        name,
        tone: req.tone ?? "neutral",
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.state.labels[label.id] = label;
      project.version += 1;
      project.updatedAt = now;
      this.emit(project, "label_created", { label: clone(label) });
      this.commit();
      return clone(label);
    });
  }

  private labelWithAccess(labelId: string, userId: string) {
    const label = this.state.labels[labelId];
    if (!label) throw notFound("label_not_found", "Label not found");
    const access = this.requirePerm(label.projectId, userId, "manageSections");
    return { label, ...access };
  }

  updateLabel(req: UpdateLabelRequest): Label {
    const userId = this.caller();
    return this.idem("updateLabel", req.clientRequestId, () => {
      const { label, project } = this.labelWithAccess(req.labelId, userId);
      if (req.baseVersion !== label.version) {
        throw pmError("version_conflict", "Label changed on another device", {
          code: "failed_precondition",
          currentRevision: label.version,
        });
      }
      if (req.name !== undefined) {
        const nameError = validateLabelName(req.name);
        if (nameError)
          throw invalid(
            "invalid_label_name",
            nameError,
            "name",
            LABEL_NAME_MAX,
          );
        const name = trimNfc(req.name);
        const clash = Object.values(this.state.labels).some(
          (l) =>
            l.projectId === label.projectId &&
            l.id !== label.id &&
            l.name.toLowerCase() === name.toLowerCase(),
        );
        if (clash)
          throw pmError("label_name_exists", "Label name already exists", {
            field: "name",
          });
        label.name = name;
      }
      if (req.tone !== undefined) {
        const toneError = validateLabelTone(req.tone);
        if (toneError) throw invalid("invalid_label_tone", toneError, "tone");
        label.tone = req.tone;
      }
      label.version += 1;
      label.updatedAt = this.iso();
      project.version += 1;
      project.updatedAt = label.updatedAt;
      this.emit(project, "label_updated", { label: clone(label) });
      this.commit();
      return clone(label);
    });
  }

  deleteLabel(req: DeleteLabelRequest): EmptyResponse {
    const userId = this.caller();
    return this.idem("deleteLabel", req.clientRequestId, () => {
      const { label, project } = this.labelWithAccess(req.labelId, userId);
      delete this.state.labels[label.id];
      let touched = false;
      for (const task of Object.values(this.state.tasks)) {
        if (task.projectId !== project.id || !task.labelIds.includes(label.id))
          continue;
        task.labelIds = task.labelIds.filter((id) => id !== label.id);
        task.version += 1;
        task.updatedAt = this.iso();
        touched = true;
        this.emit(project, "task_updated", {
          task: this.taskView(task, userId),
        });
      }
      project.version += 1;
      project.updatedAt = this.iso();
      this.emit(project, "label_deleted", {
        labelDeleted: {
          id: label.id,
          projectId: project.id,
          version: label.version + 1,
        },
      });
      void touched;
      this.commit();
      return {};
    });
  }
}
