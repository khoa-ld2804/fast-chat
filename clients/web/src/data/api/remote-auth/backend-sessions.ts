/* Session listing, revocation, logout, and preview backend operations. */
import type { ChatApi } from "../../../core/api/types.ts";
import { setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { run } from "./errors.ts";
import { parseIsoMs, toSessionInfo } from "./mappers.ts";

export function createSessionOperations(
  api: ChatApi,
): Pick<
  RemoteAuthBackend,
  | "logout"
  | "logoutAll"
  | "listSessions"
  | "revokeSession"
  | "refreshSession"
  | "previewOutbox"
  | "previewTotpForCurrent"
> {
  return {
    async logout() {
      try {
        await api.session.logout();
      } catch {
        /* clear local session regardless */
      }
      setAuthToken(null);
    },

    logoutAll() {
      return run(async () => {
        await api.session.logoutAll();
        setAuthToken(null);
        return null;
      });
    },

    listSessions() {
      return run(async () => {
        const res = await api.session.listSessions();
        return res.sessions.map(toSessionInfo);
      });
    },

    revokeSession(sessionId) {
      return run(async () => {
        await api.session.revokeSession({ sessionId });
        return null;
      });
    },

    refreshSession() {
      return run(async () => {
        const res = await api.session.refreshSession();
        setAuthToken(res.token);
        return { token: res.token, expiresAt: parseIsoMs(res.expiresAt) };
      });
    },

    previewOutbox() {
      return [];
    },

    previewTotpForCurrent() {
      return null;
    },
  };
}
