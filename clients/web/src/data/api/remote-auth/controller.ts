/* Remote auth controller implementation and backend orchestration. */
import type {
  AuthResult,
  AuthUser,
  PendingSecurityAction,
  SecurityOverview,
  TotpEnrollment,
} from "../../../core/auth/types.ts";
import type { ChatApi } from "../../../core/api/types.ts";
import { createRemoteChatApi } from "../remote.ts";
import { setAuthToken } from "../remote-config.ts";
import { createRemoteAuthBackend } from "./backend.ts";
import type { RemoteAuthController } from "./controller-types.ts";
import { createRemoteAuthRuntime } from "./controller-runtime.ts";

export function createRemoteAuthController(
  options: { api?: ChatApi } = {},
): RemoteAuthController {
  const backend = createRemoteAuthBackend(options.api ?? createRemoteChatApi());
  const {
    getSnapshot,
    subscribe,
    hydrate,
    reloadFromStorage,
    getDevice,
    emit,
    setAnonymous,
    acceptGrant,
    settle,
    touch,
  } = createRemoteAuthRuntime(backend);

  const controller: RemoteAuthController = {
    backend,
    getSnapshot,
    subscribe,
    hydrate,
    reloadFromStorage,
    getDevice,

    register(input) {
      return backend.registerEmail(input);
    },

    async login(email, password) {
      const result = await backend.loginEmail(email, password, getDevice());
      if (result.ok && result.value.kind === "session")
        acceptGrant(result.value.grant);
      return settle(result);
    },

    async completeMfa(challengeToken, method, code) {
      const result = await backend.completeMfa(
        challengeToken,
        method,
        code,
        getDevice(),
      );
      if (result.ok) acceptGrant(result.value.grant);
      return settle(result);
    },

    async beginOidcAuth(providerId, intent) {
      if (intent === "login") {
        return backend.beginOidcAuth(providerId, "login");
      }
      const result = await backend.beginOidcLink(providerId);
      if (!result.ok) return settle(result);
      return {
        ok: true,
        value: {
          authorizeUrl: result.value.startUrl,
          expiresAt: result.value.expiresAt,
        },
      };
    },

    async loginWithPasskey() {
      const begin = await backend.beginPasskeyAssertion("login", getDevice());
      if (!begin.ok) return settle(begin);
      const finish = await backend.finishPasskeyAssertion(
        begin.value.ceremonyId,
      );
      if (finish.ok && finish.value.kind === "session")
        acceptGrant(finish.value.grant);
      return settle(finish);
    },

    verifyEmail(token) {
      return backend.verifyEmail(token) as Promise<AuthResult<AuthUser>>;
    },

    resendVerificationEmail(email) {
      return backend.resendVerificationEmail(email);
    },

    requestPasswordReset(email) {
      return backend.requestPasswordReset(email);
    },

    resetPassword(token, newPassword) {
      return backend.resetPassword(token, newPassword);
    },

    logout() {
      setAnonymous();
      void backend.logout();
    },

    async logoutAll() {
      const result = await backend.logoutAll();
      if (result.ok) setAnonymous();
      return settle(result);
    },

    async getSecurityOverview(): Promise<AuthResult<SecurityOverview>> {
      const snapshot = getSnapshot();
      if (snapshot.status !== "authenticated" || !snapshot.user) {
        return { ok: false, error: { reason: "unauthenticated" } };
      }
      const user = snapshot.user;
      const sessionsResult = await backend.listSessions();
      if (!sessionsResult.ok) {
        const settled = settle(sessionsResult);
        return settled.ok
          ? { ok: false, error: { reason: "unauthenticated" } }
          : settled;
      }
      const [statusResult, passkeysResult, identitiesResult] =
        await Promise.all([
          backend.getMfaStatus(),
          backend.listPasskeys(),
          backend.listIdentities(),
        ]);
      const mfa = statusResult.ok
        ? {
            totpEnabled: statusResult.value.totpEnabled,
            recoveryCodesRemaining: statusResult.value.recoveryCodesRemaining,
            stepUpExpiresAt: statusResult.value.stepUpExpiresAt,
          }
        : {
            totpEnabled: false,
            recoveryCodesRemaining: 0,
            stepUpExpiresAt: null,
          };
      const passkeys = passkeysResult.ok ? passkeysResult.value : [];
      const identities = identitiesResult.ok ? identitiesResult.value : [];
      const current = sessionsResult.value.find((s) => s.current);
      return {
        ok: true,
        value: {
          user,
          hasPassword: true,
          mfa,
          passkeys,
          sessions: sessionsResult.value,
          identities,
          providers: backend.listOidcProviders(),
          stepUpExpiresAt: current ? mfa.stepUpExpiresAt : null,
        },
      };
    },

    async changePassword(currentPassword, newPassword) {
      return backend.changePassword(currentPassword, newPassword);
    },

    async beginTotpEnrollment() {
      const result = await backend.beginTotpEnrollment();
      if (result.ok) return { ok: true, value: result.value };
      return result as AuthResult<TotpEnrollment>;
    },

    async confirmTotpEnrollment(ceremonyId, code) {
      const result = await backend.confirmTotpEnrollment(ceremonyId, code);
      if (result.ok) touch();
      return result;
    },

    async disableTotp(method, code) {
      const result = await backend.disableTotp(method, code);
      if (result.ok) touch();
      return result;
    },

    async regenerateRecoveryCodes(method, code) {
      const result = await backend.regenerateRecoveryCodes(method, code);
      if (result.ok) touch();
      return result;
    },

    async addPasskey(name) {
      const begin = await backend.beginPasskeyRegistration(name, getDevice());
      if (!begin.ok) return begin;
      // Requires WebAuthn navigator.credentials.create glue; backend RPCs are
      // not implemented yet.
      return { ok: false, error: { reason: "invalid_request" } };
    },

    async removePasskey(passkeyId) {
      const result = await backend.deletePasskey(passkeyId);
      if (result.ok) touch();
      return result;
    },

    async stepUp(proof) {
      const result = await backend.completeStepUp(proof);
      if (!result.ok) return settle(result);
      const expiresAt = result.value.stepUpExpiresAt;
      const snapshot = getSnapshot();
      if (snapshot.status === "authenticated" && snapshot.session) {
        emit({
          ...snapshot,
          stepUpExpiresAt: expiresAt,
          session: { ...snapshot.session, stepUpExpiresAt: expiresAt },
        });
      }
      return { ok: true, value: { stepUpExpiresAt: expiresAt } };
    },

    async stepUpWithPasskey() {
      const begin = await backend.beginPasskeyAssertion("step_up");
      if (!begin.ok) return begin;
      const finish = await backend.finishPasskeyAssertion(
        begin.value.ceremonyId,
      );
      if (!finish.ok) return settle(finish);
      if (finish.value.kind !== "step_up") {
        return { ok: false, error: { reason: "invalid_ceremony" } };
      }
      const expiresAt = finish.value.stepUpExpiresAt;
      const snapshot = getSnapshot();
      if (snapshot.status === "authenticated" && snapshot.session) {
        emit({
          ...snapshot,
          stepUpExpiresAt: expiresAt,
          session: { ...snapshot.session, stepUpExpiresAt: expiresAt },
        });
      }
      return { ok: true, value: { stepUpExpiresAt: expiresAt } };
    },

    async revokeSession(sessionId) {
      const result = await backend.revokeSession(sessionId);
      if (result.ok) {
        const snapshot = getSnapshot();
        const currentId = snapshot.session?.sessionId;
        if (currentId && currentId === sessionId) {
          setAnonymous();
        } else {
          touch();
        }
      }
      return settle(result);
    },

    async linkOidc(providerId) {
      const result = await backend.beginOidcLink(providerId);
      if (result.ok) touch();
      return result.ok
        ? {
            ok: true,
            value: {
              startUrl: result.value.startUrl,
              expiresAt: result.value.expiresAt,
            },
          }
        : settle(result);
    },

    async unlinkOidc(providerId) {
      const result = await backend.unlinkOidcIdentity(providerId);
      if (result.ok) touch();
      return result;
    },

    async exchangeOidcCallback(code, state) {
      const result = await backend.exchangeAuthCode(code, state, getDevice());
      if (result.ok && result.value.kind === "session")
        acceptGrant(result.value.grant);
      return settle(result);
    },

    async refreshSession() {
      const result = await backend.refreshSession();
      if (result.ok) {
        setAuthToken(result.value.token);
        touch();
        return { ok: true, value: null };
      }
      return settle(result);
    },
  };
  void (0 as unknown as PendingSecurityAction);
  return controller;
}
