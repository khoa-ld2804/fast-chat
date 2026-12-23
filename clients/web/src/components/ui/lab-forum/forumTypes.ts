/** Shared forum domain types for votes, sort modes, reactions and nested comments. */

export type Vote = -1 | 0 | 1;
export type SortMode = "top" | "new";

export interface ForumReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface ForumComment {
  id: string;
  author: string;
  time: string;
  body: string;
  score: number;
  order: number;
  best?: boolean;
  deleted?: boolean;
  reactions?: ForumReaction[];
  replies?: ForumComment[];
}
