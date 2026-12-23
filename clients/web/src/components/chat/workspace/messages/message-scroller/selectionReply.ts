/* Selection-reply state, quote normalization, DOM lookup, and popover placement. */
export interface SelectionReply {
  messageId: string;
  quote: string;
  top: number;
  left: number;
}

export function selectionQuote(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return clean.length > 280 ? `${clean.slice(0, 279).trimEnd()}…` : clean;
}

export function messageElementFor(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const el = node instanceof Element ? node : node.parentElement;
  return el?.closest<HTMLElement>("[data-mid]") ?? null;
}

export function selectionReplyPosition(rect: DOMRect): {
  top: number;
  left: number;
} {
  const width = 176;
  const left = Math.max(
    8,
    Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8),
  );
  const top =
    rect.top - 40 >= 8
      ? rect.top - 40
      : Math.min(rect.bottom + 8, Math.max(8, window.innerHeight - 42));
  return {
    top: Math.max(8, Math.round(top)),
    left: Math.round(left),
  };
}
