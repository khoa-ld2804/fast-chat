import type { ChatApi } from "../../../core/api/types";
import { mapSearchMessagesResponse } from "./chat-mappers";
import { rpc } from "./errors";
import { mapTaskSearchHit } from "./project-mappers";
import { clients } from "./transport";

export function createRemoteSearchApi(): ChatApi["search"] {
  return {
    async searchMessages(req) {
      const res = await rpc(() =>
        clients().search.searchMessages({
          query: req.query,
          workspaceId: req.workspaceId ?? "",
          limit: req.limit ?? 0,
          cursor: req.cursor ?? "",
        }),
      );
      return mapSearchMessagesResponse(res);
    },
    async searchTasks(req) {
      const res = await rpc(() =>
        clients().search.searchTasks({
          query: req.query,
          workspaceId: req.workspaceId ?? "",
          projectId: req.projectId ?? "",
          limit: req.limit ?? 0,
          cursor: req.cursor ?? "",
        }),
      );
      return {
        tasks: res.hits.map(mapTaskSearchHit),
        ...(res.nextCursor ? { nextCursor: res.nextCursor } : {}),
      };
    },
  };
}
