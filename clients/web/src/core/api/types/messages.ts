/* Message, attachment metadata, reaction, and pin contracts. */

import type { AttachmentStatus, EmptyResponse, MessageKind } from "./common";

export interface Attachment {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  status: AttachmentStatus;
  downloadUrl: string;
  width?: number;
  height?: number;
  createdAt: string;
  kind?: "image" | "file" | "voice";
  durationMs?: number;
  /** Client mock upload progress 0..100 while pending. */
  progress?: number;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine?: boolean;
}

export interface ToggleMessageReactionRequest {
  messageId: string;
  emoji: string;
}

export interface ToggleMessageReactionResponse {
  message: Message;
}

export interface Message {
  id: string;
  roomId: string;
  roomSeq: number;
  senderId: string;
  clientMessageId: string;
  kind: MessageKind;
  text: string;
  attachments: Attachment[];
  replyToMessageId?: string;
  createdAt: string;
  editedAt?: string;
  deletedAt?: string;
  /** Preview extensions for reactions/pinning. */
  reactions?: Reaction[];
  pinned?: boolean;
}

export interface SendMessageRequest {
  roomId: string;
  clientMessageId: string;
  kind?: MessageKind;
  text: string;
  attachmentIds?: string[];
  replyToMessageId?: string;
}

export interface EditMessageRequest {
  messageId: string;
  text: string;
  clientRequestId?: string;
}

export interface DeleteMessageRequest {
  messageId: string;
  clientRequestId?: string;
}

export type DeleteMessageResponse = EmptyResponse;

export interface GetHistoryRequest {
  roomId: string;
  afterSeq?: number;
  beforeSeq?: number;
  limit?: number;
}

export interface GetHistoryResponse {
  messages: Message[];
  hasMore: boolean;
  firstSeq: number;
  lastSeq: number;
}

/** Mock/preview message moderation helpers (no proto RPC; local action parity). */
export interface PinMessageRequest {
  messageId: string;
  pinned: boolean;
  clientRequestId?: string;
}

export interface PinMessageResponse {
  message: Message;
}
