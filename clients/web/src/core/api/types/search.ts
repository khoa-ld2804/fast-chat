/* Message search request/response contracts. */

import type { Message } from "./messages";

export interface SearchMessagesRequest {
  /** Keyword query; supports Japanese via Lindera/IPADIC tokenization. */
  query: string;
  /** Optional filter: caller's-joined rooms in this workspace only. */
  workspaceId?: string;
  /** Default 25, max 50. */
  limit?: number;
  /** Opaque offset cursor from a previous response. */
  cursor?: string;
}

export interface MessageSearchHit {
  message: Message;
  /** BM25 relevance score (higher = better). */
  score: number;
  roomName: string;
  /** Plain-text excerpt around the match (message.text stays full text). */
  snippet: string;
}

export interface SearchMessagesResponse {
  hits: MessageSearchHit[];
  nextCursor?: string;
  tookMs: number;
}
