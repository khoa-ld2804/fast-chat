/* WebAuthn passkey ceremony and management backend operations. */
import type { PasskeyAssertionOutcome } from "../../../core/auth/types.ts";
import type { ChatApi } from "../../../core/api/types.ts";
import { ChatApiError } from "../../../core/api/errors.ts";
import { setAuthToken } from "../remote-config.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { run } from "./errors.ts";
import { parseIsoMs, toGrant, toPasskeyInfo } from "./mappers.ts";
import { readDeviceId } from "./storage.ts";

export function createPasskeyOperations(
  api: ChatApi,
): Pick<
  RemoteAuthBackend,
  | "beginPasskeyRegistration"
  | "finishPasskeyRegistration"
  | "beginPasskeyAssertion"
  | "finishPasskeyAssertion"
  | "listPasskeys"
  | "deletePasskey"
> {
  return {
    beginPasskeyRegistration(name, device) {
      return run(async () => {
        void device;
        const res = await api.auth.beginPasskeyRegistration({ name });
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    finishPasskeyRegistration(ceremonyId, credentialJson, name) {
      return run(async () => {
        const res = await api.auth.finishPasskeyRegistration({
          ceremonyId,
          credentialJson,
          name,
        });
        return toPasskeyInfo(res);
      });
    },

    beginPasskeyAssertion(purpose, device) {
      return run(async () => {
        const res = await api.auth.beginPasskeyAssertion({
          purpose,
          deviceId: device?.deviceId || readDeviceId(),
          deviceName: device?.deviceName || "Web",
        });
        return {
          ceremonyId: res.ceremonyId,
          publicKeyOptionsJson: res.publicKeyOptionsJson,
          expiresAt: parseIsoMs(res.expiresAt),
        };
      });
    },

    finishPasskeyAssertion(ceremonyId) {
      return run(async (): Promise<PasskeyAssertionOutcome> => {
        // No credential payload is available without WebAuthn navigator glue;
        // backend RPCs are not implemented yet.
        const res = await api.auth.finishPasskeyAssertion({
          ceremonyId,
          credentialJson: "",
        });
        if (res.auth?.session) {
          setAuthToken(res.auth.session.token);
          return { kind: "session", grant: toGrant(res.auth.session) };
        }
        if (res.stepUp?.stepUpExpiresAt) {
          return {
            kind: "step_up",
            stepUpExpiresAt: parseIsoMs(res.stepUp.stepUpExpiresAt),
          };
        }
        throw new ChatApiError(
          "invalid_ceremony",
          "Passkey assertion did not complete",
        );
      });
    },

    listPasskeys() {
      return run(async () => {
        const res = await api.auth.listPasskeys();
        return res.passkeys.map(toPasskeyInfo);
      });
    },

    deletePasskey(passkeyId) {
      return run(async () => {
        await api.auth.deletePasskey({ passkeyId });
        return null;
      });
    },
  };
}
