/* Injectable platform ports. Defaults are safe in Node/SSR: timers + clock only,
 * URL/history and clipboard are no-ops unless a host injects adapters. */

export type TimerHandle = unknown;

export interface SchedulerPort {
  setTimeout(handler: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export interface ClockPort {
  /** Epoch milliseconds used for local id generation. */
  now(): number;
  /** Formatted chat timestamp label, e.g. `9:41 AM`. */
  nowLabel(): string;
}

export interface UrlPort {
  /** Current page href, or null when no URL/history is available. */
  getHref(): string | null;
  /** Replace the current history entry without navigation. */
  replaceHref(href: string): void;
}

export interface ClipboardPort {
  writeText(text: string): void | Promise<void>;
}

export interface ChatPorts {
  clock: ClockPort;
  scheduler: SchedulerPort;
  url: UrlPort;
  clipboard: ClipboardPort;
}

/** Same formatting as primitives/helpers.ts `clockNow()`. */
export function formatClockTime(date: Date): string {
  let h = date.getHours();
  const suffix = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${String(date.getMinutes()).padStart(2, "0")} ${suffix}`;
}

export const defaultClock: ClockPort = {
  now: () => Date.now(),
  nowLabel: () => formatClockTime(new Date()),
};

export const defaultScheduler: SchedulerPort = {
  setTimeout: (handler, ms) => globalThis.setTimeout(handler, ms),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as Parameters<typeof globalThis.clearTimeout>[0]),
};

export const noopUrlPort: UrlPort = {
  getHref: () => null,
  replaceHref: () => {},
};

export const noopClipboardPort: ClipboardPort = {
  writeText: () => {},
};

export const defaultChatPorts: ChatPorts = {
  clock: defaultClock,
  scheduler: defaultScheduler,
  url: noopUrlPort,
  clipboard: noopClipboardPort,
};

export function resolveChatPorts(ports?: Partial<ChatPorts>): ChatPorts {
  if (!ports) return defaultChatPorts;
  return {
    clock: ports.clock ?? defaultClock,
    scheduler: ports.scheduler ?? defaultScheduler,
    url: ports.url ?? noopUrlPort,
    clipboard: ports.clipboard ?? noopClipboardPort,
  };
}
