/* Mock backend contract tests: deterministic, storage-injectable, pure Node. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(
        path.dirname(fileURLToPath(context.parentURL)),
        specifier,
      );
      for (const candidate of [
        base + ".ts",
        base + ".tsx",
        path.join(base, "index.ts"),
      ]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

export const { ChatApiError, createTransportClient } =
  await import("../../../../core/api/index.ts");
export const {
  createMockBackend,
  createMockTransport,
  DEMO_EMAIL,
  DEMO_MFA_EMAIL,
  DEMO_MFA_PASSWORD,
  DEMO_PASSWORD,
  DEMO_TOTP_CODE,
  DOCUMENT_ROOM_ID,
  FORUM_ROOM_ID,
} = await import("../../mock-backend.ts");
export const { createChatPreferencesTransport } =
  await import("../../preferences-transport.ts");

export function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    raw: map,
  };
}

export function makeBackend(options: Record<string, unknown> = {}) {
  let now = 1_760_000_000_000;
  const backend = createMockBackend({
    latencyMs: 0,
    storage: null,
    now: () => now,
    ...options,
  });
  return {
    backend,
    advance(ms: number) {
      now += ms;
    },
  };
}

export async function loginDemo(backend: ReturnType<typeof createMockBackend>) {
  const result = await backend.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "test-device",
    deviceName: "Test device",
  });
  assert.ok(result.session, "demo login returns session");
  return result.session;
}

export function expectReason(
  reason: string,
  extra?: (error: InstanceType<typeof ChatApiError>) => void,
) {
  return (error: unknown) => {
    assert.ok(
      error instanceof ChatApiError,
      `expected ChatApiError, got ${String(error)}`,
    );
    assert.equal(error.reason, reason);
    extra?.(error);
    return true;
  };
}
