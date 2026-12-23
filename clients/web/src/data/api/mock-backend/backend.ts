import { MockChatBackendCore } from "./backend-core.ts";
import { attachmentMethods } from "./backend-attachments.ts";
import { authMethods } from "./backend-auth.ts";
import { documentMethods } from "./backend-documents.ts";
import { forumCommentMethods } from "./backend-forum-comments.ts";
import { forumPostMethods } from "./backend-forum-posts.ts";
import { helperMethods } from "./backend-helpers.ts";
import { infraMethods } from "./backend-infra.ts";
import { messageMethods } from "./backend-messages.ts";
import { mfaMethods } from "./backend-mfa.ts";
import { passkeyMethods } from "./backend-passkeys.ts";
import { previewMethods } from "./backend-preview.ts";
import { realtimeMethods } from "./backend-realtime.ts";
import { roomMethods } from "./backend-rooms.ts";
import { sessionMethods } from "./backend-session.ts";
import { workspaceMethods } from "./backend-workspaces.ts";

function installMethods(target: object, ...sets: object[]): void {
  for (const set of sets) {
    for (const [name, descriptor] of Object.entries(
      Object.getOwnPropertyDescriptors(set),
    )) {
      Object.defineProperty(target, name, { ...descriptor, enumerable: false });
    }
  }
}

export class MockChatBackend extends MockChatBackendCore {}

installMethods(
  MockChatBackend.prototype,
  attachmentMethods,
  authMethods,
  documentMethods,
  forumCommentMethods,
  forumPostMethods,
  helperMethods,
  infraMethods,
  messageMethods,
  mfaMethods,
  passkeyMethods,
  previewMethods,
  realtimeMethods,
  roomMethods,
  sessionMethods,
  workspaceMethods,
);
