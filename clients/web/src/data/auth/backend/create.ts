import { createAccountMethods } from "./account.ts";
import { createMfaMethods } from "./mfa.ts";
import { createOidcMethods } from "./oidc.ts";
import { createPasskeyMethods } from "./passkeys.ts";
import { createBackendContext } from "./runtime.ts";
import { createSessionMethods } from "./sessions.ts";
import type { MockAuthBackend, MockAuthEnv, StorageLike } from "./types.ts";

export function createMockAuthBackend(
  storage: StorageLike,
  env: MockAuthEnv = {},
): MockAuthBackend {
  const ctx = createBackendContext(storage, env);
  return {
    storageKey: ctx.storageKey,
    ...createAccountMethods(ctx),
    ...createMfaMethods(ctx),
    ...createOidcMethods(ctx),
    ...createPasskeyMethods(ctx),
    ...createSessionMethods(ctx),
  };
}
