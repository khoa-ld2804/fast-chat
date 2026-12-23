import { ChatApiError } from "../../../core/api/errors";

/** Upload bytes to a presigned RustFS URL returned by CreateUpload. */
export async function putUpload(
  upload: {
    uploadUrl: string;
    method: string;
    headers: Record<string, string>;
  },
  file: Blob,
): Promise<void> {
  const res = await fetch(upload.uploadUrl, {
    method: upload.method || "PUT",
    headers: upload.headers,
    body: file,
  });
  if (!res.ok) {
    throw new ChatApiError("unavailable", `Upload failed (${res.status})`, {
      retryable: true,
    });
  }
}
