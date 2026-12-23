import type { ChatApi } from "../../../core/api/types";
import { rpc } from "./errors";
import { parseBigInt } from "./proto";
import { clients } from "./transport";

/* ------------------------- realtime gateway ---------------------------- */

export function createRemoteRealtimeApi(): ChatApi["realtime"] {
  return {
    subscribe(rooms, onEvent, projectIds = [], hooks) {
      let closed = false;
      let handle: {
        disconnect(): void;
      } | null = null;
      // Lazy import avoids a module cycle (realtime transport maps proto
      // events through this module's mappers).
      void import("../../realtime/remote.ts")
        .then(({ createRemoteRealtime }) => {
          if (closed) return;
          handle = createRemoteRealtime({
            rooms,
            projects: projectIds,
            fetchGrant: (roomIds, ids) => getRealtimeGrant(roomIds, ids),
            callbacks: {
              onEvent: (event) => {
                if (event.kind === "project.event") {
                  onEvent({ kind: "project", event: event.event });
                  return;
                }
                if (event.kind === "project.access") {
                  onEvent({
                    kind: "user",
                    event: {
                      version: 1,
                      type: "project_access_changed",
                      sentAtMs: event.atMs,
                      projectAccessChanged: {
                        projectId: event.projectId,
                        workspaceId: event.workspaceId,
                        access: event.access,
                        reason: event.reason,
                      },
                    },
                  });
                }
              },
              onSubscribed: (channel) => hooks?.onSubscribed?.(channel),
            },
          });
        })
        .catch(() => {});
      return () => {
        closed = true;
        handle?.disconnect();
        handle = null;
      };
    },
    async sendTyping(req) {
      await rpc(() =>
        clients().realtime.sendTyping({
          roomId: req.roomId,
          typing: req.typing,
        }),
      );
      return {};
    },
    async getPresence(req) {
      const res = await rpc(() =>
        clients().realtime.getPresence({ roomId: req.roomId }),
      );
      return {
        roomId: res.roomId,
        userIds: res.userIds,
        updatedAtMs: parseBigInt(res.updatedAtMs),
      };
    },
  };
}

/** Mint a short-lived Centrifugo connection + channel token bundle. */
export async function getRealtimeGrant(
  roomIds: string[],
  projectIds: string[] = [],
): Promise<{
  wsUrl: string;
  token: string;
  channelTokens: Record<string, string>;
  expiresAtMs: number;
}> {
  const res = await rpc(() =>
    clients().realtime.getRealtimeToken({ roomIds, projectIds }),
  );
  const channelTokens: Record<string, string> = {};
  for (const entry of res.channelTokens)
    channelTokens[entry.channel] = entry.token;
  return {
    wsUrl: res.wsUrl,
    token: res.token,
    channelTokens,
    expiresAtMs: parseBigInt(res.expiresAtMs),
  };
}
