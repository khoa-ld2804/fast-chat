/* Shared API primitives: cross-domain enums and the proto empty response. */

export type RoomKind =
  | "unspecified"
  | "group"
  | "direct"
  | "forum"
  | "document";
export type MemberRole = "member" | "admin" | "owner";
export type PresenceStatus = "online" | "idle" | "dnd" | "offline";
export type MessageKind = "text" | "image" | "file" | "audio" | "system";
export type AttachmentStatus = "pending" | "ready" | "deleted";
export type AuthMethod = "password" | "passkey" | "oidc";
export type MfaMethod = "totp" | "recovery_code";
export type PasskeyPurpose = "login" | "step_up";
export type ForumTargetType = "post" | "comment";
export type ForumVoteValue = "up" | "down" | "none";
export type ForumPostSort = "top" | "new";
export type EventType =
  | "message_created"
  | "message_updated"
  | "message_deleted"
  | "room_updated"
  | "forum_post_created"
  | "forum_post_updated"
  | "forum_post_deleted"
  | "forum_comment_created"
  | "forum_comment_updated"
  | "forum_comment_deleted"
  | "forum_vote_updated"
  | "document_updated";
export type UserEventType =
  | "read_state_updated"
  | "session_revoked"
  | "membership_changed"
  | "notification_summary"
  | "project_access_changed";

/** Proto empty response payload. */
export type EmptyResponse = Record<string, never>;
