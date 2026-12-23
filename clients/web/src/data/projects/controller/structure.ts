/* Projects controller domain: section and label mutations. */
import { toProjectError } from "../../../core/projects/version.ts";
import type {
  CreateLabelRequest,
  CreateSectionRequest,
  DeleteLabelRequest,
  Label,
  ProjectSection,
  UpdateLabelRequest,
  UpdateSectionRequest,
} from "../../../core/projects/types.ts";
import type { ActionResult } from "./state.ts";
import { WorkspaceDomain } from "./workspace.ts";

export abstract class StructureDomain extends WorkspaceDomain {
  /* ---------------- sections & labels ---------------- */

  async createSection(
    input: Omit<CreateSectionRequest, "clientRequestId">,
  ): Promise<ActionResult<ProjectSection>> {
    const projectId = input.projectId || this.state.activeProjectId || "";
    try {
      const section = await this.api.projects.createSection({
        ...input,
        projectId,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(section);
      return { ok: true, data: section };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateSection(
    input: Omit<UpdateSectionRequest, "clientRequestId">,
  ): Promise<ActionResult<ProjectSection>> {
    try {
      const section = await this.api.projects.updateSection({
        ...input,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(section);
      if (input.kind !== undefined) {
        void this.refreshTasksAfterStructureChange();
      }
      return { ok: true, data: section };
    } catch (error) {
      const result = this.fail<ProjectSection>(
        error,
        "section",
        input.sectionId,
        input.baseVersion,
      );
      return result;
    }
  }

  async moveSection(
    sectionId: string,
    afterSectionId: string | null,
  ): Promise<ActionResult<ProjectSection>> {
    const section = this.state.view?.sections.find((s) => s.id === sectionId);
    if (!section)
      return this.fail({
        reason: "section_not_found",
        message: "Section not found",
      });
    try {
      const updated = await this.api.projects.moveSection({
        sectionId,
        baseVersion: section.version,
        afterSectionId,
        clientRequestId: this.nextRequestId("sec"),
      });
      this.upsertSection(updated);
      return { ok: true, data: updated };
    } catch (error) {
      const result = this.fail<ProjectSection>(
        error,
        "section",
        sectionId,
        section.version,
      );
      if (toProjectError(error).reason === "version_conflict")
        await this.refreshProject();
      return result;
    }
  }

  async deleteSection(
    sectionId: string,
    targetSectionId?: string,
  ): Promise<ActionResult<Record<string, never>>> {
    const section = this.state.view?.sections.find((s) => s.id === sectionId);
    if (!section)
      return this.fail({
        reason: "section_not_found",
        message: "Section not found",
      });
    try {
      const data = await this.api.projects.deleteSection({
        sectionId,
        baseVersion: section.version,
        clientRequestId: this.nextRequestId("sec"),
        ...(targetSectionId ? { targetSectionId } : {}),
      });
      await this.refreshProject();
      return { ok: true, data };
    } catch (error) {
      return this.fail(error, "section", sectionId, section.version);
    }
  }

  async createLabel(
    input: Omit<CreateLabelRequest, "clientRequestId">,
  ): Promise<ActionResult<Label>> {
    try {
      const label = await this.api.projects.createLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view && view.project.id === input.projectId) {
        this.set({ view: { ...view, labels: [...view.labels, label] } });
      }
      return { ok: true, data: label };
    } catch (error) {
      return this.fail(error);
    }
  }

  async updateLabel(
    input: Omit<UpdateLabelRequest, "clientRequestId">,
  ): Promise<ActionResult<Label>> {
    try {
      const label = await this.api.projects.updateLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view) {
        this.set({
          view: {
            ...view,
            labels: view.labels.map((l) => (l.id === label.id ? label : l)),
          },
          tasks: this.state.tasks.map((t) => ({
            ...t,
            labels: t.labels?.map((l) => (l.id === label.id ? label : l)),
          })),
        });
      }
      return { ok: true, data: label };
    } catch (error) {
      return this.fail(error, "label", input.labelId, input.baseVersion);
    }
  }

  async deleteLabel(
    input: Omit<DeleteLabelRequest, "clientRequestId">,
  ): Promise<ActionResult<Record<string, never>>> {
    try {
      const data = await this.api.projects.deleteLabel({
        ...input,
        clientRequestId: this.nextRequestId("lbl"),
      });
      const view = this.state.view;
      if (view) {
        this.set({
          view: {
            ...view,
            labels: view.labels.filter((l) => l.id !== input.labelId),
          },
          tasks: this.state.tasks.map((t) => ({
            ...t,
            labelIds: t.labelIds.filter((id) => id !== input.labelId),
            labels: t.labels?.filter((l) => l.id !== input.labelId),
          })),
        });
      }
      return { ok: true, data };
    } catch (error) {
      return this.fail(error);
    }
  }
}
