/* Core Markdown parser option resolution: normalizes caller flags and custom emoji. */
import { customEmojiMap } from "./emoji";
import type { CustomEmojiDef, MarkdownOptions } from "./types";

export interface ResolvedMarkdownOptions {
  breaks: boolean;
  mentions: boolean;
  channels: boolean;
  autoLink: boolean;
  customEmoji: Map<string, CustomEmojiDef>;
}

export function resolveOptions(
  options: MarkdownOptions = {},
): ResolvedMarkdownOptions {
  return {
    breaks: options.breaks !== false,
    mentions: options.mentions !== false,
    channels: options.channels !== false,
    autoLink: options.autoLink !== false,
    customEmoji: customEmojiMap(options.customEmoji ?? []),
  };
}
