/* Direct upload session contracts for attachments. */

export interface CreateUploadRequest {
  filename: string;
  contentType: string;
  size: number;
  roomId?: string;
}

export interface CreateUploadResponse {
  attachmentId: string;
  uploadUrl: string;
  method: string;
  headers: Record<string, string>;
  expiresAt: string;
}

export interface CompleteUploadRequest {
  attachmentId: string;
}
