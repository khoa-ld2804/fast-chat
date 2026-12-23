import { apiErrors } from "../../../core/api/index.ts";
import type {
  Attachment,
  CompleteUploadRequest,
  CreateUploadRequest,
  SearchTasksRequest,
} from "../../../core/api/types.ts";
import { clone, codePointLength, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const attachmentMethods = {
  /* ---------------- AttachmentService ---------------- */

  async createUpload(req: CreateUploadRequest): Promise<{
    attachmentId: string;
    uploadUrl: string;
    method: string;
    headers: Record<string, string>;
    expiresAt: string;
  }> {
    await this.arrive();
    const userId = this.requireUserId();
    const filename = (req.filename ?? "").trim();
    if (!filename)
      throw apiErrors.invalidArgument("Filename is required", "filename");
    if (codePointLength(filename) > 255) {
      throw apiErrors.invalidArgument("Filename is too long", "filename");
    }
    const contentType = (req.contentType ?? "").trim();
    if (!contentType)
      throw apiErrors.invalidArgument(
        "Content type is required",
        "contentType",
      );
    const size = req.size ?? 0;
    if (!Number.isFinite(size) || size <= 0) {
      throw apiErrors.invalidArgument("File size must be positive", "size");
    }
    if (size > 25 * 1024 * 1024) {
      throw apiErrors.invalidArgument(
        "File exceeds 25 MB limit",
        "size",
        25 * 1024 * 1024,
      );
    }
    if (req.roomId) this.roomForMember(req.roomId, userId);
    const attachmentId = this.nextId("att");
    const kind: Attachment["kind"] = contentType.startsWith("image/")
      ? "image"
      : contentType.startsWith("audio/") || contentType.startsWith("video/")
        ? "voice"
        : "file";
    const now = this.nowMs();
    const attachment: Attachment = {
      id: attachmentId,
      filename,
      contentType,
      size,
      status: "pending",
      downloadUrl: `mock://files/${attachmentId}/${encodeURIComponent(filename)}`,
      kind,
      ...(kind === "voice" ? { durationMs: 1000 } : {}),
      progress: 0,
      createdAt: iso(now),
    };
    this.state.uploads[attachmentId] = {
      attachment,
      userId,
      roomId: req.roomId,
    };
    this.persist();
    return {
      attachmentId,
      uploadUrl: `mock://uploads/${attachmentId}`,
      method: "PUT",
      headers: { "content-type": contentType },
      expiresAt: iso(now + 15 * 60 * 1000),
    };
  },

  async completeUpload(req: CompleteUploadRequest): Promise<Attachment> {
    await this.arrive();
    const userId = this.requireUserId();
    const upload = this.state.uploads[req.attachmentId];
    if (!upload || upload.userId !== userId)
      throw apiErrors.notFound("Upload not found");
    if (upload.attachment.status === "ready") return clone(upload.attachment);
    if (upload.attachment.status === "deleted")
      throw apiErrors.notFound("Upload not found");
    upload.attachment.status = "ready";
    upload.attachment.progress = 100;
    this.persist();
    return clone(upload.attachment);
  },

  async searchTasks(req: SearchTasksRequest) {
    await this.arrive();
    this.requireUserId();
    return this.projectsBackend.searchTasks(req);
  },
} satisfies ThisType<MockBackendInternal>;
