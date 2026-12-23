/* Email-registration, login, verification, and password backend operations. */
import type {
  AuthMe,
  LoginOutcome,
  SessionInfo,
} from "../../../core/auth/types.ts";
import type { ChatApi } from "../../../core/api/types.ts";
import { ChatApiError } from "../../../core/api/errors.ts";
import { setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { run } from "./errors.ts";
import { parseIsoMs, toAuthUser, toGrant, toSessionInfo } from "./mappers.ts";
import {
  readDeviceId,
  readPendingEmail,
  rememberPendingEmail,
} from "./storage.ts";

export function createEmailAuthOperations(
  api: ChatApi,
): Pick<
  RemoteAuthBackend,
  | "registerEmail"
  | "loginEmail"
  | "resume"
  | "verifyEmail"
  | "resendVerificationEmail"
  | "requestPasswordReset"
  | "resetPassword"
  | "changePassword"
> {
  return {
    registerEmail(input) {
      return run(async () => {
        await api.auth.registerEmail(input);
        rememberPendingEmail(input.email);
        return {};
      });
    },

    loginEmail(email, password, device) {
      return run(async (): Promise<LoginOutcome> => {
        const result = await api.auth.loginEmail({
          email,
          password,
          deviceId: device.deviceId || readDeviceId(),
          deviceName: device.deviceName || "Web",
        });
        if (result.session) {
          setAuthToken(result.session.token);
          return { kind: "session", grant: toGrant(result.session) };
        }
        if (result.mfa) {
          return {
            kind: "mfa",
            challenge: {
              challengeToken: result.mfa.challengeToken,
              expiresAt: parseIsoMs(result.mfa.expiresAt),
              methods: result.mfa.methods,
              email,
            },
          };
        }
        throw new ChatApiError("invalid_request", "Unexpected login response");
      });
    },

    resume(token) {
      void token;
      return run(async () => {
        const user = await api.session.getMe();
        let sessions: SessionInfo[] = [];
        try {
          const listed = await api.session.listSessions();
          sessions = listed.sessions.map(toSessionInfo);
        } catch {
          /* listSessions may be unavailable; synthesize the current session */
        }
        const current = sessions.find((s) => s.current) ?? sessions[0];
        let stepUpExpiresAt = 0;
        try {
          const status = await api.auth.getMfaStatus();
          if (status.stepUpExpiresAt)
            stepUpExpiresAt = parseIsoMs(status.stepUpExpiresAt);
        } catch {
          /* optional */
        }
        const session: SessionInfo = current ?? {
          id: "current",
          deviceId: readDeviceId(),
          deviceName: "Web",
          userAgent:
            typeof navigator !== "undefined" ? navigator.userAgent : "",
          authMethod: "password",
          mfaVerified: false,
          createdAt: Date.now(),
          lastUsedAt: Date.now(),
          expiresAt: Date.now() + 30 * 86400_000,
          current: true,
        };
        return {
          user: toAuthUser(user),
          session,
          authMethod: session.authMethod,
          mfaVerified: session.mfaVerified,
          expiresAt: session.expiresAt,
          stepUpExpiresAt,
        } satisfies AuthMe;
      });
    },

    verifyEmail(token) {
      return run(async () => {
        await api.auth.verifyEmail({ token });
        try {
          const me = await api.session.getMe();
          return toAuthUser(me);
        } catch {
          // VerifyEmail is unauthenticated and returns no session; show the
          // pending registration address on the success panel.
          const email = readPendingEmail();
          const handle = email.split("@")[0] || "member";
          return {
            id: "",
            email,
            handle,
            displayName: handle,
            emailVerified: true,
            createdAt: Date.now(),
          };
        }
      });
    },

    resendVerificationEmail(email) {
      return run(async () => {
        await api.auth.resendVerificationEmail({ email });
        return null;
      });
    },

    requestPasswordReset(email) {
      return run(async () => {
        await api.auth.requestPasswordReset({ email });
        return null;
      });
    },

    resetPassword(token, newPassword) {
      return run(async () => {
        await api.auth.resetPassword({ token, newPassword });
        return null;
      });
    },

    changePassword(currentPassword, newPassword) {
      return run(async () => {
        await api.auth.changePassword({ currentPassword, newPassword });
        return null;
      });
    },
  };
}
