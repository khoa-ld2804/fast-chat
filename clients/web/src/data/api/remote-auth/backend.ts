/* Composition of remote auth RPC operations into the backend contract. */
import type { ChatApi } from "../../../core/api/types.ts";
import { createRemoteChatApi } from "../remote.ts";
import type { RemoteAuthBackend } from "./backend-types.ts";
import { createEmailAuthOperations } from "./backend-email-auth.ts";
import { createMfaOperations } from "./backend-mfa.ts";
import { createOidcOperations } from "./backend-oidc.ts";
import { createPasskeyOperations } from "./backend-passkeys.ts";
import { createSessionOperations } from "./backend-sessions.ts";
import { readDeviceId } from "./storage.ts";

export function createRemoteAuthBackend(
  api: ChatApi = createRemoteChatApi(),
): RemoteAuthBackend {
  return {
    storageKey: "chat.auth.remote.v1",
    ensureDeviceId: readDeviceId,
    ...createEmailAuthOperations(api),
    ...createMfaOperations(api),
    ...createOidcOperations(api),
    ...createPasskeyOperations(api),
    ...createSessionOperations(api),
  };
}
