/** Client-only geometry measurement for forum comment connector paths. */

/** Measures reply rows and writes their SVG connector path definitions. */
export function drawConnectorGeometry(
  button: HTMLButtonElement,
  root: HTMLElement,
  flat: boolean,
  collapsed: boolean,
): void {
  const base = 23;
  const round = (n: number) => Math.round(n * 100) / 100;
  const setGeometry = (ds: string[], h: number) => {
    const paths = Array.from(
      button.querySelectorAll<SVGPathElement>(".forum-connector-path"),
    );
    const svgs = Array.from(button.querySelectorAll<SVGSVGElement>("svg"));
    paths.forEach((path, i) => path.setAttribute("d", ds[i] ?? ""));
    for (const svg of svgs) svg.setAttribute("height", String(h));
    button.style.height = `${h}px`;
  };
  const rootRect = root.getBoundingClientRect();
  const origin = button.getBoundingClientRect();
  // Normalize rect deltas into button-local coordinates so CSS zoom and
  // ancestor transforms keep paths aligned with avatar endpoints.
  const scale = button.offsetWidth > 0 ? origin.width / button.offsetWidth : 1;
  const localTop = (rect: DOMRect) => (rect.top - rootRect.top) / scale;
  const localBottom = (rect: DOMRect) => (rect.bottom - rootRect.top) / scale;
  const localLeft = (rect: DOMRect) => (rect.left - origin.left) / scale;
  const parentAva = root
    .querySelector<HTMLElement>(":scope > .forum-comment-row > span:first-child")
    ?.getBoundingClientRect();
  const avatarX = parentAva
    ? round(localLeft(parentAva) + parentAva.width / (2 * scale))
    : 15;
  const avatarY = parentAva
    ? round(localTop(parentAva) + parentAva.height / (2 * scale) - base)
    : -11;
  const avatarR = parentAva ? parentAva.width / (2 * scale) : 11;
  const avatarRimY = (x: number) =>
    round(avatarY + Math.sqrt(Math.max(0, avatarR ** 2 - (x - avatarX) ** 2)));
  const hidden = root.querySelector<HTMLElement>(
    ":scope > .forum-branch > [data-forum-hidden-count], :scope > .forum-branch-flat > [data-forum-hidden-count]",
  );
  if (collapsed && hidden) {
    const end = round(localBottom(hidden.getBoundingClientRect()) - 6 - base);
    if (end <= 2) return setGeometry([], 0);
    if (!flat) return setGeometry([`M${avatarX} 0 V${end}`], Math.ceil(end + 2));
    const branchRect = hidden.parentElement?.getBoundingClientRect() ?? rootRect;
    const endX = round(localLeft(branchRect));
    const lane = round(endX - 2);
    const startX = round(avatarX - 2);
    const startY = avatarRimY(startX);
    const shoulderY = round(startY + 11);
    return setGeometry(
      [`M${startX} ${startY} Q${lane} ${startY} ${lane} ${shoulderY} V${end}`],
      Math.ceil(end + 2),
    );
  }
  const wraps = Array.from(
    root.querySelectorAll<HTMLElement>(
      flat
        ? ":scope > .forum-branch-flat > .forum-flat-reply"
        : ":scope > .forum-branch > .forum-reply",
    ),
  );
  if (!wraps.length) return setGeometry([], 0);
  const rects = wraps.map((w) => w.getBoundingClientRect());
  const ys = rects.map((r) => round(localTop(r) - base));
  const lastY = ys[ys.length - 1]!;
  const endX = round(localLeft(rects[0]!));
  const count = ys.length;
  if (flat) {
    const step = count > 1 ? 6 / (count - 1) : 0;
    const ds = ys.map((y, i) => {
      const lane = round(endX - 2 - i * step);
      const startX = round(avatarX - 2 - i * step);
      const startY = avatarRimY(startX);
      const shoulderY = round(startY + 11);
      const endY = round(y + 12);
      const radius = round(
        Math.min(7.5, endX - lane, Math.max(0, endY - shoulderY - 1)),
      );
      return `M${startX} ${startY} Q${lane} ${startY} ${lane} ${shoulderY} V${round(endY - radius)} Q${lane} ${endY} ${round(lane + radius)} ${endY} H${endX}`;
    });
    return setGeometry(ds, Math.ceil(lastY + 15));
  }
  const laneStep = count > 1 ? Math.min(8, 18 / (count - 1)) : 0;
  const ds = ys.map((y, i) => {
    const lane = round(avatarX + ((count - 1) / 2 - i) * laneStep);
    const startY = avatarRimY(lane);
    const endY = round(y + 12);
    const radius = round(Math.min(7.5, endX - lane));
    return `M${lane} ${startY} V${round(endY - radius)} Q${lane} ${endY} ${round(lane + radius)} ${endY} H${endX}`;
  });
  setGeometry(ds, Math.ceil(lastY + 15));
}
