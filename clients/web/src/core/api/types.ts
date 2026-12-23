/* Framework-agnostic, proto-shaped client API contracts.
 * Field names are camelCase versions of proto/chat/v1/*.proto; timestamps are
 * ISO-8601 strings, int64 ms/seq remain numbers. Pure TS, no Qwik/DOM.
 * Public barrel: domain contracts live under ./types/. */

export type { AppearancePreferences } from "../appearance/preferences";
export type * from "../projects/types";

export type { EmptyResponse } from "./types/common";
export type * from "./types/common";
export type * from "./types/auth";
export type * from "./types/sessions";
export type * from "./types/rooms";
export type * from "./types/messages";
export type * from "./types/forum";
export type * from "./types/documents";
export type * from "./types/attachments";
export type * from "./types/realtime";
export type * from "./types/search";
export type * from "./types/projects-api";
export type * from "./types/workspaces";
export type * from "./types/api-clients";
export type * from "./types/errors";
