/* Shared mock-backend transport setup and assertion helpers for data/projects tests. */
import assert from "node:assert/strict";

const { createTransportClient } =
  await import("../../../../core/api/client.ts");
const { createMockBackend, DEMO_EMAIL, DEMO_PASSWORD } =
  await import("../../../api/mock-backend.ts");

export const NOW = () => 1_760_000_000_000;

export function expectReason(reason: string, check?: (error: any) => void) {
  return (error: unknown) => {
    assert.equal((error as { reason?: string }).reason, reason);
    check?.(error as any);
    return true;
  };
}

export async function setup() {
  const backend = createMockBackend({ latencyMs: 0, storage: null, now: NOW });
  await backend.auth.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "pm-test",
  });
  const api = createTransportClient({
    call: (method, input) => {
      const dispatch = (backend as any).constructor;
      void dispatch;
      return mockCall(backend, method, input);
    },
    subscribe: (rooms, onEvent, projectIds) =>
      backend.subscribe(rooms, onEvent, projectIds),
  });
  return { backend, api };
}

/* Transport facade matching createMockTransport without importing internals. */
export async function mockCall(
  backend: any,
  method: string,
  input: unknown,
): Promise<unknown> {
  const [service, name] = method.split(".");
  if (service === "projects") return backend.projects[name](input);
  if (service === "search" && name === "searchTasks")
    return backend.searchTasks(input);
  if (service === "messages" && name === "sendMessage")
    return backend.sendMessage(input);
  throw new Error(`Unhandled mock method ${method}`);
}
