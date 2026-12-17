#!/usr/bin/env python3
"""Generate theme-aware, stateful, fat folded-V arrowhead cursors with depth.

States (all follow palette × light/dark):
  arrow   — rest: fat folded V arrowhead, ink/ivory gradient body + accent facet
  hover   — interactive controls: accent gradient body + ink facet, deeper shadow
  pressed — mouse-down: deeper accent body, lifted-in feel (short shadow)
  text    — text fields: bold serif I-beam, ink/ivory gradient with accent core
Disabled uses native `not-allowed` (user-friendly convention).

Depth layers: soft two-pass drop shadow, diagonal gradient body, gradient facet,
specular highlight along the leading edge, inner shade along the trailing edge,
2.2px surface-0 outline. All shapes share one hotspot per size (no jump on hover).

Outputs:
  clients/web/public/cursors/{palette}-{mode}-{state}-{size}.png
  clients/web/src/styles/cursors.css
Run from repo root: python3 design/cursors/gen-cursors.py
"""
from pathlib import Path
import math
import re
import subprocess

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "clients/web"
PALETTES_CSS = (WEB / "src/styles/palettes.css").read_text()
OUT_DIR = WEB / "public/cursors"
OUT_DIR.mkdir(parents=True, exist_ok=True)
CSS_OUT = WEB / "src/styles/cursors.css"
PUBLIC_VERSION = "fold6"

PALETTES = ["discord", "slack", "linear", "mono"]
MODES = ["dark", "light"]
STATES = ["arrow", "hover", "pressed", "text"]
SIZES = [28, 32, 36]
# Hotspots: dart tip at viewBox (2.5,2.5); I-beam centre at (16,16).
HOTSPOTS = {
    "arrow": {s: f"{round(2.5 * s / 32)} {round(2.5 * s / 32)}" for s in SIZES},
    "hover": {s: f"{round(2.5 * s / 32)} {round(2.5 * s / 32)}" for s in SIZES},
    "pressed": {s: f"{round(2.5 * s / 32)} {round(2.5 * s / 32)}" for s in SIZES},
    "text": {s: f"{round(s / 2)} {round(s / 2)}" for s in SIZES},
}

# --- Geometry (viewBox 0 0 32 32) ------------------------------------------


def rounded_poly_path(points, radii):
    """Smooth a polygon with quadratic corner radii — crisp folds, plump tips."""
    count = len(points)
    parts = []
    for index in range(count):
        previous = points[(index - 1 + count) % count]
        current = points[index]
        following = points[(index + 1) % count]
        radius = radii[index]
        previous_length = math.dist(previous, current)
        next_length = math.dist(current, following)
        rp = min(radius, previous_length / 2)
        rn = min(radius, next_length / 2)
        entry_x = current[0] + (previous[0] - current[0]) * rp / previous_length
        entry_y = current[1] + (previous[1] - current[1]) * rp / previous_length
        exit_x = current[0] + (following[0] - current[0]) * rn / next_length
        exit_y = current[1] + (following[1] - current[1]) * rn / next_length
        parts.append(f"{'M' if index == 0 else 'L'}{entry_x:.2f} {entry_y:.2f}")
        parts.append(f"Q{current[0]} {current[1]} {exit_x:.2f} {exit_y:.2f}")
    parts.append("Z")
    return " ".join(parts)


# Fat folded V arrowhead (no tail), upright and extra thick:
# tip (2.5,2.5), right wing (27.2,19.2), concave notch (12.6,19.0),
# lower wing (4.6,30.2). Two plump planes share one crease.
FOLDED = rounded_poly_path(
    [(2.5, 2.5), (27.2, 19.2), (12.6, 19.0), (4.6, 30.2)],
    [0.6, 2.2, 1.5, 2.2],
)
FACET = "M2.5 2.5 L27.2 19.2 L12.6 19.0 Z"
FOLDED_HIGHLIGHT = "M4.2 4.2 L12.3 18.8"
FOLDED_SHADE = "M25.4 19.3 L12.7 19.0 L5.6 28.6"

