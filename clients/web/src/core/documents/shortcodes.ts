/* Document Markdown Unicode shortcode catalog: resolves built-in :emoji: names. */

/** Built-in Unicode shortcodes. Unknown shortcodes stay literal text. */
const EMOJI: Record<string, string> = {
  smile: "😄",
  grinning: "😀",
  joy: "😂",
  heart: "❤️",
  fire: "🔥",
  tada: "🎉",
  rocket: "🚀",
  thumbsup: "👍",
  "+1": "👍",
  thumbsdown: "👎",
  "-1": "👎",
  eyes: "👀",
  check: "✅",
  white_check_mark: "✅",
  wave: "👋",
  bulb: "💡",
  sparkles: "✨",
  clap: "👏",
  thinking: "🤔",
  warning: "⚠️",
  x: "❌",
  bug: "🐛",
  star: "⭐",
  memo: "📝",
  link: "🔗",
};

export function resolveShortcode(shortcode: string): string | null {
  if (Object.prototype.hasOwnProperty.call(EMOJI, shortcode)) {
    return EMOJI[shortcode] ?? null;
  }
  return null;
}
