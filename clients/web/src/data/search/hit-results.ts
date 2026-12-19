/* Converts backend message search hits into global SearchResult rows while
 * preserving local snippet/relative-time behavior. Pure TS, no Qwik/DOM. */

import type { MessageSearchHit } from "../../core/api/types.ts";
import type { ChatUser } from "../../core/chat/types.ts";
import {
  makeSnippet,
  plainTextFromMarkdown,
  type SearchResult,
} from "../../core/search/index.ts";

function roomLabelFor(hit: MessageSearchHit): string {
  const raw = hit.roomName.trim() || hit.message.roomId;
  if (!raw) return "";
  if (raw.startsWith("#") || raw.startsWith("@")) return raw;
  return hit.message.roomId.startsWith("dm-") ? `@${raw}` : `#${raw}`;
}

function relativeLabel(iso: string, nowMs: number): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return "";
  const diff = Math.max(0, nowMs - time);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < 45_000) return "just now";
  if (diff < hour) return `${Math.max(1, Math.round(diff / minute))}m ago`;
  if (diff < day) return `${Math.max(1, Math.round(diff / hour))}h ago`;
  if (diff < 7 * day) return `${Math.max(1, Math.round(diff / day))}d ago`;
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function searchResultFromHit(
  hit: MessageSearchHit,
  users: Record<string, ChatUser>,
  terms: readonly string[],
  nowMs: number = Date.now(),
): SearchResult {
  const message = hit.message;
  const authorName = users[message.senderId]?.name ?? "Unknown member";
  const plain = plainTextFromMarkdown(message.text);
  const snippet = hit.snippet.trim() || makeSnippet(plain, terms, 220);
  const roomLabel = roomLabelFor(hit);
  return {
    id: `message:${message.id}`,
    kind: "message",
    title: authorName,
    snippet,
    meta: roomLabel,
    score: hit.score,
    terms,
    roomId: message.roomId,
    roomLabel,
    authorId: message.senderId,
    authorName,
    text: plain,
    time: relativeLabel(message.createdAt, nowMs),
  };
}

/** Backend message matches first, then local non-message results (deduped). */
export function mergeMessageHitResults(
  hits: readonly MessageSearchHit[],
  users: Record<string, ChatUser>,
  terms: readonly string[],
  localResults: readonly SearchResult[],
  nowMs: number = Date.now(),
): SearchResult[] {
  const messageResults = hits.map((hit) => searchResultFromHit(hit, users, terms, nowMs));
  const seen = new Set(messageResults.map((result) => result.id));
  const merged = [...messageResults];
  for (const result of localResults) {
    if (result.kind === "message" || seen.has(result.id)) continue;
    merged.push(result);
  }
  return merged;
}