# Bold serif I-beam, one closed contour, centre (16,16), thicker stems + arms.
IBEAM = (
    "M8.5 3.5 H23.5 C25.4 3.5 26.5 4.6 26.5 6.2 C26.5 7.8 25.4 8.9 23.5 8.9 H19.2 V23.1 H23.5 "
    "C25.4 23.1 26.5 24.2 26.5 25.8 C26.5 27.4 25.4 28.5 23.5 28.5 H8.5 C6.6 28.5 5.5 27.4 5.5 25.8 "
    "C5.5 24.2 6.6 23.1 8.5 23.1 H12.8 V8.9 H8.5 C6.6 8.9 5.5 7.8 5.5 6.2 C5.5 4.6 6.6 3.5 8.5 3.5 Z"
)
IBEAM_HIGHLIGHT = "M9.4 5.0 H22.6"
IBEAM_SHADE = "M9.5 27.1 H22.5"

# --- Color helpers ---------------------------------------------------------


def parse_color(value: str):
    v = value.strip()
    if v.startswith("#"):
        h = v[1:]
        if len(h) == 3:
            h = "".join(c * 2 for c in h)
        return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))
    m = re.match(r"rgba?\(([^)]+)\)", v)
    if m:
        parts = [float(x.strip()) for x in m.group(1).split(",")[:3]]
        return tuple(int(x) for x in parts)
    raise ValueError(f"unsupported color: {value}")


def to_hex(rgb):
    return "#%02x%02x%02x" % tuple(max(0, min(255, round(c))) for c in rgb)


def mix(a: str, b: tuple[int, int, int], t: float) -> str:
    r, g, bl = parse_color(a)
    return to_hex((r + (b[0] - r) * t, g + (b[1] - g) * t, bl + (b[2] - bl) * t))


def lighten(color: str, t: float) -> str:
    return mix(color, (255, 255, 255), t)


def darken(color: str, t: float) -> str:
    return mix(color, (0, 0, 0), t)


