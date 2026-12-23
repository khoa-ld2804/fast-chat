/* Row-height estimation and visible-window math for the windowed message list. */
import type { MessageRowView } from "./types";

export function estimateRowHeight(row: MessageRowView): number {
  const m = row.message;
  if (m.deleted) return 30;
  let height = row.showDay ? 86 : 54;
  if (m.replyTo) height += 18;
  if (m.attachments?.length)
    height += m.attachments.some((a) => a.kind === "image") ? 234 : 70;
  if (m.reactions?.length) height += 26;
  if (m.thread) height += 22;
  if ((m.text?.length ?? 0) > 92) height += 22;
  if (m.text?.includes("```")) height += 76;
  return height;
}

export interface MessageWindowInput {
  rows: MessageRowView[];
  measured: Record<string, number>;
  anchor: "top" | "bottom";
  scrollTop: number;
  ready: boolean;
  viewportH: number;
}

export interface MessageWindow {
  topPad: number;
  bottomPad: number;
  visible: MessageRowView[];
}

export function computeMessageWindow(input: MessageWindowInput): MessageWindow {
  const { rows, measured, anchor, scrollTop, ready, viewportH } = input;
  const count = rows.length;
  const offsets = new Array<number>(count);
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    offsets[i] = total;
    total += measured[rows[i]!.message.id] ?? estimateRowHeight(rows[i]!);
  }
  const headerH = measured.__header ?? 94;
  const maxScroll = Math.max(0, total + headerH - viewportH);
  const top = anchor === "top" ? scrollTop : ready ? scrollTop : maxScroll;
  const viewTop = Math.max(0, top - headerH);
  const viewBottom = viewTop + viewportH;
  const overscan = 420;
  let start = 0;
  while (start < count) {
    const h =
      measured[rows[start]!.message.id] ?? estimateRowHeight(rows[start]!);
    if (offsets[start]! + h >= viewTop - overscan) break;
    start += 1;
  }
  let end = start;
  while (end < count && offsets[end]! <= viewBottom + overscan) end += 1;
  if (end < start) end = start;
  const topPad = start > 0 ? offsets[start]! : 0;
  const bottomPad = end < count ? Math.max(0, total - offsets[end]!) : 0;
  const visible = rows.slice(start, end);
  return { topPad, bottomPad, visible };
}
