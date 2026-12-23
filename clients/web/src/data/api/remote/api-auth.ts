import { MfaMethod } from "../../../gen/chat/v1/chat_pb";
import type { ChatApi } from "../../../core/api/types";
import { setAuthToken } from "../remote-config";
import { mapAuthResult, mapPreferences, mapUser } from "./chat-mappers";
import { rpc } from "./errors";
import { authMethod, iso, isoOr } from "./proto";
import { clients, rememberSession } from "./transport";

/* ----------------------------- auth + session ----------------------------- */

export function createRemoteAuthApi(): ChatApi["auth"] {
  return {
    async registerEmail(req) {
      await rpc(() =>
        clients().auth.registerEmail({
          email: req.email,
          password: req.password,
          handle: req.handle,
          displayName: req.displayName,
        }),
      );
      return {};
    },
    async loginEmail(req) {
      const res = await rpc(() =>
        clients().auth.loginEmail({
          email: req.email,
          password: req.password,
          deviceId: req.deviceId,
          deviceName: req.deviceName ?? "",
        }),
      );
      return rememberSession(mapAuthResult(res));
    },
    async verifyEmail(req) {
      await rpc(() => clients().auth.verifyEmail({ token: req.token }));
      return {};
    },
    async resendVerificationEmail(req) {
      await rpc(() =>
        clients().auth.resendVerificationEmail({ email: req.email }),
      );
      return {};
    },
    async requestPasswordReset(req) {
      await rpc(() =>
        clients().auth.requestPasswordReset({ email: req.email }),
      );
      return {};
    },
    async resetPassword(req) {
      await rpc(() =>
        clients().auth.resetPassword({
          token: req.token,
          newPassword: req.newPassword,
        }),
      );
      return {};
    },
    async changePassword(req) {
      await rpc(() =>
        clients().auth.changePassword({
          currentPassword: req.currentPassword,
          newPassword: req.newPassword,
        }),
      );
      return {};
    },
    async beginPasskeyRegistration(req = {}) {
      const res = await rpc(() =>
        clients().auth.beginPasskeyRegistration({ name: req.name ?? "" }),
      );
      return {
        ceremonyId: res.ceremonyId,
        publicKeyOptionsJson: res.publicKeyOptionsJson,
        expiresAt: isoOr(res.expiresAt),
      };
    },
    async finishPasskeyRegistration(req) {
      const res = await rpc(() =>
        clients().auth.finishPasskeyRegistration({
          ceremonyId: req.ceremonyId,
          credentialJson: req.credentialJson,
          name: req.name ?? "",
        }),
      );
      return {
        id: res.id,
        name: res.name,
        transports: res.transports,
        backupEligible: res.backupEligible,
        backupState: res.backupState,
        createdAt: isoOr(res.createdAt),
        lastUsedAt: iso(res.lastUsedAt),
      };
    },
    async beginPasskeyAssertion(req) {
      const res = await rpc(() =>
        clients().auth.beginPasskeyAssertion({
          purpose: req.purpose === "step_up" ? 2 : 1,
          deviceId: req.deviceId ?? "",
          deviceName: req.deviceName ?? "",
        }),
      );
      return {
        ceremonyId: res.ceremonyId,
        publicKeyOptionsJson: res.publicKeyOptionsJson,
        expiresAt: isoOr(res.expiresAt),
      };
    },
    async finishPasskeyAssertion(req) {
      const res = await rpc(() =>
        clients().auth.finishPasskeyAssertion({
          ceremonyId: req.ceremonyId,
          credentialJson: req.credentialJson,
        }),
      );
      if (res.outcome.case === "auth") {
        return { auth: rememberSession(mapAuthResult(res.outcome.value)) };
      }
      if (res.outcome.case === "stepUp") {
        return {
          stepUp: { stepUpExpiresAt: isoOr(res.outcome.value.stepUpExpiresAt) },
        };
      }
      return {};
    },
    async listPasskeys() {
      const res = await rpc(() => clients().auth.listPasskeys({}));
      return {
        passkeys: res.passkeys.map((p) => ({
          id: p.id,
          name: p.name,
          transports: p.transports,
          backupEligible: p.backupEligible,
          backupState: p.backupState,
          createdAt: isoOr(p.createdAt),
          lastUsedAt: iso(p.lastUsedAt),
        })),
      };
    },
    async deletePasskey(req) {
      await rpc(() =>
        clients().auth.deletePasskey({ passkeyId: req.passkeyId }),
      );
      return {};
    },
    async listOidcProviders() {
      const res = await rpc(() => clients().auth.listOidcProviders({}));
      return {
        providers: res.providers.map((p) => ({
          id: p.id,
          displayName: p.displayName,
        })),
      };
    },
    async exchangeAuthCode(req) {
      const res = await rpc(() =>
        clients().auth.exchangeAuthCode({
          code: req.code,
          deviceId: req.deviceId,
          deviceName: req.deviceName ?? "",
        }),
      );
      return rememberSession(mapAuthResult(res));
    },
    async beginOidcLink(req) {
      const res = await rpc(() =>
        clients().auth.beginOidcLink({ providerId: req.providerId }),
      );
      return { startUrl: res.startUrl };
    },
    async unlinkOidcIdentity(req) {
      await rpc(() =>
        clients().auth.unlinkOidcIdentity({ providerId: req.providerId }),
      );
      return {};
    },
    async listIdentities() {
      const res = await rpc(() => clients().auth.listIdentities({}));
      return {
        identities: res.identities.map((i) => ({
          provider: i.provider,
          email: i.email,
          emailVerified: i.emailVerified,
          createdAt: isoOr(i.createdAt),
        })),
      };
    },
    async completeMfa(req) {
      const res = await rpc(() =>
        clients().auth.completeMfa({
          challengeToken: req.challengeToken,
          method:
            req.method === "recovery_code"
              ? MfaMethod.RECOVERY_CODE
              : MfaMethod.TOTP,
          code: req.code,
        }),
      );
      return rememberSession(mapAuthResult(res));
    },
    async getMfaStatus() {
      const res = await rpc(() => clients().auth.getMfaStatus({}));
      return {
        totpEnabled: res.totpEnabled,
        recoveryCodesRemaining: res.recoveryCodesRemaining,
        stepUpExpiresAt: iso(res.stepUpExpiresAt),
      };
    },
    async beginTotpEnrollment() {
      const res = await rpc(() => clients().auth.beginTotpEnrollment({}));
      return {
        ceremonyId: res.ceremonyId,
        otpauthUri: res.otpauthUri,
        secretBase32: res.secretBase32,
        expiresAt: isoOr(res.expiresAt),
      };
    },
    async confirmTotpEnrollment(req) {
      const res = await rpc(() =>
        clients().auth.confirmTotpEnrollment({
          ceremonyId: req.ceremonyId,
          code: req.code,
        }),
      );
      return { recoveryCodes: res.recoveryCodes };
    },
    async disableTotp(req) {
      await rpc(() =>
        clients().auth.disableTotp({
          method:
            req.method === "recovery_code"
              ? MfaMethod.RECOVERY_CODE
              : MfaMethod.TOTP,
          code: req.code,
        }),
      );
      return {};
    },
    async regenerateRecoveryCodes(req) {
      const res = await rpc(() =>
        clients().auth.regenerateRecoveryCodes({
          method:
            req.method === "recovery_code"
              ? MfaMethod.RECOVERY_CODE
              : MfaMethod.TOTP,
          code: req.code,
        }),
      );
      return { recoveryCodes: res.recoveryCodes };
    },
    async stepUp(req) {
      const proof = req.proof;
      const res = await rpc(() =>
        clients().auth.stepUp({
          proof:
            proof.kind === "password"
              ? { case: "password", value: { password: proof.password } }
              : proof.kind === "totp"
                ? { case: "totp", value: { code: proof.code } }
                : { case: "recoveryCode", value: { code: proof.code } },
        }),
      );
      return { stepUpExpiresAt: isoOr(res.stepUpExpiresAt) };
    },
  };
}

