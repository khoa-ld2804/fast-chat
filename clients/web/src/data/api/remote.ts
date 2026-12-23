/* Real ConnectRPC backend adapter. Implements the existing `ChatApi` surface
 * (core/api/types.ts) over generated protobuf-es v2 clients + Connect-Web.
 * Pure TS, SSR-safe at module load (no window/localStorage until called).
 * Modular implementation lives under ./remote/. */
import type { ChatApi } from "../../core/api/types";
import { createRemoteAuthApi, createRemoteSessionApi } from "./remote/api-auth";
import {
  createRemoteAttachmentsApi,
  createRemoteDocumentsApi,
  createRemoteForumApi,
} from "./remote/api-content";
import { createRemoteProjectsApi } from "./remote/api-projects";
import { createRemoteRealtimeApi } from "./remote/api-realtime";
import {
  createRemoteMessagesApi,
  createRemoteRoomsApi,
} from "./remote/api-rooms";
import { createRemoteSearchApi } from "./remote/api-search";
import { createRemoteWorkspacesApi } from "./remote/api-workspaces";

export function createRemoteChatApi(): ChatApi {
  return {
    auth: createRemoteAuthApi(),
    session: createRemoteSessionApi(),
    rooms: createRemoteRoomsApi(),
    messages: createRemoteMessagesApi(),
    forum: createRemoteForumApi(),
    documents: createRemoteDocumentsApi(),
    attachments: createRemoteAttachmentsApi(),
    realtime: createRemoteRealtimeApi(),
    search: createRemoteSearchApi(),
    workspaces: createRemoteWorkspacesApi(),
    projects: createRemoteProjectsApi(),
  } satisfies ChatApi;
}

export { mapConnectError } from "./remote/errors";
export {
  mapAttachment,
  mapDocument,
  mapForumComment,
  mapForumPost,
  mapMessage,
  mapReadState,
  mapRoom,
  mapSearchHit,
  mapSearchMessagesResponse,
  mapUser,
} from "./remote/chat-mappers";
export { getRealtimeGrant } from "./remote/api-realtime";
export {
  mapChecklistItem,
  mapLabel,
  mapNotification,
  mapProject,
  mapProjectEvent,
  mapProjectMember,
  mapProjectSection,
  mapProjectView,
  mapTask,
  mapTaskAttachment,
  mapTaskComment,
  mapTaskDetail,
  mapTaskLink,
  mapTaskSearchHit,
} from "./remote/project-mappers";
export { putUpload } from "./remote/uploads";
export { createRemoteProjectsApi };
export type { WorkspaceDirectoryView } from "../../core/api/types";
