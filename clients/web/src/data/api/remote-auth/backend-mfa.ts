/* MFA challenge, step-up proof, and TOTP backend operations. */
import type { ChatApi } from "../../../core/api/types.ts";
import { ChatApiError } from "../../../core/api/errors.ts";
import { setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { run } from "./errors.ts";
import { parseIsoMs, toGrant } from "./mappers.ts";

export function createMfaOperations(
  api: ChatApi,
): Pick<
  RemoteAuthBackend,
  | "completeMfa"
  | "completeStepUp"
  | "getMfaStatus"
  | "beginTotpEnrollment"
  | "confirmTotpEnrollment"
  | "disableTotp"
  | "regenerateRecoveryCodes"
> {
  return {
    completeMfa(challengeToken, method, code, device) {
      return run(async () => {
        void device;
        const result = await api.auth.completeMfa({
          challengeToken,
          method,
          code,
        });
        if (!result.session) {
          throw new ChatApiError(
            "invalid_code",
            "MFA challenge did not complete",
          );
        }
        setAuthToken(result.session.token);
        return { kind: "session" as const, grant: toGrant(result.session) };
      });
    },

    completeStepUp(proof) {
      return run(async () => {
        let result;
        if (proof.method === "password") {
          result = await api.auth.stepUp({
            proof: { kind: "password", password: proof.code ?? "" },
          });
        } else if (proof.method === "totp") {
          result = await api.auth.stepUp({
            proof: { kind: "totp", code: proof.code ?? "" },
          });
        } else {
          result = await api.auth.stepUp({
            proof: { kind: "recovery_code", code: proof.code ?? "" },
          });
        }
        return { stepUpExpiresAt: parseIsoMs(result.stepUpExpiresAt) };
      });
    },

    getMfaStatus() {
      return run(async () => {
        const res = await api.auth.getMfaStatus();
        return {
          totpEnabled: res.totpEnabled,
          recoveryCodesRemaining: res.recoveryCodesRemaining,
          stepUpExpiresAt: res.stepUpExpiresAt
            ? parseIsoMs(res.stepUpExpiresAt)
            : null,
        };
      });
    },

    beginTotpEnrollment() {
      return run(async () => {
        const res = await api.auth.beginTotpEnrollment();
        return {
          ceremonyId: res.ceremonyId,
          otpauthUri: res.otpauthUri,
          secretBase32: res.secretBase32,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    confirmTotpEnrollment(ceremonyId, code) {
      return run(async () => {
        const res = await api.auth.confirmTotpEnrollment({ ceremonyId, code });
        return { recoveryCodes: res.recoveryCodes };
      });
    },

    disableTotp(method, code) {
      return run(async () => {
        await api.auth.disableTotp({ method, code });
        return null;
      });
    },

    regenerateRecoveryCodes(method, code) {
      return run(async () => {
        const res = await api.auth.regenerateRecoveryCodes({ method, code });
        return { recoveryCodes: res.recoveryCodes };
      });
    },
  };
}
