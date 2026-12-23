import type { attachmentMethods } from "./backend-attachments.ts";
import type { authMethods } from "./backend-auth.ts";
import type { documentMethods } from "./backend-documents.ts";
import type { forumCommentMethods } from "./backend-forum-comments.ts";
import type { forumPostMethods } from "./backend-forum-posts.ts";
import type { helperMethods } from "./backend-helpers.ts";
import type { infraMethods } from "./backend-infra.ts";
import type { messageMethods } from "./backend-messages.ts";
import type { mfaMethods } from "./backend-mfa.ts";
import type { passkeyMethods } from "./backend-passkeys.ts";
import type { previewMethods } from "./backend-preview.ts";
import type { realtimeMethods } from "./backend-realtime.ts";
import type { roomMethods } from "./backend-rooms.ts";
import type { sessionMethods } from "./backend-session.ts";
import type { workspaceMethods } from "./backend-workspaces.ts";

type AttachmentMethods = typeof attachmentMethods;
type AuthMethods = typeof authMethods;
type DocumentMethods = typeof documentMethods;
type ForumCommentMethods = typeof forumCommentMethods;
type ForumPostMethods = typeof forumPostMethods;
type HelperMethods = typeof helperMethods;
type InfraMethods = typeof infraMethods;
type MessageMethods = typeof messageMethods;
type MfaMethods = typeof mfaMethods;
type PasskeyMethods = typeof passkeyMethods;
type PreviewMethods = typeof previewMethods;
type RealtimeMethods = typeof realtimeMethods;
type RoomMethods = typeof roomMethods;
type SessionMethods = typeof sessionMethods;
type WorkspaceMethods = typeof workspaceMethods;

export interface BackendMethods
  extends
    AttachmentMethods,
    AuthMethods,
    DocumentMethods,
    ForumCommentMethods,
    ForumPostMethods,
    HelperMethods,
    InfraMethods,
    MessageMethods,
    MfaMethods,
    PasskeyMethods,
    PreviewMethods,
    RealtimeMethods,
    RoomMethods,
    SessionMethods,
    WorkspaceMethods {}
