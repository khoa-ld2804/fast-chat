import {
  ChatApiError,
  apiErrors,
  validateDocumentBody,
  validateDocumentTitle,
} from "../../../core/api/index.ts";
import type {
  Document,
  Room,
  UpdateDocumentRequest,
} from "../../../core/api/types.ts";
import { clone, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const documentMethods = {
  /* ---------------- DocumentService ---------------- */

  documentRoom(roomId: string, userId: string): Room {
    const room = this.roomForMember(roomId, userId);
    if (room.kind !== "document") {
      throw apiErrors.invalidArgument("Room is not a document", "roomId");
    }
    return room;
  },

  async getDocument(req: { roomId: string }): Promise<{ document: Document }> {
    await this.arrive();
    const userId = this.requireUserId();
    this.documentRoom(req.roomId, userId);
    const document = this.state.documents[req.roomId];
    if (!document) throw apiErrors.notFound("Document not found");
    return { document: clone(document) };
  },

  async updateDocument(
    req: UpdateDocumentRequest,
  ): Promise<{ document: Document }> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.documentRoom(req.roomId, userId);
    const document = this.state.documents[room.id];
    if (!document) throw apiErrors.notFound("Document not found");
    const titleError = validateDocumentTitle(req.title ?? "");
    if (titleError) throw apiErrors.invalidArgument(titleError, "title", 160);
    const bodyError = validateDocumentBody(req.bodyMarkdown ?? "");
    if (bodyError)
      throw apiErrors.invalidArgument(bodyError, "bodyMarkdown", 100_000);
    if (req.baseRevision !== document.revision) {
      throw new ChatApiError(
        "failed_precondition",
        "Document changed on another device",
        {
          field: "baseRevision",
          currentRevision: document.revision,
          retryable: true,
        },
      );
    }
    const seq = this.nextRoomSeq(room);
    document.title = req.title ?? "";
    document.bodyMarkdown = req.bodyMarkdown ?? "";
    document.revision += 1;
    document.updatedBy = userId;
    document.updatedAt = iso(this.nowMs());
    this.publishRoom(room.id, {
      type: "document_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      document: clone(document),
    });
    this.persist();
    return { document: clone(document) };
  },
} satisfies ThisType<MockBackendInternal>;
