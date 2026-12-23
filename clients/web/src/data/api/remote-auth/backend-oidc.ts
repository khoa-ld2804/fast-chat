/* OIDC provider, linking, callback, and linked-identity backend operations. */
import type { AuthOutcome, OidcProvider } from "../../../core/auth/types.ts";
import type { ChatApi } from "../../../core/api/types.ts";
import { ChatApiError } from "../../../core/api/errors.ts";
import { setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { run } from "./errors.ts";
import { parseIsoMs, toGrant } from "./mappers.ts";
import { readDeviceId } from "./storage.ts";

export function createOidcOperations(
  api: ChatApi,
): Pick<
  RemoteAuthBackend,
  | "listOidcProviders"
  | "beginOidcAuth"
  | "exchangeAuthCode"
  | "listIdentities"
  | "unlinkOidcIdentity"
  | "beginOidcLink"
> {
  const oidcProviders: OidcProvider[] = [];

  return {
    listOidcProviders() {
      return oidcProviders;
    },

    beginOidcAuth(providerId, intent) {
      void intent;
      return run(async () => {
        // OIDC login is initiated via the backend callback URL. The backend
        // RPC surface is not implemented yet; return a clear error.
        const result = await api.auth.beginOidcLink({ providerId });
        return {
          authorizeUrl: result.startUrl,
          expiresAt: Date.now() + 10 * 60_000,
        };
      });
    },

    exchangeAuthCode(code, _state, device) {
      return run(async (): Promise<AuthOutcome> => {
        const result = await api.auth.exchangeAuthCode({
          code,
          deviceId: device?.deviceId || readDeviceId(),
          deviceName: device?.deviceName || "Web",
        });
        if (result.session) {
          setAuthToken(result.session.token);
          return { kind: "session", grant: toGrant(result.session) };
        }
        throw new ChatApiError(
          "invalid_grant",
          "Authorization code was not accepted",
        );
      });
    },

    listIdentities() {
      return run(async () => {
        const res = await api.auth.listIdentities();
        return res.identities.map((i) => ({
          provider: i.provider,
          displayName: i.provider,
          email: i.email ?? "",
          emailVerified: i.emailVerified,
          createdAt: parseIsoMs(i.createdAt),
        }));
      });
    },

    unlinkOidcIdentity(providerId) {
      return run(async () => {
        await api.auth.unlinkOidcIdentity({ providerId });
        return null;
      });
    },

    beginOidcLink(providerId) {
      return run(async () => {
        const res = await api.auth.beginOidcLink({ providerId });
        return { startUrl: res.startUrl, expiresAt: Date.now() + 10 * 60_000 };
      });
    },
  };
}
