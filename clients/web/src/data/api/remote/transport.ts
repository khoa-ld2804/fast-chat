import { createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  AttachmentService,
  AuthService,
  DocumentService,
  ForumService,
  MessageService,
  ProjectService,
  RoomService,
  SearchService,
  SessionService,
  WorkspaceService,
} from "../../../gen/chat/v1/chat_pb";
import { RealtimeService } from "../../../gen/chat/v1/events_pb";
import type { AuthResult } from "../../../core/api/types";
import {
  getAuthToken,
  resolveChatApiUrl,
  setAuthToken,
} from "../remote-config";

/* --------------------------- transport wiring ------------------------- */

let transportCache: {
  url: string;
  client: ReturnType<typeof buildClients>;
} | null = null;

function buildClients(baseUrl: string) {
  const transport = createConnectTransport({
    baseUrl,
    interceptors: [
      (next) => async (req) => {
        const token = getAuthToken();
        if (token) req.header.set("Authorization", `Bearer ${token}`);
        return next(req);
      },
    ],
  });
  return {
    auth: createClient(AuthService, transport),
    session: createClient(SessionService, transport),
    rooms: createClient(RoomService, transport),
    messages: createClient(MessageService, transport),
    forum: createClient(ForumService, transport),
    docs: createClient(DocumentService, transport),
    attachments: createClient(AttachmentService, transport),
    realtime: createClient(RealtimeService, transport),
    search: createClient(SearchService, transport),
    workspaces: createClient(WorkspaceService, transport),
    projects: createClient(ProjectService, transport),
  };
}

export function clients() {
  const url = resolveChatApiUrl();
  if (!transportCache || transportCache.url !== url) {
    transportCache = { url, client: buildClients(url) };
  }
  return transportCache.client;
}

export function rememberSession(result: AuthResult): AuthResult {
  if (result.session?.token) setAuthToken(result.session.token);
  return result;
}
