/* Real attachment upload flow: CreateUpload -> presigned PUT -> CompleteUpload. */
import type { ChatApi } from "~/core/api/types";
import type { ChatAttachment } from "~/core/chat/types";
import { getMockApi } from "~/data/api/qwik";
import { putUpload } from "~/data/api/remote";

export interface UploadFileLike {
  name: string;
  type?: string;
  size: number;
}

const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/webm",
  "application/pdf",
  "text/plain",
  "application/octet-stream",
]);

export function normalizeUploadContentType(file: UploadFileLike): string {
  const raw = (file.type ?? "").trim().toLowerCase();
  if (raw && ALLOWED_TYPES.has(raw)) return raw;
  if (!raw) return "application/octet-stream";
  return raw;
}

/** Upload a file through the active backend and return a ready attachment. */
export async function uploadAttachment(
  file: File,
  roomId?: string,
  api: ChatApi = getMockApi(),
): Promise<ChatAttachment> {
  const contentType = normalizeUploadContentType(file);
  const created = await api.attachments.createUpload({
    filename: file.name,
    contentType,
    size: file.size,
    roomId,
  });
  await putUpload(
    {
      uploadUrl: created.uploadUrl,
      method: created.method,
      headers: created.headers,
    },
    file,
  );
  const done = await api.attachments.completeUpload({ attachmentId: created.attachmentId });
  const isImage = done.contentType.startsWith("image/");
  return {
    id: done.id,
    kind: isImage ? "image" : "file",
    name: done.filename,
    meta: done.size ? `${Math.max(1, Math.round(done.size / 1024))} KB` : undefined,
    status: "ready",
    progress: 100,
    sizeBytes: done.size,
    contentType: done.contentType,
    url: done.downloadUrl || undefined,
  };
}
