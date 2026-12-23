/* Store tests against Node's built-in test runner (native TS stripping).
 * A small resolve hook lets Node follow the repo's extensionless relative
 * imports (lib/mock uses them); core itself stays bundler-style. */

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

export const { createChatStore } = await import("../../store.ts");
export const { selectChatView } = await import("../../selectors.ts");
export const { buildChatSeed } = await import("../../seed.ts");
export const { changedKeys } = await import("../../../../data/reactive.ts");
export const { ROOM_LOAD_MS, markRoomPrefetched, resetRoomPrefetchCache } =
  await import("../../../../lib/room-load.ts");

export function makeFakeScheduler() {
  let nextId = 1;
  const timers = new Map<number, { handler: () => void; ms: number }>();
  return {
    scheduler: {
      setTimeout(handler: () => void, ms: number) {
        const id = nextId++;
        timers.set(id, { handler, ms });
        return id;
      },
      clearTimeout(handle: unknown) {
        timers.delete(handle as number);
      },
    },
    tick(ms = ROOM_LOAD_MS) {
      for (const [id, timer] of [...timers]) {
        if (timer.ms <= ms) {
          timers.delete(id);
          timer.handler();
        }
      }
    },
    pending() {
      return [...timers.values()].map((t) => t.ms);
    },
  };
}

export function makeFakeClock(now = 1_700_000_000_123, label = "9:41 AM") {
  let current = now;
  return {
    clock: {
      now: () => current,
      nowLabel: () => label,
    },
    advance(ms: number) {
      current += ms;
    },
    setLabel(next: string) {
      label = next;
    },
  };
}

export function makeFakeUrl(initial = "https://chat.example/app/?foo=1") {
  let href = initial;
  const replaced: string[] = [];
  return {
    port: {
      getHref: () => href,
      replaceHref: (next: string) => {
        href = next;
        replaced.push(next);
      },
    },
    href: () => href,
    replaced,
    set(next: string) {
      href = next;
    },
  };
}

export function makeFakeClipboard() {
  const writes: string[] = [];
  return {
    port: {
      writeText(text: string) {
        writes.push(text);
      },
    },
    writes,
  };
}

export function harness(
  seed = buildChatSeed(),
  options: Record<string, unknown> = {},
) {
  const sched = makeFakeScheduler();
  const clock = makeFakeClock();
  const url = makeFakeUrl();
  const clipboard = makeFakeClipboard();
  const store = createChatStore({
    seed,
    ...options,
    ports: {
      scheduler: sched.scheduler,
      clock: clock.clock,
      url: url.port,
      clipboard: clipboard.port,
    },
  });
  return { store, sched, clock, url, clipboard, seed };
}