def luminance(rgb):
    def lin(c):
        c = c / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (lin(x) for x in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = luminance(parse_color(a)), luminance(parse_color(b))
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def gradient(gid: str, stops: list[str], x1=0.15, y1=0.1, x2=0.85, y2=0.95) -> str:
    mid = (len(stops) - 1) / 2
    parts = []
    for i, color in enumerate(stops):
        off = i / (len(stops) - 1) if len(stops) > 1 else 0
        parts.append(f'<stop offset="{off:.2f}" stop-color="{color}"/>')
    return (
        f'<linearGradient id="{gid}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">'
        + "".join(parts)
        + "</linearGradient>"
    )


def defs(*grads: str) -> str:
    return "<defs>" + "".join(grads) + "</defs>"


def shadow(path: str, dx: float, dy: float, opacity: float, gid: str | None = None) -> str:
    # Two offset passes read as a soft shadow at cursor sizes (no SVG filters needed).
    fill = f'url(#{gid})' if gid else "#000000"
    return (
        f'<path d="{path}" transform="translate({dx * 0.55:.2f} {dy * 0.55:.2f})" fill="{fill}" opacity="{opacity * 0.55:.2f}"/>'
        f'<path d="{path}" transform="translate({dx:.2f} {dy:.2f})" fill="{fill}" opacity="{opacity:.2f}"/>'
    )


def folded_svg(body_a: str, body_b: str, body_c: str, facet_a: str, facet_b: str, facet_c: str,
               outline: str, shadow_opacity: float, shadow_dx: float, shadow_dy: float,
               highlight_opacity: float, shade_opacity: float, gid_suffix: str = "") -> str:
    gid_body = f"b{gid_suffix}"
    gid_facet = f"f{gid_suffix}"
    gid_clip = f"c{gid_suffix}"
    highlight = lighten(body_a, 0.55)
    shade = "#000000"
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
  {defs(gradient(gid_body, [body_a, body_b, body_c]), gradient(gid_facet, [facet_a, facet_b, facet_c]), f'<clipPath id="{gid_clip}"><path d="{FOLDED}"/></clipPath>')}
  {shadow(FOLDED, shadow_dx, shadow_dy, shadow_opacity)}
  <path d="{FOLDED}" fill="url(#{gid_body})"/>
  <path d="{FACET}" fill="url(#{gid_facet})" clip-path="url(#{gid_clip})"/>
  <path d="{FOLDED_HIGHLIGHT}" fill="none" stroke="{highlight}" stroke-width="1.2" stroke-linecap="round" opacity="{highlight_opacity}"/>
  <path d="{FOLDED_SHADE}" fill="none" stroke="{shade}" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" opacity="{shade_opacity * 0.8:.2f}"/>
  <path d="{FOLDED}" fill="none" stroke="{outline}" stroke-width="2.6" stroke-linejoin="round"/>
</svg>'''


def ibeam_svg(body_a: str, body_b: str, body_c: str, accent: str, accent_dark: str, outline: str) -> str:
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32">
  {defs(gradient("ib", [body_a, body_b, body_c]), gradient("ia", [lighten(accent, 0.25), accent, accent_dark], 0.2, 0.1, 0.8, 0.9))}
  {shadow(IBEAM, 1.15, 1.5, 0.52)}
  <path d="{IBEAM}" fill="url(#ib)"/>
  <rect x="13.5" y="12.2" width="5.0" height="7.6" rx="1.4" fill="url(#ia)"/>
  <path d="{IBEAM_HIGHLIGHT}" fill="none" stroke="{lighten(body_a, 0.6)}" stroke-width="1.15" stroke-linecap="round" opacity="0.55"/>
  <path d="{IBEAM_SHADE}" fill="none" stroke="#000000" stroke-width="1.5" stroke-linecap="round" opacity="0.26"/>
  <path d="{IBEAM}" fill="none" stroke="{outline}" stroke-width="2.4" stroke-linejoin="round"/>
</svg>'''


def read_tokens():
    tokens = {}
    pat = re.compile(
        r'html(\.dark)?\[data-palette="([^"]+)"\](:not\(\.dark\))?\s*\{([^}]*)\}', re.S
    )
    for m in pat.finditer(PALETTES_CSS):
        dark, pal, light, body = m.groups()
        if not (dark or light):
            continue
        mode = "dark" if dark else "light"
        tokens[(pal, mode)] = dict(re.findall(r'--([a-z0-9-]+):\s*([^;]+);', body))
    return tokens


def build_designs(t):
    text = t["text-primary"].strip()
    accent = t.get("accent-text", t["accent"]).strip()
    surface = t["surface-0"].strip()
    outline = surface

    # Default: ink/ivory gradient body with accent facet.
    arrow = folded_svg(
        lighten(text, 0.42), text, darken(text, 0.24),
        lighten(accent, 0.32), accent, darken(accent, 0.20),
        outline, shadow_opacity=0.62, shadow_dx=1.35, shadow_dy=1.9,
        highlight_opacity=0.62, shade_opacity=0.26,
    )
    # Hover: accent body + ink facet; stronger shadow reads as "lifted".
    hover = folded_svg(
        lighten(accent, 0.38), accent, darken(accent, 0.22),
        lighten(text, 0.35), text, darken(text, 0.25),
        outline, shadow_opacity=0.7, shadow_dx=1.55, shadow_dy=2.2,
        highlight_opacity=0.68, shade_opacity=0.28, gid_suffix="h",
    )
    # Pressed: deeper accent body, shallower shadow + stronger shade = pressed in.
    pressed_body = darken(accent, 0.20)
    pressed = folded_svg(
        darken(accent, 0.05), pressed_body, darken(accent, 0.36),
        lighten(accent, 0.55), lighten(accent, 0.30), accent,
        outline, shadow_opacity=0.42, shadow_dx=0.65, shadow_dy=0.9,
        highlight_opacity=0.4, shade_opacity=0.38, gid_suffix="p",
    )
    field = ibeam_svg(
        lighten(text, 0.42), text, darken(text, 0.24),
        accent, darken(accent, 0.24), outline,
    )
    return {"arrow": (arrow, text), "hover": (hover, accent), "pressed": (pressed, pressed_body), "text": (field, text)}


def main():
    tokens = read_tokens()
    lines = [
        "/* GENERATED by design/cursors/gen-cursors.py — do not edit by hand. */",
        "/* Stateful, theme-aware fat folded-V arrowhead cursors with depth + I-beam text cursor. */",
        "@media (pointer: fine) {",
        "  :root, html {",
        f"    --cursor-arrow: var(--cursor-arrow-{SIZES[0]});",
        f"    --cursor-hover: var(--cursor-hover-{SIZES[0]});",
        f"    --cursor-pressed: var(--cursor-pressed-{SIZES[0]});",
        f"    --cursor-text: var(--cursor-text-{SIZES[0]});",
        "  }",
        f'  html[data-cursor-size="md"] {{ --cursor-arrow: var(--cursor-arrow-{SIZES[1]}); --cursor-hover: var(--cursor-hover-{SIZES[1]}); --cursor-pressed: var(--cursor-pressed-{SIZES[1]}); --cursor-text: var(--cursor-text-{SIZES[1]}); }}',
        f'  html[data-cursor-size="lg"] {{ --cursor-arrow: var(--cursor-arrow-{SIZES[2]}); --cursor-hover: var(--cursor-hover-{SIZES[2]}); --cursor-pressed: var(--cursor-pressed-{SIZES[2]}); --cursor-text: var(--cursor-text-{SIZES[2]}); }}' 
    ]
    rendered = 0
    worst = {}
    expected = {
        f"{pal}-{mode}-{state}-{size}.png"
        for pal in PALETTES
        for mode in MODES
        for state in STATES
        for size in SIZES
    }
    for stale in OUT_DIR.glob("*.png"):
        if stale.name not in expected:
            stale.unlink()
    for pal in PALETTES:
        for mode in MODES:
            t = tokens.get((pal, mode))
            if not t:
                raise SystemExit(f"missing tokens for {pal}/{mode}")
            surface = t["surface-0"].strip()
            designs = build_designs(t)
            for state, (svg_text, probe_color) in designs.items():
                ratio = contrast(probe_color, surface)
                worst[state] = min(worst.get(state, 99.0), ratio)
                # WCAG 1.4.11 non-text contrast ≥3:1.
                if ratio < 3.0:
                    raise SystemExit(f"contrast {ratio:.2f}:1 < 3:1 for {pal}/{mode}/{state}")
                tmp_svg = Path("/tmp/opencode") / f"cur-{pal}-{mode}-{state}.svg"
                tmp_svg.parent.mkdir(parents=True, exist_ok=True)
                tmp_svg.write_text(svg_text)
                for size in SIZES:
                    out = OUT_DIR / f"{pal}-{mode}-{state}-{size}.png"
                    subprocess.run(
                        [
                            "convert", "-background", "none", "-density", "384",
                            str(tmp_svg), "-resize", f"{size}x{size}", str(out),
                        ],
                        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                    )
                    rendered += 1
            sel = (
                f'html.dark[data-palette="{pal}"]'
                if mode == "dark"
                else f'html[data-palette="{pal}"]:not(.dark)'
            )
            lines.append(f"  {sel} {{")
            for state in STATES:
                for size in SIZES:
                    hs = HOTSPOTS[state][size]
                    fallback = "text" if state == "text" else ("pointer" if state in ("hover", "pressed") else "default")
                    lines.append(
                        f'    --cursor-{state}-{size}: url("/cursors/{pal}-{mode}-{state}-{size}.png?v={PUBLIC_VERSION}") {hs}, {fallback};'
                    )
            lines.append("  }")
    lines.append("}")
    CSS_OUT.write_text("\n".join(lines) + "\n")

    # Static source SVGs = Discord dark defaults.
    t = tokens[("discord", "dark")]
    svgs = build_designs(t)
    for state in STATES:
        (ROOT / f"design/cursors/cursor-{state}.svg").write_text(svgs[state][0])

    print(f"rendered {rendered} cursors; wrote {CSS_OUT.relative_to(ROOT)}")
    print(f"min contrast vs surface-0 across all {len(tokens)} themes:")
    for state, ratio in worst.items():
        print(f"  {state:8s} {ratio:5.2f}:1")


if __name__ == "__main__":
    main()
