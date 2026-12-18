/* Store -> mock API fire-and-forget sink integration (pure Node). */
import assert from "node:assert/strict";
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL &&
      !path.extname(specifier)
    ) {
      const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
      for (const candidate of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
        if (fs.existsSync(candidate)) {
          return { url: pathToFileURL(candidate).href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});

const { buildChatSeed } = await import("../../../core/chat/seed.ts");
const { createChatStore } = await import("../../../core/chat/store.ts");
const { attachChatApiSink } = await import("../chat-sink.ts");
const { createMockBackend, DEMO_EMAIL, DEMO_PASSWORD } = await import("../mock-backend.ts");

test("attachChatApiSink mirrors send/edit/delete/pin without blocking dispatch", async () => {
  const backend = createMockBackend({ latencyMs: 0, storage: null });
  await backend.loginEmail({
    email: DEMO_EMAIL,
    password: DEMO_PASSWORD,
    deviceId: "sink-device",
  });
  const store = createChatStore({ seed: buildChatSeed() });
  const sink = attachChatApiSink(store, backend);
  try {
    store.actions.sendMessage("design", "mirrored message");
    // Dispatch is synchronous; mirror calls resolve asynchronously.
    assert.equal(store.getView().activeMessages.at(-1)?.text, "mirrored message");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    const history = await backend.getHistory({ roomId: "design", limit: 200 });
    assert.equal(history.messages.at(-1)?.text, "mirrored message");

    store.actions.togglePin("m-design-01");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const pinned = await backend.getHistory({ roomId: "design", limit: 200 });
    assert.equal(pinned.messages.find((m) => m.id === "m-design-01")?.pinned, true);

    // Seed author is Maya, so alex's edit is rejected and counted, not thrown.
    const beforeFailures = sink.failures();
    store.actions.editMessage("m-design-01", "nope");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assert.equal(sink.failures(), beforeFailures + 1);

    store.actions.deleteMessage("m-design-01");
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const afterDelete = await backend.getHistory({ roomId: "design", limit: 200 });
    assert.ok(afterDelete.messages.find((m) => m.id === "m-design-01")?.deletedAt);
  } finally {
    sink.dispose();
    store.dispose();
  }

  // Disposed sink no longer mirrors.
  const countBefore = (await backend.getHistory({ roomId: "design", limit: 200 })).messages.length;
  store.actions.sendMessage("design", "after dispose");
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(
    (await backend.getHistory({ roomId: "design", limit: 200 })).messages.length,
    countBefore,
  );
});