export function createRemoteSessionApi(): ChatApi["session"] {
  return {
    async getMe() {
      const res = await rpc(() => clients().session.getMe({}));
      return mapUser(res);
    },
    async refreshSession() {
      const res = await rpc(() => clients().session.refreshSession({}));
      if (res.token) setAuthToken(res.token);
      return { token: res.token, expiresAt: isoOr(res.expiresAt) };
    },
    async logout() {
      try {
        await rpc(() => clients().session.logout({}));
      } finally {
        setAuthToken(null);
      }
      return {};
    },
    async logoutAll() {
      await rpc(() => clients().session.logoutAll({}));
      setAuthToken(null);
      return {};
    },
    async listSessions() {
      const res = await rpc(() => clients().session.listSessions({}));
      return {
        sessions: res.sessions.map((s) => ({
          id: s.id,
          deviceId: s.deviceId,
          deviceName: s.deviceName,
          userAgent: s.userAgent,
          authMethod: authMethod(s.authMethod),
          mfaVerified: s.mfaVerified,
          createdAt: isoOr(s.createdAt),
          lastUsedAt: isoOr(s.lastUsedAt),
          expiresAt: isoOr(s.expiresAt),
          current: s.current,
        })),
      };
    },
    async revokeSession(req) {
      await rpc(() =>
        clients().session.revokeSession({ sessionId: req.sessionId }),
      );
      return {};
    },
    async getPreferences() {
      const res = await rpc(() => clients().session.getPreferences({}));
      return mapPreferences(res);
    },
    async updatePreferences(req) {
      const res = await rpc(() =>
        clients().session.updatePreferences({
          appearance: req.appearance as never,
          expectedVersion: BigInt(req.expectedVersion ?? 0),
          clientRequestId: req.clientRequestId,
        }),
      );
      return mapPreferences(res);
    },
  };
}
