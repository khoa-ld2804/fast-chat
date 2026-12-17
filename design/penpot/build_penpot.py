#!/usr/bin/env python3
"""Build the Chat design system as an importable Penpot (.penpot) file.

Reads the live semantic tokens from ``src/styles/palettes.css`` and emits:
  * 8 palette token sets (4 themes x light/dark) + Geometry set, as design tokens
  * Foundations, Design Lab, Workspace, and one library page per component family

Usage:
    python3 design/penpot/build_penpot.py [--out chat-design-system.penpot]
"""
from __future__ import annotations

import argparse
import copy
import json
import re
import uuid
import zipfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WEB = ROOT / "clients" / "web"
PALETTES_CSS = WEB / "src" / "styles" / "palettes.css"

ZERO = "00000000-0000-0000-0000-000000000000"
FONT_IDS = {
    "Geist": "geist",
    "Bricolage Grotesque": "bricolagegrotesque",
    "Geist Mono": "geistmono",
}
FEATURES = [
    "fdata/path-data",
    "design-tokens/v1",
    "variants/v1",
    "layout/grid",
    "components/v2",
    "fdata/shape-data-type",
]
MIGRATIONS = [
    "legacy-2", "legacy-3", "legacy-5", "legacy-6", "legacy-7", "legacy-8",
    "legacy-9", "legacy-10", "legacy-11", "legacy-12", "legacy-13", "legacy-14",
    "legacy-16", "legacy-17", "legacy-18", "legacy-19", "legacy-25", "legacy-26",
    "legacy-27", "legacy-28", "legacy-29", "legacy-31", "legacy-32", "legacy-33",
    "legacy-34", "legacy-36", "legacy-37", "legacy-38", "legacy-39", "legacy-40",
    "legacy-41", "legacy-42", "legacy-43", "legacy-44", "legacy-45", "legacy-46",
    "legacy-47", "legacy-48", "legacy-49", "legacy-50", "legacy-51", "legacy-52",
    "legacy-53", "legacy-54", "legacy-55", "legacy-56", "legacy-57", "legacy-59",
    "legacy-62", "legacy-65", "legacy-66", "legacy-67",
    "0001-remove-tokens-from-groups", "0002-normalize-bool-content-v2",
    "0002-clean-shape-interactions", "0003-fix-root-shape",
    "0003-convert-path-content-v2", "0005-deprecate-image-type",
    "0006-fix-old-texts-fills", "0008-fix-library-colors-v4",
    "0009-clean-library-colors", "0009-add-partial-text-touched-flags",
    "0010-fix-swap-slots-pointing-non-existent-shapes",
    "0011-fix-invalid-text-touched-flags", "0012-fix-position-data",
    "0013-fix-component-path", "0013-clear-invalid-strokes-and-fills",
    "0014-fix-tokens-lib-duplicate-ids", "0014-clear-components-nil-objects",
    "0015-fix-text-attrs-blank-strings", "0015-clean-shadow-color",
    "0016-copy-fills-from-position-data-to-text-node",
    "0017-fix-layout-flex-dir", "0018-remove-unneeded-objects-from-components",
    "0019-fix-missing-swap-slots", "0020-sync-component-id-with-near-main",
    "0021-fix-shape-svg-attrs", "0022-normalize-component-root-and-resync",
    "0023-repair-token-themes-with-inexistent-sets",
    "0024b-fix-stroke-cap-placement", "0025-repair-empty-text-content",
    "0026-fix-svg-raw-shapes-uuids",
]


def uid() -> str:
    return str(uuid.uuid4())


def n(v: float) -> float:
    return round(float(v), 3)


# --------------------------------------------------------------------------
# Penpot shape builder
# --------------------------------------------------------------------------

def _selrect(node: "Node") -> dict:
    x, y, w, h = node.x, node.y, node.width, node.height
    return {
        "x": n(x), "y": n(y), "width": n(w), "height": n(h),
        "x1": n(x), "y1": n(y), "x2": n(x + w), "y2": n(y + h),
    }


def _points(node: "Node") -> list[dict]:
    x, y, w, h = node.x, node.y, node.width, node.height
    return [{"x": n(x), "y": n(y)}, {"x": n(x + w), "y": n(y)},
            {"x": n(x + w), "y": n(y + h)}, {"x": n(x), "y": n(y + h)}]


def fill(color: str | None, opacity: float = 1.0) -> dict:
    return {"fillColor": color or "#000000", "fillOpacity": opacity}


def stroke(color: str, width: float = 1.0, opacity: float = 1.0) -> dict:
    return {
        "strokeColor": color, "strokeOpacity": opacity, "strokeWidth": width,
        "strokeStyle": "solid", "strokeAlignment": "inner",
    }


@dataclass
class Node:
    typ: str
    name: str
    x: float
    y: float
    width: float
    height: float
    id: str = field(default_factory=uid)
    fills: list[dict] = field(default_factory=list)
    strokes: list[dict] = field(default_factory=list)
    radius: float = 0.0
    children: list["Node"] = field(default_factory=list)
    content: dict | None = None
    grow_type: str | None = None
    txt_align: str = "left"
    hidden: bool = False
    component_id: str | None = None
    clip: bool = False
    extra: dict = field(default_factory=dict)

    # container API -------------------------------------------------------
    def add(self, child: "Node") -> "Node":
        self.children.append(child)
        return child

    # serialization -------------------------------------------------------
    def to_dict(self, parent_id: str, page_id: str, frame_id: str) -> dict:
        s: dict = {
            "id": self.id, "name": self.name, "type": self.typ,
            "x": n(self.x), "y": n(self.y), "width": n(self.width), "height": n(self.height),
            "rotation": 0, "selrect": _selrect(self), "points": _points(self),
            "transform": {"a": 1.0, "b": 0.0, "c": 0.0, "d": 1.0, "e": 0.0, "f": 0.0},
            "transformInverse": {"a": 1.0, "b": 0.0, "c": 0.0, "d": 1.0, "e": 0.0, "f": 0.0},
            "parentId": parent_id, "frameId": frame_id,
            "flipX": None, "flipY": None, "hideFillOnExport": False,
            "r2": 0, "proportionLock": False, "pageId": page_id,
            "r3": 0, "r1": 0, "strokes": self.strokes, "proportion": 1.0, "r4": 0,
            "fills": self.fills, "shapes": [c.id for c in self.children],
        }
        if self.radius:
            r = n(self.radius)
            s.update({"r1": r, "r2": r, "r3": r, "r4": r})
        if self.typ == "frame":
            s.update({"showContent": self.clip, "hideInViewer": False})
        if self.hidden:
            s["hidden"] = True
        if self.typ == "text":
            s["content"] = self.content
            s["growType"] = self.grow_type or "fixed"
            s["textAlign"] = self.txt_align
            s["positionData"] = []
        if self.component_id:
            self.extra["componentId"] = self.component_id
            self.extra.setdefault("mainInstance", True)
            self.extra.setdefault("componentRoot", True)
        s.update(self.extra)
        return s


class Page:
    def __init__(self, name: str, background: str):
        self.id = uid()
        self.name = name
        self.background = background
        self.top: list[Node] = []

    def add(self, node: Node) -> Node:
        self.top.append(node)
        return node


def shape(typ: str, name: str, x: float, y: float, w: float, h: float, *,
          color: str | None = None, color_opacity: float = 1.0,
          border: str | None = None, border_w: float = 1.0, border_opacity: float = 1.0,
          radius: float = 0.0, clip: bool = False) -> Node:
    node = Node(typ=typ, name=name, x=x, y=y, width=w, height=h)
    if color is not None:
        node.fills = [fill(color, color_opacity)]
    if border is not None:
        node.strokes = [stroke(border, border_w, border_opacity)]
    if radius:
        node.radius = radius
    if clip:
        node.clip = True
    return node


def frame(name: str, x: float, y: float, w: float, h: float, *,
          color: str | None = None, color_opacity: float = 1.0,
          border: str | None = None, border_w: float = 1.0, radius: float = 0.0,
          clip: bool = False) -> Node:
    return shape("frame", name, x, y, w, h, color=color, color_opacity=color_opacity,
                 border=border, border_w=border_w, radius=radius, clip=clip)


def rect(name: str, x: float, y: float, w: float, h: float, *,
         color: str | None = None, color_opacity: float = 1.0,
         border: str | None = None, border_w: float = 1.0, border_opacity: float = 1.0,
         radius: float = 0.0) -> Node:
    return shape("rect", name, x, y, w, h, color=color, color_opacity=color_opacity,
                 border=border, border_w=border_w, border_opacity=border_opacity, radius=radius)


def circle(name: str, x: float, y: float, diameter: float, *,
           color: str | None = None, color_opacity: float = 1.0,
           border: str | None = None, border_w: float = 1.0) -> Node:
    return shape("circle", name, x, y, diameter, diameter, color=color,
                 color_opacity=color_opacity, border=border, border_w=border_w)


def _text_style(size: float, color: str, weight: str, family: str, lh: float,
                italic: bool, ls: float) -> dict:
    return {
        "fontId": FONT_IDS.get(family, family.lower().replace(" ", "")),
        "fontFamily": family,
        "fontVariantId": "regular",
        "fontSize": str(size),
        "fontWeight": str(weight),
        "fontStyle": "italic" if italic else "normal",
        "lineHeight": str(lh),
        "letterSpacing": str(ls),
        "textTransform": "none",
        "textDecoration": "none",
        "textAlign": "left",
        "fills": [fill(color)],
    }


def text(name: str, x: float, y: float, w: float, h: float, value: str, *,
         size: float = 13.5, color: str = "#f5f7ff", weight: str = "400",
         family: str = "Geist", lh: float = 1.4, italic: bool = False,
         align: str = "left", ls: float = 0.0) -> Node:
    """Single-style text node. Height may be generous; content flows from top."""
    style = _text_style(size, color, weight, family, lh, italic, ls)
    p_style = {"textAlign": align, "textDirection": "ltr"}
    node = Node(typ="text", name=name, x=x, y=y, width=w, height=h)
    node.content = {
        "type": "root", "verticalAlign": "top",
        "children": [{"type": "paragraph-set", "children": [
            {"type": "paragraph", "textAlign": align, "textDirection": "ltr",
             "children": [dict(text=value, **style)]}
        ]}],
    }
    node.fills = [fill(color)]
    node.txt_align = align
    return node


def rich(name: str, x: float, y: float, w: float, h: float,
         parts: list[tuple[str, dict]], *, align: str = "left") -> Node:
    """Mixed-style single paragraph, e.g. author + time + pin glyph."""
    children = []
    base_color = "#f5f7ff"
    for value, opt in parts:
        style = _text_style(opt.get("size", 13.5), opt.get("color", base_color),
                            opt.get("weight", "400"), opt.get("family", "Geist"),
                            opt.get("lh", 1.4), opt.get("italic", False), opt.get("ls", 0.0))
        style["textAlign"] = align
        children.append(dict(text=value, **style))
    node = Node(typ="text", name=name, x=x, y=y, width=w, height=h)
    node.content = {
        "type": "root", "verticalAlign": "top",
        "children": [{"type": "paragraph-set", "children": [
            {"type": "paragraph", "textAlign": align, "textDirection": "ltr", "children": children}
        ]}],
    }
    node.fills = [fill(base_color)]
    node.txt_align = align
    return node


def centered_text(name: str, x: float, y: float, w: float, h: float, value: str, *,
                  size: float = 12.5, color: str = "#f5f7ff", weight: str = "500",
                  family: str = "Geist", lh: float = 1.2, ls: float = 0.0) -> Node:
    """Text vertically centered inside a box (approximate via top padding)."""
    top = y + max(0.0, (h - size * lh) / 2)
    node = text(name, x, top, w, size * lh + 2, value, size=size, color=color,
                weight=weight, family=family, lh=lh, align="center", ls=ls)
    return node


# --------------------------------------------------------------------------
# Palette + design token parsing
# --------------------------------------------------------------------------

THEME_META = [
    ("discord", "Discord", "dark", "Deep space navy and electric blurple", "#0B0D12"),
    ("discord", "Discord", "light", "Porcelain canvas, cool blue-grey rails", "#FFFFFF"),
    ("slack", "Slack", "dark", "Slack dark gray with aubergine rails and Slack blue", "#1A1D21"),
    ("slack", "Slack", "light", "White canvas with aubergine sidebar and Slack blue", "#FFFFFF"),
    ("linear", "Linear", "dark", "Measured ink and electric indigo", "#08090A"),
    ("linear", "Linear", "light", "Crisp paper, slate type, indigo focus", "#FCFCFD"),
    ("mono", "Mono", "dark", "Pure black and white, zero hue", "#050505"),
    ("mono", "Mono", "light", "Pure white and black, zero hue", "#FFFFFF"),
]

SELECTOR_LABELS = {
    ':root,\nhtml.dark,\nhtml.dark[data-palette="discord"]': ("discord", "dark"),
    'html[data-palette="discord"]:not(.dark)': ("discord", "light"),
    'html.dark[data-palette="slack"]': ("slack", "dark"),
    'html[data-palette="slack"]:not(.dark)': ("slack", "light"),
    'html.dark[data-palette="linear"]': ("linear", "dark"),
    'html[data-palette="linear"]:not(.dark)': ("linear", "light"),
    'html.dark[data-palette="mono"]': ("mono", "dark"),
    'html[data-palette="mono"]:not(.dark)': ("mono", "light"),
}


def parse_palettes() -> dict[tuple[str, str], dict[str, str]]:
    css = PALETTES_CSS.read_text()
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    result: dict[tuple[str, str], dict[str, str]] = {}
    for selector, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
        sel = selector.strip()
        label = SELECTOR_LABELS.get(sel)
        if not label:
            continue
        tokens: dict[str, str] = {}
        for prop, value in re.findall(r"--([\w-]+)\s*:\s*([^;]+);", body):
            tokens[prop] = value.strip()
        result[label] = tokens
    missing = [m for m in THEME_META if (m[0], m[2]) not in result]
    if missing:
        raise SystemExit(f"Missing palette blocks in palettes.css: {missing}")
    return result


PALETTES = parse_palettes()

COLOR_TOKENS = [
    ("surface-0", "surface.0"), ("surface-1", "surface.1"), ("surface-2", "surface.2"),
    ("surface-3", "surface.3"), ("surface-inset", "surface.inset"),
    ("border-subtle", "border.subtle"), ("border-strong", "border.strong"),
    ("text-primary", "text.primary"), ("text-secondary", "text.secondary"),
    ("text-tertiary", "text.tertiary"), ("text-on-accent", "text.on-accent"),
    ("accent", "accent.base"), ("accent-hover", "accent.hover"),
    ("accent-soft", "accent.soft"), ("accent-border", "accent.border"),
    ("accent-text", "accent.text"), ("accent-2", "accent.secondary"),
    ("success", "status.success"), ("success-soft", "status.success-soft"),
    ("warning", "status.warning"), ("warning-soft", "status.warning-soft"),
    ("danger", "status.danger"), ("danger-soft", "status.danger-soft"),
    ("bubble-mine-bg", "bubble.mine-bg"), ("bubble-other-bg", "bubble.other-bg"),
    ("focus-ring", "focus.ring"), ("overlay", "overlay.base"),
]


def hex_color(value: str) -> str | None:
    value = value.strip()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", value):
        return value.upper()
    if re.fullmatch(r"#[0-9a-fA-F]{3}", value):
        return "#" + "".join(c * 2 for c in value[1:]).upper()
    return None


def build_tokens() -> dict:
    sets: dict[str, dict] = {}
    themes = []
    for pid, label, mode, blurb, _bg in THEME_META:
        raw = PALETTES[(pid, mode)]
        set_name = f"{label} {mode.capitalize()}"
        tokens: dict = {}
        for css_name, token_name in COLOR_TOKENS:
            val = raw.get(css_name)
            if not val:
                continue
            color = hex_color(val)
            if color is None:
                continue  # rgba overlay stays in CSS; DTCG color needs hex here
            parts = token_name.split(".")
            cur = tokens
            for p in parts[:-1]:
                cur = cur.setdefault(p, {})
            cur[parts[-1]] = {"$value": color, "$type": "color"}
        # Shadows + overlay kept as descriptive string tokens
        tokens.setdefault("shadow", {})
        raw_shadow_1 = raw.get("shadow-1", "")
        tokens["shadow"]["1"] = {"$value": raw_shadow_1, "$type": "string",
                                 "description": "Resting elevation"}
        tokens["shadow"]["2"] = {"$value": raw.get("shadow-2", ""), "$type": "string",
                                 "description": "Overlay elevation"}
        sets[set_name] = tokens
        themes.append({
            "id": f"{pid}-{mode}", "name": mode.capitalize(), "group": label,
            "description": blurb,
            "selectedTokenSets": {set_name: "enabled"},
        })

    geometry: dict = {
        "radius": {
            "sm": {"$value": 6, "$type": "dimension", "description": "Chips, keys"},
            "md": {"$value": 10, "$type": "dimension", "description": "Controls"},
            "lg": {"$value": 14, "$type": "dimension", "description": "Cards, dialogs"},
            "xl": {"$value": 20, "$type": "dimension", "description": "Hero sheets"},
        },
        "radius-preset": {
            "sharp": {"$value": "2 / 5 / 8 / 12", "$type": "string"},
            "soft": {"$value": "6 / 10 / 14 / 20", "$type": "string"},
            "round": {"$value": "10 / 16 / 22 / 30", "$type": "string"},
        },
        "layout": {
            "rail-w": {"$value": 60, "$type": "dimension"},
            "sidebar-w": {"$value": 268, "$type": "dimension"},
            "header-h": {"$value": 68, "$type": "dimension"},
            "panel-w": {"$value": 364, "$type": "dimension"},
            "row-h": {"$value": 30, "$type": "dimension"},
        },
        "font": {
            "display": {"$value": "Bricolage Grotesque", "$type": "fontFamily"},
            "editorial": {"$value": "Geist", "$type": "fontFamily"},
            "ui": {"$value": "Geist", "$type": "fontFamily"},
            "mono": {"$value": "Geist Mono", "$type": "fontFamily"},
        },
        "font-size": {
            "micro": {"$value": 10, "$type": "fontSize"},
            "caption": {"$value": 11.5, "$type": "fontSize"},
            "small": {"$value": 12.5, "$type": "fontSize"},
            "body": {"$value": 13.5, "$type": "fontSize"},
            "lead": {"$value": 14.5, "$type": "fontSize"},
            "title": {"$value": 24, "$type": "fontSize"},
            "display": {"$value": 44, "$type": "fontSize"},
        },
        "motion": {
            "fast": {"$value": "120ms", "$type": "string"},
            "base": {"$value": "150ms", "$type": "string"},
            "settle": {"$value": "180ms", "$type": "string"},
            "cursor-up": {"$value": "24ms / frame", "$type": "string"},
            "cursor-down": {"$value": "34ms / frame", "$type": "string"},
        },
        "cursor": {
            "md-speed": {"$value": "2400 px/s", "$type": "string"},
            "lg-speed": {"$value": "4200 px/s", "$type": "string"},
            "max-px": {"$value": 34, "$type": "dimension"},
        },
    }
    sets["Geometry"] = geometry
    return {
        "sets": sets,  # removed during serialization; replaced by top-level set keys
        "$themes": themes,
        "$metadata": {
            "tokenSetOrder": [f"{l} {m.capitalize()}" for _, l, m, _, _ in THEME_META] + ["Geometry"],
            "activeThemes": ["Discord/Dark"],
            "activeSets": ["Discord Dark", "Geometry"],
        },
    }


def flatten_tokens(tokens: dict) -> dict:
    out: dict = {}
    for k, v in tokens.items():
        if k == "sets":
            for set_name, set_tokens in v.items():
                out[set_name] = set_tokens
        else:
            out[k] = v
    return out


# --------------------------------------------------------------------------
# Small visual helpers (palette-aware)
# --------------------------------------------------------------------------

def P(palette: dict[str, str], key: str, fallback: str = "#000000") -> str:
    return palette.get(key, fallback)


def tone_colors(p: dict[str, str], tone: str) -> tuple[str, str, str]:
    """(background, foreground, border) for a semantic tone."""
    if tone == "accent":
        return P(p, "accent-soft"), P(p, "accent-text"), P(p, "accent-border")
    if tone == "neutral":
        return P(p, "surface-2"), P(p, "text-secondary"), P(p, "border-subtle")
    if tone == "danger":
        return P(p, "danger-soft"), P(p, "danger"), P(p, "danger")
    if tone == "success":
        return P(p, "success-soft"), P(p, "success"), P(p, "success")
    if tone == "warning":
        return P(p, "warning-soft"), P(p, "warning"), P(p, "warning")
    return P(p, "surface-2"), P(p, "text-secondary"), P(p, "border-subtle")


def add_avatar(parent: Node, x: float, y: float, size: float, initials: str,
               color: str, p: dict[str, str], presence: str | None = None,
               ring: str | None = None) -> None:
    parent.add(circle(f"Avatar · {initials}", x, y, size, color=color))
    parent.add(centered_text("Initials", x, y, size, size, initials,
                             size=max(8.5, size * 0.37), color="#FFFFFF", weight="600"))
    if presence:
        dot_color = {
            "online": P(p, "success"), "idle": P(p, "warning"),
            "dnd": P(p, "danger"), "offline": P(p, "text-tertiary"),
        }.get(presence, P(p, "text-tertiary"))
        d = max(8.0, size * 0.3)
        px = x + size - d * 0.7
        py = y + size - d * 0.7
        parent.add(circle("Presence ring", px - 2, py - 2, d + 4, color=ring or P(p, "surface-1")))
        parent.add(circle(f"Presence · {presence}", px, py, d, color=dot_color))


def add_kbd(parent: Node, x: float, y: float, label: str, p: dict[str, str],
            subtle: bool = False) -> float:
    w = max(20, 10 + len(label) * 6.6)
    f = frame(f"Kbd · {label}", x, y, w, 21,
              color=P(p, "surface-inset") if not subtle else None,
              border=P(p, "border-subtle") if not subtle else None,
              radius=5)
    f.add(centered_text("Key", 0, 0, w, 21, label, size=10.5,
                        color=P(p, "text-tertiary"), weight="500", family="Geist Mono"))
    parent.add(f)
    return w


def add_badge(parent: Node, x: float, y: float, label: str, p: dict[str, str],
              tone: str = "accent", dot: bool = False) -> float:
    bg, fg, _border = tone_colors(p, tone)
    w = (26 if dot else 0) + 14 + len(label) * 6.1
    h = 20
    f = frame(f"Badge · {label}", x, y, w, h, color=bg, radius=h / 2)
    tx = 0
    if dot:
        f.add(circle("Dot", 8, (h - 6) / 2, 6, color=fg))
        tx = 8
    f.add(centered_text("Label", tx, 0, w - tx, h, label, size=10.5, color=fg, weight="600"))
    parent.add(f)
    return w


def add_button(parent: Node, x: float, y: float, label: str, p: dict[str, str], *,
               variant: str = "primary", size: str = "md", width: float | None = None,
               loading: bool = False, disabled: bool = False, glyph: str | None = None) -> float:
    h = {"sm": 32, "md": 36, "lg": 40}[size]
    fs = {"sm": 13.0, "md": 13.0, "lg": 14.0}[size]
    w = width if width is not None else max(72, 34 + len(label) * fs * 0.58 + (18 if glyph else 0))
    tones = {
        "primary": (P(p, "accent"), P(p, "text-on-accent"), None),
        "secondary": (P(p, "surface-1"), P(p, "text-primary"), P(p, "border-strong")),
        "subtle": (P(p, "surface-2"), P(p, "text-primary"), None),
        "ghost": (None, P(p, "text-secondary"), None),
        "danger": (P(p, "danger"), P(p, "text-on-accent"), None),
    }
    bg, fg, border = tones[variant]
    f = frame(f"Button · {label}", x, y, w, h, color=bg, border=border,
              radius=P_RADIUS_MD, color_opacity=0.5 if disabled else 1.0)
    display = ("◦ " + label) if loading else ((glyph + "  " + label) if glyph else label)
    f.add(centered_text("Label", 0, 0, w, h, display, size=fs, color=fg, weight="500"))
    parent.add(f)
    return w


P_RADIUS_MD = 10


def add_icon_button(parent: Node, x: float, y: float, glyph: str, p: dict[str, str], *,
                    size: float = 32, active: bool = False, label: str | None = None) -> Node:
    f = frame(f"Icon button · {label or glyph}", x, y, size, size,
              color=P(p, "surface-2") if active else None, radius=8)
    f.add(centered_text("Glyph", 0, 0, size, size, glyph, size=size * 0.46,
                        color=P(p, "text-primary") if active else P(p, "text-secondary"),
                        weight="500"))
    parent.add(f)
    return f


def add_switch(parent: Node, x: float, y: float, p: dict[str, str], on: bool = True,
               label: str | None = None) -> Node:
    f = frame("Switch", x, y, 38, 22, color=P(p, "accent") if on else P(p, "surface-3"), radius=11)
    f.add(circle("Knob", 19 if on else 3, 3, 16, color="#FFFFFF"))
    parent.add(f)
    return f


def add_checkbox(parent: Node, x: float, y: float, p: dict[str, str], checked: bool = True) -> None:
    f = frame("Checkbox", x, y, 16, 16,
              color=P(p, "accent") if checked else P(p, "surface-inset"),
              border=None if checked else P(p, "border-strong"), radius=4)
    if checked:
        f.add(centered_text("Check", 0, 0, 16, 16, "✓", size=11, color=P(p, "text-on-accent"),
                            weight="700"))
    parent.add(f)


def add_divider(parent: Node, x: float, y: float, w: float, p: dict[str, str],
                vertical: bool = False, h: float = 0) -> None:
    if vertical:
        parent.add(rect("Divider", x, y, 1, h, color=P(p, "border-subtle")))
    else:
        parent.add(rect("Divider", x, y, w, 1, color=P(p, "border-subtle")))


def add_input(parent: Node, x: float, y: float, w: float, p: dict[str, str], *,
              label: str | None = None, value: str = "", placeholder: str = "",
              hint: str | None = None, error: str | None = None,
              variant: str = "default", disabled: bool = False, invalid: bool = False,
              size: str = "md", leading: str | None = None, trailing: str | None = None,
              focused: bool = False) -> float:
    """Draws a labeled field; returns total height."""
    h = {"sm": 32, "md": 36, "lg": 40}[size]
    fs = 14.0 if size == "lg" else 13.0
    cy = y
    if label:
        parent.add(text(f"Label · {label}", x, cy, w, 16, label, size=12.5,
                        color=P(p, "text-primary"), weight="500", lh=1.2))
        cy += 21
    bg = P(p, "surface-2") if (variant == "filled" or disabled) else P(p, "surface-inset")
    border = P(p, "danger") if (error or invalid) else (
        P(p, "accent-border") if focused else P(p, "border-subtle"))
    field = frame(f"Input · {label or placeholder or 'field'}", x, cy, w, h,
                  color=bg, border=border, radius=10)
    if focused:
        field.strokes.append(stroke(P(p, "focus-ring"), 2.0, 0.45))
    tx = 12.0
    if leading:
        field.add(text("Leading icon", 11, (h - 16) / 2, 18, 18, leading, size=14,
                       color=P(p, "text-tertiary"), lh=1.1))
        tx = 32.0
    shown = value if value else placeholder
    color = P(p, "text-primary") if value else P(p, "text-tertiary")
    field.add(text("Value", tx, (h - fs * 1.4) / 2, w - tx - (56 if trailing else 12), fs * 1.45,
                   shown, size=fs, color=color, lh=1.4))
    if trailing:
        if len(trailing) <= 3:
            kw = max(20, 10 + len(trailing) * 6.6)
            add_kbd(field, w - kw - 8, (h - 21) / 2, trailing, p)
        else:
            field.add(text("Trailing", w - 58, (h - 16) / 2, 46, 16, trailing, size=11,
                           color=P(p, "text-tertiary"), align="right", lh=1.4))
    parent.add(field)
    cy += h
    message = error or hint
    if message:
        cy += 6
        parent.add(text("Error" if error else "Hint", x, cy, w, 30, message, size=11.5,
                        color=P(p, "danger") if error else P(p, "text-tertiary"), lh=1.4))
        cy += 18 if len(message) < int(w / 6.0) else 32
    return cy - y


def add_tabs(parent: Node, x: float, y: float, p: dict[str, str],
             items: list[tuple[str, str | None]], active: str, width: float | None = None) -> None:
    tw = width or sum(54 + len(label) * 7.2 + (24 if count else 0) for label, count in items) + 28
    f = frame("Tabs", x, y, tw, 40)
    cur = 12.0
    for label, count in items:
        w = 26 + len(label) * 7.2 + (22 if count else 10)
        is_active = label == active
        f.add(text(f"Tab · {label}", cur, 11, w, 18, label, size=13.0,
                   color=P(p, "text-primary") if is_active else P(p, "text-secondary"),
                   weight="500" if is_active else "400", lh=1.3))
        if count:
            cw = 10 + len(count) * 6.6
            f.add(text("Count", cur + w - 20, 12, 24, 16, count, size=10.5,
                       color=P(p, "text-tertiary"), family="Geist Mono", lh=1.2))
        if is_active:
            f.add(rect("Active indicator", cur, 37, min(w - 12, 28 + len(label) * 7.2), 2.5,
                       color=P(p, "accent"), radius=1.5))
        cur += w
    f.add(rect("Baseline", 0, 39, tw, 1, color=P(p, "border-subtle")))
    parent.add(f)


def add_segmented(parent: Node, x: float, y: float, p: dict[str, str],
                  options: list[str], active: str, width: float | None = None) -> float:
    seg_w = 74.0
    total = width or (len(options) * seg_w + 8)
    each = (total - 8) / len(options)
    f = frame("Segmented control", x, y, total, 36, color=P(p, "surface-inset"),
              border=P(p, "border-subtle"), radius=10)
    for i, label in enumerate(options):
        sx = 4 + i * each
        is_active = label == active
        if is_active:
            f.add(rect(f"Selected · {label}", sx, 4, each, 28, color=P(p, "surface-1"),
                       border=P(p, "border-subtle"), radius=7))
        f.add(centered_text(label, sx, 4, each, 28, label, size=12.5,
                            color=P(p, "text-primary") if is_active else P(p, "text-secondary"),
                            weight="500" if is_active else "400"))
    parent.add(f)
    return total


def add_callout_bubble(parent: Node, x: float, y: float, w: float, h: float, p: dict[str, str],
                       *, color: str | None = None, border: str | None = None,
                       radius: float = 14, name: str = "Bubble") -> Node:
    return parent.add(rect(name, x, y, w, h, color=color, border=border, radius=radius))


def add_skeleton(parent: Node, x: float, y: float, w: float, h: float, p: dict[str, str],
                 radius: float = 5) -> None:
    parent.add(rect("Skeleton", x, y, w, h, color=P(p, "surface-2"), radius=radius))


def add_spinner(parent: Node, x: float, y: float, size: float, p: dict[str, str],
                color: str | None = None) -> None:
    parent.add(circle("Spinner track", x, y, size, border=P(p, "border-subtle"), border_w=2))
    c = color or P(p, "accent")
    parent.add(circle("Spinner arc", x, y, size, border=c, border_w=2.2))
    cover = circle("Spinner gap", x, y, size, color=P(p, "surface-0"))
    cover.fills = [fill(P(p, "surface-0"), 0.01)]
    # A small overlay square masks one quadrant of the arc.
    parent.add(rect("Spinner gap", x + size * 0.5, y - 1, size * 0.55, size * 0.5,
                    color=P(p, "surface-0")))


# --------------------------------------------------------------------------
# Page 1 — Foundations
# --------------------------------------------------------------------------

PAGE_BG = "#E8EAED"

CURSOR_SHAPES = [
    ("Folded V", "Fat arrowhead, two folded planes. Default."),
    ("Origami", "Crisp plane, three sharp facets."),
    ("Pebble", "Chunky gloss, soft rounded pointer."),
    ("Crystal", "Cut gem, taut faceted wedge."),
    ("Ink chevron", "Open stroke, quiet and minimal."),
]


def build_foundations(tokens_meta: list[tuple[str, str, str, str, str]]) -> Page:
    dp = PALETTES[("discord", "dark")]
    page = Page("01 · Foundations", PAGE_BG)
    W = 1760
    pad = 56.0

    board = frame("Foundations · Tokens & palettes", 0, 0, W, 2390, color=P(dp, "surface-0"), radius=24)
    page.add(board)

    # Cover ---------------------------------------------------------------
    board.add(text("Eyebrow", pad, 52, 700, 18, "CHAT  ·  DESIGN SYSTEM  ·  PC CLIENT",
                   size=11, color=P(dp, "accent-text"), weight="600", family="Geist Mono", ls=1.4))
    board.add(text("Title", pad - 2, 86, 1110, 54, "Calm surfaces, sharp hierarchy.",
                   size=35, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", lh=1.2, ls=-0.8))
    board.add(text("Subtitle", pad, 158, 760, 52,
                   "Semantic tokens are the only colour source. Four palettes, each with light and dark modes, "
                   "resolve the same component vocabulary — so every screen inherits atmosphere without a hard-coded value.",
                   size=14.5, color=P(dp, "text-secondary"), family="Geist", lh=1.55))
    # Right meta chips
    meta_x = W - pad - 512
    board.add(frame("Meta card", meta_x, 58, 512, 138, color=P(dp, "surface-1"),
                    border=P(dp, "border-subtle"), radius=16))
    board.add(text("Meta label", meta_x + 22, 76, 460, 16, "SOURCE OF TRUTH",
                   size=10, color=P(dp, "accent-text"), weight="600", family="Geist Mono", ls=1.1))
    board.add(text("Meta line 1", meta_x + 22, 100, 470, 22,
                   "Penpot = design spec  ·  Tailwind + semantic CSS vars = production",
                   size=12.5, color=P(dp, "text-secondary"), weight="500"))
    board.add(text("Meta line 2", meta_x + 22, 130, 470, 46,
                   "Tokens mirrored from clients/web/src/styles/palettes.css (DTCG sets: 8 palettes + Geometry). "
                   "Themes: Discord · Slack · Linear · Mono.",
                   size=11.5, color=P(dp, "text-secondary"), lh=1.45))

    board.add(rect("Cover rule", pad, 214, W - pad * 2, 1, color=P(dp, "border-subtle")))

    # Section 1: palettes -------------------------------------------------
    y = 242.0
    board.add(text("Section index", pad, y + 3, 40, 20, "01", size=17, color=P(dp, "accent-text"),
                   family="Geist", italic=True))
    board.add(text("Section title", pad + 38, y - 2, 500, 30, "Palette systems",
                   size=24, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.5))
    board.add(text("Section intro", W - pad - 560, y, 560, 42,
                   "Each theme is a complete semantic mapping — canvas, sheets, ink, accent and status — not a tint on top.",
                   size=13.5, color=P(dp, "text-secondary"), family="Geist", lh=1.45, align="right"))
    y += 52

    card_w, card_h, gap = 396.0, 292.0, 20.0
    for i, (pid, label, mode, blurb, canvas) in enumerate(tokens_meta):
        p = PALETTES[(pid, mode)]
        col, row = i % 4, i // 4
        cx, cy = pad + col * (card_w + gap), y + row * (card_h + gap)
        dark = mode == "dark"
        card = frame(f"Theme · {label} {mode.capitalize()}", cx, cy, card_w, card_h,
                     color=P(dp, "surface-1"), border=P(dp, "border-subtle"), radius=16)
        board.add(card)
        # Swatch band
        band = frame("Swatch band", 12, 12, card_w - 24, 108, color=P(p, "surface-0"),
                     border=P(p, "border-subtle"), radius=10, clip=True)
        card.add(band)
        # mini app preview inside band
        band.add(rect("Rail", 0, 0, 34, 108, color=P(p, "surface-0")))
        band.add(rect("Rail divider", 33, 0, 1, 108, color=P(p, "border-subtle")))
        for k in range(3):
            band.add(circle("WS", 9, 12 + k * 30, 16, color=P(p, "accent") if k == 0 else P(p, "surface-2")))
        band.add(rect("Sidebar", 34, 0, 112, 108, color=P(p, "surface-1")))
        band.add(rect("Sidebar divider", 145, 0, 1, 108, color=P(p, "border-subtle")))
        band.add(rect("Sidebar active", 40, 22, 100, 22, color=P(p, "surface-2"), radius=5))
        band.add(circle("Active accent", 46, 29, 8, color=P(p, "accent")))
        band.add(rect("Sidebar text", 60, 31, 52, 4, color=P(p, "text-secondary"), radius=2))
        band.add(rect("Sidebar text 2", 46, 56, 64, 4, color=P(p, "text-tertiary"), radius=2, color_opacity=0.7))
        band.add(rect("Sidebar text 3", 46, 72, 46, 4, color=P(p, "text-tertiary"), radius=2, color_opacity=0.55))
        band.add(rect("Sidebar text 4", 46, 88, 58, 4, color=P(p, "text-tertiary"), radius=2, color_opacity=0.4))
        # main pane
        band.add(rect("Header", 146, 0, 238, 25, color=P(p, "surface-0")))
        band.add(rect("Header divider", 146, 24, 238, 1, color=P(p, "border-subtle")))
        band.add(rect("Header title", 160, 10, 56, 5, color=P(p, "text-primary"), radius=2))
        band.add(rect("Bubble other", 160, 38, 138, 22, color=P(p, "bubble-other-bg"),
                      border=P(p, "border-subtle"), radius=8))
        band.add(rect("Bubble other line", 170, 47, 86, 4, color=P(p, "text-secondary"), radius=2))
        band.add(rect("Bubble mine", 232, 70, 136, 22, color=P(p, "bubble-mine-bg"), radius=8))
        band.add(rect("Bubble mine line", 244, 79, 84, 4, color=P(p, "bubble-mine-fg"), radius=2, color_opacity=0.85))
        band.add(rect("Composer", 158, 98, 214, 1, color=P(p, "border-subtle")))

        # Name row
        card.add(text("Theme name", 16, 132, 240, 22, label, size=16, color=P(dp, "text-primary"),
                      weight="600", family="Bricolage Grotesque", ls=-0.2))
        tag = "DARK" if dark else "LIGHT"
        tag_bg = p["surface-2"] if dark else p["accent-soft"]
        tag_fg = p["text-secondary"] if dark else p["accent-text"]
        tw = 64
        card.add(frame("Mode tag", card_w - 16 - tw, 133, tw, 20, color=tag_bg, radius=5))
        card.add(centered_text("Mode", card_w - 16 - tw, 133, tw, 20, tag, size=9.5,
                               color=tag_fg, weight="600", family="Geist Mono", ls=0.6))
        card.add(text("Blurb", 16, 155, card_w - 32, 18, blurb, size=11.5, color=P(dp, "text-secondary"), lh=1.35))

        # swatch rows: core eleven tokens, no tiny hex captions
        swatches = [
            ("0", p["surface-0"]), ("1", p["surface-1"]), ("2", p["surface-2"]),
            ("3", p["surface-3"]), ("inset", p["surface-inset"]), ("accent", p["accent"]),
            ("accent-2", p["accent-2"]), ("accent-text", p["accent-text"]),
            ("text", p["text-primary"]), ("muted", p["text-secondary"]),
            ("border", p["border-strong"]),
        ]
        sw = (card_w - 32 - 10 * 5) / 11
        for k, (lbl, val) in enumerate(swatches):
            sx = 16 + k * (sw + 5)
            card.add(rect(f"Swatch · {lbl}", sx, 184, sw, 26, color=val,
                          border=P(p, "border-subtle") if hex_color(val) else None, radius=5))
        card.add(text("Swatch tokens", 16, 216, card_w - 32, 14,
                      "surface-0…3 · inset · accent · accent-2 · accent-text · text · border",
                      size=9, color=P(dp, "text-tertiary"), family="Geist Mono"))
        # token names row
        card.add(rect("Card rule", 16, 236, card_w - 32, 1, color=P(dp, "border-subtle")))
        accent_row = [
            ("Primary button", P(p, "accent"), P(p, "text-on-accent")),
            ("Selected chip", P(p, "accent-soft"), P(p, "accent-text")),
            ("Own bubble", P(p, "bubble-mine-bg"), P(p, "bubble-mine-fg")),
            ("Text", P(p, "surface-0"), P(p, "text-primary")),
        ]
        for k, (lbl, bg, fg) in enumerate(accent_row):
            bx = 16 + k * ((card_w - 32 - 3 * 8) / 4)
            bw = (card_w - 32 - 3 * 8) / 4
            card.add(frame(f"Sample · {lbl}", bx, 248, bw, 28, color=bg,
                           border=P(p, "border-subtle") if k == 3 else None, radius=7))
            card.add(centered_text("Sample", bx, 248, bw, 28, lbl, size=9.5, color=fg, weight="500"))
        y = y  # noop

    # Geometry row -------------------------------------------------------
    y += 2 * card_h + gap
    board.add(rect("Palette rule", pad, y + 20, W - pad * 2, 1, color=P(dp, "border-subtle")))
    y += 52
    board.add(text("Section index", pad, y + 3, 40, 20, "02", size=17, color=P(dp, "accent-text"),
                   family="Geist", italic=True))
    board.add(text("Section title", pad + 38, y - 2, 500, 30, "Scale, corner, depth",
                   size=24, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.5))
    board.add(text("Section intro", W - pad - 560, y, 560, 42,
                   "Geometry presets and elevation are tokenised too, so density and corner character travel with the theme.",
                   size=13.5, color=P(dp, "text-secondary"), family="Geist", lh=1.45, align="right"))
    y += 52

    geo_w = (W - pad * 2 - 2 * 20) / 3
    # Card 1: radius presets
    c1 = frame("Card · Radius presets", pad, y, geo_w, 258, color=P(dp, "surface-1"), border=P(dp, "border-subtle"), radius=16)
    board.add(c1)
    c1.add(text("Card title", 20, 18, geo_w - 40, 20, "Corner radius", size=14,
                color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque"))
    c1.add(text("Card sub", 20, 40, geo_w - 40, 18,
                "Sharp · Soft (default) · Round, applied across four radius steps",
                size=11.5, color=P(dp, "text-secondary")))
    # 3 columns presets, tiles
    presets = [("Sharp", [2, 5, 8, 12]), ("Soft", [6, 10, 14, 20]), ("Round", [10, 16, 22, 30])]
    colw = (geo_w - 40 - 24) / 3
    for ci, (pname, vals) in enumerate(presets):
        px = 20 + ci * (colw + 12)
        c1.add(text(pname, px, 72, colw, 16, pname, size=11.5, color=P(dp, "text-secondary"), weight="500"))
        for ri, r in enumerate(vals):
            ty = 96 + ri * 38
            tw = 52
            c1.add(rect(f"Radius {pname} {r}", px, ty, tw, 28, color=P(dp, "surface-2"),
                        border=P(dp, "border-strong"), radius=r, border_w=1))
            c1.add(text("Token", px + tw + 8, ty + 7, colw - tw - 8, 14,
                        f"sm {r}px" if ri == 0 else f"{['', 'md', 'lg', 'xl'][ri]} {r}px",
                        size=10, color=P(dp, "text-tertiary"), family="Geist Mono"))
    # Card 2: density
    c2 = frame("Card · Density", pad + geo_w + 20, y, geo_w, 258, color=P(dp, "surface-1"),
               border=P(dp, "border-subtle"), radius=16)
    board.add(c2)
    c2.add(text("Card title", 20, 18, geo_w - 40, 20, "Density", size=14,
                color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque"))
    c2.add(text("Card sub", 20, 40, geo_w - 40, 18,
                "Compact · Comfortable (default) · Roomy — rail, sidebar, header, panel, row",
                size=11.5, color=P(dp, "text-secondary")))
    rows = [("Compact", "52", "236", "60", "328", "27"),
            ("Comfortable", "60", "268", "68", "364", "30"),
            ("Roomy", "68", "304", "76", "404", "34")]
    cols = ["Rail", "Side", "Head", "Panel", "Row"]
    # Name column sits at x=20..126; numeric columns share the remaining width.
    value_x0 = 136.0
    col_w = (geo_w - 20 - value_x0) / len(cols)
    for ci, cname in enumerate(cols):
        c2.add(text(cname, value_x0 + ci * col_w, 80, col_w - 4, 14, cname, size=10,
                    color=P(dp, "text-tertiary"), family="Geist Mono"))
    for ri, row in enumerate(rows):
        ry = 106 + ri * 38
        active = row[0] == "Comfortable"
        if active:
            c2.add(rect("Active density", 12, ry - 6, geo_w - 24, 32, color=P(dp, "accent-soft"),
                        border=P(dp, "accent-border"), radius=8))
        c2.add(text("Name", 20, ry + 2, 104, 16, row[0], size=12,
                    color=P(dp, "text-primary") if active else P(dp, "text-secondary"), weight="500" if active else "400"))
        for ci in range(len(cols)):
            c2.add(text("Value", value_x0 + ci * col_w, ry + 2, col_w - 4, 16,
                        row[ci + 1] + "px", size=11,
                        color=P(dp, "accent-text") if active else P(dp, "text-secondary"), family="Geist Mono"))
    c2.add(text("Note", 20, 224, geo_w - 40, 16,
                "Presets map to --radius-*, --rail-w, --sidebar-w, --header-h, --panel-w, --row-h.",
                size=10.5, color=P(dp, "text-tertiary"), family="Geist Mono"))

    # Card 3: elevation + typography summary
    c3 = frame("Card · Typography", pad + (geo_w + 20) * 2, y, geo_w, 258, color=P(dp, "surface-1"),
               border=P(dp, "border-subtle"), radius=16)
    board.add(c3)
    c3.add(text("Card title", 20, 18, geo_w - 40, 20, "Four voices", size=14,
                color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque"))
    voices = [
        ("Bricolage Grotesque · Display", "Structure & titles", 15, "Bricolage Grotesque", "600", False, 1.2),
        ("Geist · Editorial", "Italic captions with warmth", 15, "Geist", "400", True, 1.25),
        ("Geist · Interface", "Body copy and controls", 15, "Geist", "400", False, 1.25),
        ("Geist Mono · Data", "Tokens, counts, keys", 13.5, "Geist Mono", "500", False, 1.3),
    ]
    for ri, (sample, role, fs, fam, wt, it, lh) in enumerate(voices):
        ry = 56 + ri * 47
        c3.add(text("Sample", 20, ry, geo_w - 40, 22, sample, size=fs, color=P(dp, "text-primary"),
                    weight=wt, family=fam, italic=it, lh=lh))
        c3.add(text("Role", 20, ry + 22, geo_w - 40, 14, role, size=10.5, color=P(dp, "text-tertiary")))
    y += 258 + 44

    # Section 3: typography specimen board --------------------------------
    board.add(text("Section index", pad, y + 3, 40, 20, "03", size=17, color=P(dp, "accent-text"),
                   family="Geist", italic=True))
    board.add(text("Section title", pad + 38, y - 2, 600, 30, "Typography in use",
                   size=24, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.5))
    board.add(text("Section intro", W - pad - 560, y, 560, 42,
                   "Bricolage Grotesque gives structure, Geist carries the interface and editorial line, "
                   "Geist Mono marks the data.", size=13.5, color=P(dp, "text-secondary"),
                   family="Geist", lh=1.45, align="right"))
    y += 52
    typecard = frame("Typography specimen", pad, y, W - pad * 2, 512, color=P(dp, "surface-1"),
                     border=P(dp, "border-subtle"), radius=16)
    board.add(typecard)
    # left big display
    typecard.add(text("Big display", 32, 30, 900, 64, "Make room for the conversation.",
                      size=42, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", lh=1.12, ls=-1.0))
    typecard.add(text("Editorial deck", 32, 102, 860, 56,
                      "A calm, legible surface for long sessions — hierarchy carried by weight and rhythm, not noise.",
                      size=19, color=P(dp, "text-secondary"), family="Geist", italic=True, lh=1.5))
    typecard.add(rect("Rule", 32, 172, W - pad * 2 - 64, 1, color=P(dp, "border-subtle")))
    scale = [
        ("Display", "42 / 1.12 · Bricolage Grotesque 600", "Calm surfaces, sharp hierarchy", 30, "Bricolage Grotesque", "600", False, -0.6),
        ("Title", "24 / 1.2 · Bricolage Grotesque 600", "Palette systems", 24, "Bricolage Grotesque", "600", False, -0.4),
        ("Editorial", "19 / 1.5 · Geist italic", "A calm, legible surface for long sessions.", 19, "Geist", "400", True, 0),
        ("Lead", "14.5 / 1.55 · Geist", "Semantic tokens resolve every component without hard-coded values.", 14.5, "Geist", "400", False, 0),
        ("Body", "13.5 / 1.4 · Geist 400", "Maya pushed the new surface scale to the preview branch.", 13.5, "Geist", "400", False, 0),
        ("Label", "12.5 / 1.2 · Geist 500", "Display name", 12.5, "Geist", "500", False, 0),
        ("Caption", "11.5 / 1.45 · Geist 400", "Shown to members of your workspace.", 11.5, "Geist", "400", False, 0),
        ("Mono", "11 / 1.5 · Geist Mono 500", "--surface-1 / --accent-text / 09:23", 11, "Geist Mono", "500", False, 0),
    ]
    for i, (label, spec, sample, fs, fam, wt, it, ls) in enumerate(scale):
        sy = 192 + i * 38
        typecard.add(text("Scale name", 32, sy + 2, 110, 16, label, size=11.5,
                          color=P(dp, "text-primary"), weight="500"))
        typecard.add(text("Scale spec", 32, sy + 17, 240, 14, spec, size=9.5,
                          color=P(dp, "text-tertiary"), family="Geist Mono"))
        typecard.add(text("Sample", 300, sy, W - pad * 2 - 332, 34, sample, size=fs,
                          color=P(dp, "text-primary"), weight=wt, family=fam, italic=it, lh=1.35, ls=ls))
    y += 512 + 44

    # Section 4: Icon set + cursor system --------------------------------
    board.add(text("Section index", pad, y + 3, 40, 20, "04", size=17, color=P(dp, "accent-text"),
                   family="Geist", italic=True))
    board.add(text("Section title", pad + 38, y - 2, 600, 30, "Iconography & cursors",
                   size=24, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.5))
    board.add(text("Section intro", W - pad - 560, y, 560, 42,
                   "One inline SVG set on a 24px grid, plus the leaf-shaped cursor family: five shapes, "
                   "four states, three sizes, animated only on a genuine flick.",
                   size=13.5, color=P(dp, "text-secondary"), family="Geist", lh=1.45, align="right"))
    y += 52
    half = (W - pad * 2 - 20) / 2
    icons_card = frame("Card · Icon set", pad, y, half, 286, color=P(dp, "surface-1"), border=P(dp, "border-subtle"), radius=16)
    board.add(icons_card)
    icons_card.add(text("Card title", 20, 18, 300, 20, "45 glyphs · 24px grid", size=14,
                        color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque"))
    icons_card.add(text("Card sub", 20, 40, half - 40, 18,
                        "Lucide-style outline icons, 2px stroke, round joins; inherit currentColor at 14–18px.",
                        size=11.5, color=P(dp, "text-secondary")))
    glyphs = ["#", "≋", "♪", "✕", "◉", "⚙", "⌕", "+", "➤", "📎", "☺", "▤", "🔔", "📌", "♟", "⌄", "›", "⋯", "✕", "✓",
              "✓✓", "✎", "🗑", "↩", "▦", "▣", "⤓", "▶", "❚❚", "☎", "▹", "▢", "🔒", "◎", "@", "✦", "◫", "≡", "⌘", "⇥",
              "⧉", "!", "↓", "☰", "⚌"]
    for i, g in enumerate(glyphs):
        gx = 20 + (i % 15) * 42
        gy = 76 + (i // 15) * 46
        tile = frame(f"Icon · {g}", gx, gy, 34, 34, color=P(dp, "surface-0"), border=P(dp, "border-subtle"), radius=7)
        tile.add(centered_text("Glyph", 0, 0, 34, 34, g, size=14, color=P(dp, "text-secondary")))
        icons_card.add(tile)
    icons_card.add(text("Footnote", 20, 236, half - 40, 30,
                        "Glyph names match Icon.tsx: hash, volume-2, mic, headphones, settings, search, plus, send, "
                        "paperclip, smile, message-square, bell, pin, users, …",
                        size=10.5, color=P(dp, "text-tertiary"), family="Geist Mono", lh=1.45))

    cur_card = frame("Card · Cursor system", pad + half + 20, y, half, 286, color=P(dp, "surface-1"),
                     border=P(dp, "border-subtle"), radius=16)
    board.add(cur_card)
    cur_card.add(text("Card title", 20, 18, 400, 20, "Leaf cursors · 5 shapes × 4 states × 3 sizes",
                      size=14, color=P(dp, "text-primary"), weight="600", family="Bricolage Grotesque"))
    cur_card.add(text("Card sub", 20, 40, half - 40, 18,
                      "Upright fat folded-V arrowhead, no tail. Tip (3,3) at 32px canvas; palette-aware or custom body/accent.",
                      size=11.5, color=P(dp, "text-secondary")))
    states = [("Arrow", "rest"), ("Hover", "interactive"), ("Pressed", ":active"), ("Text", "I-beam"), ("Disabled", "not-allowed")]
    for i, (nm, role) in enumerate(states):
        sx = 20 + i * ((half - 40) / 5)
        sw = (half - 40) / 5 - 10
        cur_card.add(frame(f"Cursor state · {nm}", sx, 76, sw, 78, color=P(dp, "surface-0"),
                           border=P(dp, "border-subtle"), radius=10))
        # Tiny folded-V arrow approximation
        cur_card.add(centered_text("Arrow glyph", sx, 86, sw, 36, "➤" if nm != "Text" else "I", size=24,
                                   color=P(dp, "accent-text") if nm in ("Arrow", "Hover") else (P(dp, "text-primary") if nm != "Disabled" else P(dp, "text-tertiary")),
                                   weight="500"))
        cur_card.add(centered_text("State name", sx, 120, sw, 14, nm, size=10.5, color=P(dp, "text-secondary"), weight="500"))
        cur_card.add(centered_text("State role", sx, 134, sw, 12, role, size=9.5, color=P(dp, "text-tertiary"),
                                   family="Geist Mono"))
    # Sizes and motion line
    cur_card.add(rect("Rule", 20, 170, half - 40, 1, color=P(dp, "border-subtle")))
    specs = [("Sizes", "Fine 18 · Standard 20 · Bold 24 px rest"), ("Growth", "mid 26 → large 32/34 px"),
             ("Speed", "≥ 2400 px/s → medium · ≥ 4200 px/s → large"), ("Settle", "180 ms after last move · up 24 ms / down 34 ms")]
    for i, (k, v) in enumerate(specs):
        col = i % 2
        row = i // 2
        sx = 20 + col * ((half - 40) / 2 + 4)
        sy = 184 + row * 24
        cur_card.add(text("Key", sx, sy, 54, 14, k, size=10, color=P(dp, "accent-text"), weight="600",
                          family="Geist Mono"))
        cur_card.add(text("Value", sx + 54, sy, (half - 40) / 2 - 58, 14, v, size=10,
                          color=P(dp, "text-secondary"), family="Geist Mono"))
    cur_card.add(text("Shapes", 20, 238, half - 40, 34,
                      "Shapes: Folded V (default) · Origami · Pebble · Crystal · Ink chevron. 96 static PNG fallbacks "
                      "for 4 themes × 2 modes × 4 states × 3 sizes.", size=10.5, color=P(dp, "text-tertiary"),
                      family="Geist Mono", lh=1.45))
    y += 286 + 48

    # footer
    board.add(rect("Footer rule", pad, y, W - pad * 2, 1, color=P(dp, "border-subtle")))
    board.add(text("Footer left", pad, y + 18, 700, 20,
                   "Chat PC client · design lab → tokens → components → screens",
                   size=12.5, color=P(dp, "text-tertiary"), family="Geist", italic=True))
    board.add(text("Footer right", W - pad - 400, y + 18, 400, 20,
                   "Discord  ·  Slack  ·  Linear  ·  Mono", size=10.5, color=P(dp, "text-tertiary"),
                   family="Geist Mono", align="right"))
    board.height = n(y + 64)
    return page


# --------------------------------------------------------------------------
# Specimen sheet helpers
# --------------------------------------------------------------------------

LAB_W = 1760.0
LAB_PAD = 56.0
LAB_LABEL_W = 240.0
LAB_DEMO_X = LAB_PAD + LAB_LABEL_W + 24.0
LAB_DEMO_W = LAB_W - LAB_DEMO_X - LAB_PAD


def add_specimen(board: Node, y: float, label: str, caption: str, p: dict[str, str],
                 height: float) -> tuple[Node, float]:
    """Adds label/caption + empty demo frame; returns (demo_frame, rule_y)."""
    board.add(text(f"Specimen · {label}", LAB_PAD, y + 26, LAB_LABEL_W, 18, label,
                   size=11.5, color=P(p, "text-secondary"), family="Geist Mono", lh=1.6))
    board.add(text("Caption", LAB_PAD, y + 46, LAB_LABEL_W - 18, height - 40, caption,
                   size=11.5, color=P(p, "text-tertiary"), lh=1.55))
    demo = frame(f"Demo · {label}", LAB_DEMO_X, y + 24, LAB_DEMO_W, height - 40)
    board.add(demo)
    rule_y = y + height
    board.add(rect("Specimen rule", LAB_PAD, rule_y, LAB_W - LAB_PAD * 2, 1,
                   color=P(p, "border-subtle")))
    return demo, rule_y


def lab_section_header(board: Node, y: float, index: str, title: str, intro: str,
                       p: dict[str, str]) -> float:
    board.add(text("Section index", LAB_PAD, y + 4, 60, 24, index, size=17,
                   color=P(p, "accent-text"), family="Geist", italic=True))
    board.add(text("Section title", LAB_PAD + 40, y, 640, 34, title, size=25,
                   color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.5))
    board.add(text("Section intro", LAB_W - LAB_PAD - 520, y - 2, 520, 52, intro,
                   size=13.5, color=P(p, "text-secondary"), family="Geist", lh=1.5,
                   align="right"))
    board.add(rect("Section rule", LAB_PAD, y + 58, LAB_W - LAB_PAD * 2, 1,
                   color=P(p, "border-strong")))
    return y + 58


def swatch_tile(parent: Node, x: float, y: float, w: float, h: float, p: dict[str, str],
                token: str, role: str, bg: str | None = None, fg: str | None = None,
                border: str | None = None, border_w: float = 1.0, sample: str | None = None,
                radius: float = 10, inside_role: bool = False) -> None:
    parent.add(rect(f"Swatch · {token}", x, y, w, h, color=bg or P(p, "surface-0"),
                    border=border or P(p, "border-subtle"), border_w=border_w, radius=radius))
    if sample == "Aa":
        parent.add(centered_text("Aa", x, y, w, h, "Aa", size=20, color=fg or P(p, "text-primary"),
                                 weight="600", family="Bricolage Grotesque"))
    elif sample == "chip":
        cw = 66
        parent.add(frame("Selected chip", x + (w - cw) / 2, y + h / 2 - 11, cw, 22,
                         color=P(p, "accent-soft"), radius=11))
        parent.add(centered_text("Selected chip label", x + (w - cw) / 2, y + h / 2 - 11, cw, 22,
                                 "Selected", size=11, color=P(p, "accent-text"), weight="500"))
    elif inside_role and role:
        parent.add(text("Role", x + 10, y + h - 18, w - 20, 14, role, size=10.5,
                        color=fg or P(p, "text-tertiary")))
    parent.add(text("Token", x, y + h + 7, w, 16, token, size=11,
                    color=P(p, "text-secondary"), family="Geist Mono"))
    if not inside_role:
        parent.add(text("Role", x, y + h + 23, w, 16, role, size=11,
                        color=P(p, "text-tertiary")))


def add_toast(parent: Node, x: float, y: float, w: float, p: dict[str, str], *,
              title: str, detail: str, tone: str = "neutral", glyph: str = "●",
              height: float = 58) -> Node:
    bg, fg, border = tone_colors(p, tone)
    toast = frame(f"Toast · {title}", x, y, w, height, color=P(p, "surface-1"),
                  border=P(p, "border-subtle"), radius=14)
    toast.add(rect("Tone edge", 0, 10, 3, height - 20, color=fg, radius=2))
    toast.add(frame("Icon chip", 14, (height - 32) / 2, 32, 32, color=bg, radius=9))
    toast.add(centered_text("Glyph", 14, (height - 32) / 2, 32, 32, glyph, size=14, color=fg))
    toast.add(text("Title", 56, 10 if detail else height / 2 - 9, w - 70, 18, title,
                   size=12.5, color=P(p, "text-primary"), weight="500"))
    if detail:
        toast.add(text("Detail", 56, 29, w - 70, 16, detail, size=11.5,
                       color=P(p, "text-tertiary")))
    toast.add(text("Dismiss", w - 26, height / 2 - 10, 16, 18, "✕", size=11,
                   color=P(p, "text-tertiary"), align="center"))
    parent.add(toast)
    return toast


def message_block(parent: Node, x: float, y: float, w: float, p: dict[str, str], *,
                  name: str, initials: str, color: str, time: str, text_value: str,
                  own: bool = False, grouped: bool = False, presence: str | None = None,
                  edited: bool = False, reply_to: tuple[str, str] | None = None,
                  reactions: list[tuple[str, str, bool]] | None = None,
                  thread: tuple[str, str, bool] | None = None,
                  attachment: str | None = None, deleted: bool = False,
                  failed: bool = False, pending: bool = False) -> float:
    """Draws one message list row; returns consumed height."""
    cur = y
    if own:
        if not grouped:
            parent.add(text("Time", x + w - 250, cur, 40, 14, time, size=9.5,
                            color=P(p, "text-tertiary"), family="Geist Mono", align="right"))
            parent.add(text("Author", x + w - 206, cur - 1, 120, 16, name, size=12.5,
                            color=P(p, "text-secondary"), weight="500"))
            parent.add(text("Edited", x + w - 84, cur, 52, 14, "EDITED" if edited else "",
                            size=9, color=P(p, "text-tertiary"), family="Geist Mono"))
            cur += 20
        bubble_w = min(520.0, max(170.0, 26 + len(text_value) * 6.55))
        bh = 40 if len(text_value) < 70 else 58
        bx = x + w - bubble_w
        parent.add(rect("Own bubble", bx, cur, bubble_w, bh, color=P(p, "bubble-mine-bg"),
                        border=P(p, "accent-border"), radius=16))
        # squared bottom-right corner overlay
        parent.add(rect("Bubble corner", bx + bubble_w - 10, cur + bh - 10, 10, 10,
                        color=P(p, "bubble-mine-bg")))
        parent.add(text("Message", bx + 16, cur + 10, bubble_w - 32, bh - 14, text_value,
                        size=13.5, color=P(p, "bubble-mine-fg"), lh=1.5))
        cur += bh
        if pending:
            cur += 6
            parent.add(text("Sending status", x + w - 110, cur, 110, 14, "◦  Sending",
                            size=9.5, color=P(p, "text-tertiary"), family="Geist Mono",
                            align="right"))
            cur += 16
        if failed:
            cur += 4
            parent.add(text("Failed status", x + w - 170, cur, 170, 16, "!  Not delivered · Retry",
                            size=11, color=P(p, "danger"), weight="500", align="right"))
            cur += 18
        return cur - y

    # other: avatar + name + text
    if grouped:
        parent.add(text("Hover time", x, cur + 4, 32, 14, time, size=9,
                        color=P(p, "text-tertiary"), family="Geist Mono", align="right"))
        tx = x + 44
    else:
        add_avatar(parent, x, cur + 1, 32, initials, color, p, presence=presence,
                   ring=P(p, "surface-0"))
        tx = x + 44
        parent.add(text("Author", tx, cur, 180, 18, name, size=13,
                        color=P(p, "text-primary"), weight="500", lh=1.5))
        parent.add(text("Time", tx + len(name) * 7.4 + 8, cur + 1, 50, 14, time, size=9.5,
                        color=P(p, "text-tertiary"), family="Geist Mono"))
        cur += 21
    if reply_to:
        parent.add(text("Reply glyph", tx, cur, 14, 16, "↩", size=11,
                        color=P(p, "text-tertiary")))
        parent.add(text("Reply author", tx + 16, cur, 90, 16, reply_to[0], size=11.5,
                        color=P(p, "text-secondary"), weight="500"))
        parent.add(text("Reply text", tx + 16 + len(reply_to[0]) * 6.4 + 6, cur, 380, 16,
                        reply_to[1], size=11.5, color=P(p, "text-tertiary")))
        cur += 19
    if deleted:
        parent.add(text("Tombstone", tx, cur, 14, 16, "!", size=11.5, color=P(p, "text-tertiary"),
                        italic=True))
        parent.add(text("Deleted", tx + 16, cur, 260, 18, "This message was deleted",
                        size=12.5, color=P(p, "text-tertiary"), italic=True))
        return cur + 24 - y
    text_w = w - 44
    lines = max(1, int(len(text_value) / max(30, text_w / 6.8)) + 1)
    th = lines * 22.2
    parent.add(text("Message", tx, cur + 2, text_w, th + 6, text_value, size=13.5,
                    color=P(p, "text-primary"), lh=1.66))
    cur += th + 4
    if attachment:
        parent.add(rect("Attachment placeholder", tx, cur + 4, 290, 76, color=P(p, "accent-soft"),
                        radius=12))
        parent.add(text("Attachment name", tx + 14, cur + 58, 220, 16, attachment, size=10.5,
                        color=P(p, "accent-text"), family="Geist Mono"))
        cur += 86
    if reactions:
        cur += 4
        rx = tx
        for emoji, count, mine in reactions:
            rw = 48
            parent.add(rect("Reaction", rx, cur, rw, 24,
                            color=P(p, "accent-soft") if mine else P(p, "surface-1"),
                            border=P(p, "accent-border") if mine else P(p, "border-subtle"),
                            radius=12))
            parent.add(centered_text("Emoji", rx + 6, cur, 18, 24, emoji, size=11.5,
                                     color=P(p, "text-primary")))
            parent.add(centered_text("Count", rx + 24, cur, 20, 24, count, size=10,
                                     color=P(p, "accent-text") if mine else P(p, "text-secondary"),
                                     family="Geist Mono"))
            rx += rw + 6
        cur += 28
    if thread:
        count, last_at, unread = thread
        parent.add(text("Thread link", tx, cur + 2, 240, 18,
                        f"▢  {count} replies  ·  {last_at}" + ("  ●" if unread else ""),
                        size=11.5, color=P(p, "accent-text") if unread else P(p, "text-secondary"),
                        weight="500"))
        cur += 24
    if failed:
        parent.add(text("Failed status", tx, cur + 2, 220, 16, "!  Not delivered · Retry",
                        size=11, color=P(p, "danger"), weight="500"))
        cur += 20
    if pending:
        parent.add(text("Sending status", tx, cur + 2, 160, 16, "◦  Sending",
                        size=9.5, color=P(p, "text-tertiary"), family="Geist Mono"))
        cur += 18
    return cur - y


# --------------------------------------------------------------------------
# Page 2 — Design Lab specimen sheet
# --------------------------------------------------------------------------

def build_design_lab() -> Page:
    p = PALETTES[("discord", "dark")]
    page = Page("02 · Design Lab", PAGE_BG)
    board = frame("Design Lab · Discord Dark · Component specimen sheet", 0, 0, LAB_W, 6500,
                  color=P(p, "surface-1"), radius=24)
    page.add(board)
    y = 50.0
    section_starts: list[float] = []

    board.add(text("Eyebrow", LAB_PAD, y, 800, 18, "02  ·  DESIGN LAB  ·  DISCORD DARK  ·  COMPONENT SPECIMENS",
                   size=11, color=P(p, "accent-text"), weight="600", family="Geist Mono", ls=1.2))
    y += 30
    board.add(text("Title", LAB_PAD - 2, y, 980, 52, "Component specimen sheet",
                   size=38, color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque", lh=1.15, ls=-1.0))
    y += 54
    board.add(text("Intro", LAB_PAD, y, 760, 50,
                   "Every primitive from the live design lab rendered with the Discord dark palette. "
                   "Labels match specimen names in components/ui/Lab*.tsx, so a change here maps one-to-one to code.",
                   size=14.0, color=P(p, "text-secondary"), family="Geist", lh=1.5))
    # right legend
    legend_x = LAB_W - LAB_PAD - 430
    board.add(frame("Legend", legend_x, 48, 430, 74, color=P(p, "surface-0"),
                    border=P(p, "border-subtle"), radius=12))
    board.add(text("Legend line 1", legend_x + 18, 60, 394, 18, "8 palette sets  ·  150+ tokens  ·  Geometry set",
                   size=11, color=P(p, "text-secondary"), family="Geist Mono"))
    board.add(text("Legend line 2", legend_x + 18, 82, 394, 24, "Discord / Slack / Linear / Mono — switch token themes in Penpot to preview.",
                   size=11.5, color=P(p, "text-tertiary"), family="Geist", lh=1.4))
    y += 80

    # ---- 01 Foundations -------------------------------------------------
    section_starts.append(y)
    y = lab_section_header(board, y, "01", "Foundations",
                           "Semantic variables are the only colour source. They resolve per palette and flip with dark mode, "
                           "so every component below inherits the theme without a single hard-coded value.", p)
    y += 20

    # surface.*
    demo, y = add_specimen(board, y, "surface.*",
                           "Five steps from canvas to hover. Sheets sit on surface-0; recessed wells use the inset tone.", p, 156)
    surfaces = [("surface-0", "Canvas", p["surface-0"]), ("surface-1", "Sheet", p["surface-1"]),
                ("surface-2", "Raised", p["surface-2"]), ("surface-3", "Hover", p["surface-3"]),
                ("surface-inset", "Well", p["surface-inset"])]
    tw = (LAB_DEMO_W - 4 * 16) / 5
    for i, (tok, role, bg) in enumerate(surfaces):
        swatch_tile(demo, i * (tw + 16), 0, tw, 74, p, tok, role, bg=bg, radius=10, inside_role=True)

    # accent & status
    demo, y = add_specimen(board, y, "accent & status",
                           "One hue carries selection, focus and own messages. Status colours stay paired with a soft fill.", p, 224)
    acc = [("accent", "Fill", p["accent"], p["text-on-accent"], p["accent"], "Aa"),
           ("accent-hover", "Hover", p["accent-hover"], p["text-on-accent"], p["accent-hover"], "Aa"),
           ("accent-soft", "Soft fill", p["accent-soft"], p["accent-text"], p["accent-soft"], "Aa"),
           ("accent-border", "Outline", p["surface-1"], p["text-primary"], p["accent-border"], None)]
    tw = (LAB_DEMO_W - 3 * 16) / 4
    for i, (tok, role, bg, fg, border, sample) in enumerate(acc):
        swatch_tile(demo, i * (tw + 16), 0, tw, 68, p, tok, role, bg=bg, fg=fg, border=border,
                    border_w=2.0 if tok == "accent-border" else 1.0, sample=sample)
    stat = [("Success", "success · success-soft", p["success"], p["success-soft"]),
            ("Warning", "warning · warning-soft", p["warning"], p["warning-soft"]),
            ("Danger", "danger · danger-soft", p["danger"], p["danger-soft"]),
            ("Neutral", "text-secondary · surface-2", p["text-secondary"], p["surface-2"])]
    for i, (label, tok, fg, bg) in enumerate(stat):
        x = i * (tw + 16)
        sy = 122.0
        demo.add(frame(f"Status chip · {label}", x, sy, tw, 30, color=bg, radius=15))
        demo.add(circle("Status dot", x + 12, sy + 11, 8, color=fg))
        demo.add(text("Status label", x + 28, sy + 7, tw - 40, 16, label, size=12, color=fg, weight="500"))
        demo.add(text("Status token", x, sy + 36, tw, 14, tok, size=10.5, color=P(p, "text-tertiary"),
                      family="Geist Mono"))

    # type
    demo, y = add_specimen(board, y, "type",
                           "Four voices on one scale: Bricolage Grotesque gives structure, Geist carries the interface and editorial line, "
                           "Geist Mono marks the data.", p, 252)
    rows = [("Display", "Bricolage Grotesque 600 · 42/1.12", "Make room for the conversation.", 34, "Bricolage Grotesque", "600", False, -0.8),
            ("Heading", "Bricolage Grotesque 600 · 24/1.2", "Palette is atmosphere, not decoration.", 24, "Bricolage Grotesque", "600", False, -0.4),
            ("Editorial", "Geist italic 19/1.5", "A calm, legible surface for long sessions.", 19, "Geist", "400", True, 0),
            ("Body", "Geist 400 · 13.5/1.66", "Maya pushed the new surface scale to the preview branch — the rail is one step deeper now.", 13.5, "Geist", "400", False, 0),
            ("Caption", "Geist 400 · 11.5/1.5", "Shown to members of your workspace.", 11.5, "Geist", "400", False, 0),
            ("Mono", "Geist Mono 500 · 11", "--surface-1 / --accent-text / 09:23 / #5865F2", 11, "Geist Mono", "500", False, 0)]
    cur = 0.0
    for name, spec, sample, fs, fam, wt, it, ls in rows:
        demo.add(text("Type names", 0, cur + 2, 150, 16, name, size=11.5,
                      color=P(p, "text-secondary"), weight="500"))
        demo.add(text("Type spec", 0, cur + 19, 190, 14, spec, size=9.5,
                      color=P(p, "text-tertiary"), family="Geist Mono"))
        demo.add(text("Type sample", 230, cur, LAB_DEMO_W - 230, fs * 1.7 + 4, sample, size=fs,
                      color=P(p, "text-primary"), weight=wt, family=fam, italic=it, lh=1.4, ls=ls))
        cur += 39

    # radius & elevation
    demo, y = add_specimen(board, y, "radius & elevation",
                           "Small radii for chips and keys, medium for controls, large for sheets and dialogs. Two shadows: resting and overlay.", p, 160)
    shapes = [("radius-sm", "6px · chips, keys", 6, 0), ("radius-md", "10px · controls", 10, 0),
              ("radius-lg", "14px · cards", 14, 0), ("radius-xl", "20px · sheets", 20, 0),
              ("shadow-1", "Resting", 10, 1), ("shadow-2", "Overlays", 10, 2)]
    tw = (LAB_DEMO_W - 5 * 14) / 6
    for i, (tok, role, rad, elev) in enumerate(shapes):
        x = i * (tw + 14)
        if elev:
            demo.add(rect("Shadow", x + 3, 9, tw - 6, 58, color="#000000", color_opacity=0.32 if elev == 1 else 0.5,
                          radius=rad))
            if elev == 2:
                demo.add(rect("Shadow 2", x + 1, 5, tw - 2, 62, color="#000000", color_opacity=0.28, radius=rad))
        demo.add(rect(f"Shape · {tok}", x, 0, tw, 64, color=P(p, "surface-2"),
                      border=P(p, "border-subtle"), radius=rad))
        demo.add(text("Token", x, 80, tw, 14, tok, size=11, color=P(p, "text-secondary"),
                      family="Geist Mono"))
        demo.add(text("Role", x, 96, tw + 20, 14, role, size=10.5, color=P(p, "text-tertiary")))

    # icon.set
    demo, y = add_specimen(board, y, "icon.set",
                           "One inline SVG set on a 24px grid. Glyphs read at 14–18px and inherit currentColor.", p, 172)
    glyphs = ["#", "≋", "♪", "✕", "◉", "⚙", "⌕", "+", "➤", "📎", "☺", "▤", "🔔", "📌", "♟", "⌄", "›", "⋯", "✕", "✓",
              "✓✓", "✎", "🗑", "↩", "▦", "▣", "⤓", "▶", "❚❚", "☎"]
    cols = 15
    for i, g in enumerate(glyphs):
        gx = (i % cols) * 42
        gy = (i // cols) * 42
        tile = frame(f"Icon · {g}", gx, gy, 34, 34, color=P(p, "surface-inset"),
                     border=P(p, "border-subtle"), radius=6)
        tile.add(centered_text("Glyph", 0, 0, 34, 34, g, size=14, color=P(p, "text-secondary")))
        demo.add(tile)
    demo.add(text("Count", 0, 92, 500, 16, "45 glyphs · names match the Icon component (hash, volume-2, mic, send, …)",
                  size=11, color=P(p, "text-tertiary"), family="Geist Mono"))

    # ---- 02 Controls ----------------------------------------------------
    y += 16
    section_starts.append(y)
    y = lab_section_header(board, y, "02", "Controls",
                           "Buttons, toggles and navigation share one geometry: medium radius, clear focus ring, 150ms colour transitions. "
                           "Nothing bounces; hover is a quiet lift in surface tone.", p)
    y += 20

    # button
    demo, y = add_specimen(board, y, "button",
                           "Five tones, three heights. Icon and loading states keep the label width steady.", p, 238)
    tones = [("primary", "Primary"), ("secondary", "Secondary"), ("subtle", "Subtle"),
             ("ghost", "Ghost"), ("danger", "Danger")]
    bx = 0.0
    for variant, label in tones:
        bx += add_button(demo, bx, 0, label, p, variant=variant) + 12
    demo.add(text("Row label", 0, 56, 400, 14, "SIZES · sm 32 · md 36 · lg 40", size=9.5,
                  color=P(p, "text-tertiary"), family="Geist Mono", ls=0.6))
    bx = 0.0
    bx += add_button(demo, bx, 78, "Small", p, variant="primary", size="sm") + 12
    bx += add_button(demo, bx, 78, "Medium", p, variant="primary", size="md") + 12
    bx += add_button(demo, bx, 78, "Large", p, variant="primary", size="lg") + 12
    bx += add_button(demo, bx, 78, "Send", p, variant="primary", size="md", glyph="➤") + 12
    bx += add_button(demo, bx, 78, "Create room", p, variant="secondary", size="md", glyph="+") + 12
    bx += add_button(demo, bx, 78, "Sending…", p, variant="primary", loading=True, width=112) + 12
    add_button(demo, bx, 78, "Disabled", p, variant="primary", disabled=True)
    demo.add(text("Row label", 0, 130, 400, 14, "STATES · hover uses accent-hover · active darkens 5%", size=9.5,
                  color=P(p, "text-tertiary"), family="Geist Mono", ls=0.6))
    add_button(demo, 0, 152, "Create a room", p, variant="primary", size="lg", width=152)
    add_button(demo, 164, 152, "Invite people", p, variant="secondary", size="lg", width=152)
    add_button(demo, 328, 152, "Copy link", p, variant="subtle", size="lg", width=120)
    add_button(demo, 460, 152, "Leave channel", p, variant="danger", size="lg", width=150)
    add_button(demo, 622, 152, "Cancel", p, variant="ghost", size="lg", width=96)

    # icon-button
    demo, y = add_specimen(board, y, "icon-button",
                           "Always labelled for assistive tech. Hover shows the tooltip; the pin button toggles its pressed state.", p, 124)
    icons = [("☺", False, None), ("↩", False, None), ("▢", False, None), ("⋯", False, "More actions"),
             ("⌕", False, "Search messages"), ("▥", True, "Open channel details"), ("📌", True, "Pinned (active)"),
             ("⚙", False, None)]
    ix = 0.0
    for glyph, active, label in icons:
        add_icon_button(demo, ix, 36, glyph, p, size=34, active=active, label=label)
        ix += 44
    # one tooltip floating above search
    tip = frame("Tooltip", 196, 0, 118, 28, color=P(p, "surface-1"),
                border=P(p, "border-subtle"), radius=6)
    tip.add(centered_text("Tooltip label", 0, 0, 118, 28, "Search messages", size=11.5,
                          color=P(p, "text-primary")))
    demo.add(tip)

    # switch
    demo, y = add_specimen(board, y, "switch",
                           "Takes effect immediately — no save button. The whole row is the hit target.", p, 168)
    prefs = [("Play notification sound", "Short chime for mentions and replies", True, False),
             ("Show typing indicators", "See when someone is composing a message", True, False),
             ("Read receipts", "Let others know when you've read a message", False, False),
             ("Make this room private", "Only invited members can join", False, True)]
    for i, (title, sub, on, disabled) in enumerate(prefs):
        sy = i * 32
        demo.add(text("Setting", 0, sy, 500, 16, title, size=12.5,
                      color=P(p, "text-primary") if not disabled else P(p, "text-tertiary"),
                      weight="500"))
        demo.add(text("Description", 240, sy + 1, 420, 16, sub, size=11.5,
                      color=P(p, "text-tertiary")))
        sw = add_switch(demo, 420, sy - 2, p, on=on)
        sw.x = 420
        if disabled:
            sw.fills = [fill(P(p, "surface-3"), 0.6)]

    # tabs
    demo, y = add_specimen(board, y, "tabs",
                           "Underlined tabs switch panels in place. Counts show unread or total items per tab.", p, 132)
    add_tabs(demo, 0, 0, p, [("Overview", "24"), ("Members", "8"), ("Pins", "3"), ("Files", None)], "Overview", 470)
    demo.add(text("Panel copy", 0, 54, 620, 38,
                  "Room topic, recent activity and member highlights live on this tab. Eight people are in #design; two are admins.",
                  size=12.5, color=P(p, "text-secondary"), lh=1.55))

    # segmented
    demo, y = add_specimen(board, y, "segmented",
                           "Two or three mutually exclusive views on a recessed track. Use tabs for content, segmented control for display options.", p, 118)
    demo.add(text("Label", 0, 4, 180, 14, "FILTER", size=9.5, color=P(p, "text-tertiary"),
                  family="Geist Mono", ls=0.8))
    add_segmented(demo, 0, 24, p, ["All", "Unread", "Mentions"], "All", 246)
    demo.add(text("Label", 270, 4, 220, 14, "MESSAGE DENSITY", size=9.5, color=P(p, "text-tertiary"),
                  family="Geist Mono", ls=0.8))
    add_segmented(demo, 270, 24, p, ["Compact", "Comfortable", "Roomy"], "Comfortable", 312)

    # dropdown
    demo, y = add_specimen(board, y, "dropdown",
                           "Menu button for secondary actions. Closes on select, outside click and Escape; Escape returns focus to the trigger.", p, 292)
    add_button(demo, 0, 0, "Room options", p, variant="secondary", size="md", glyph="⌄")
    menu = frame("Dropdown menu", 0, 46, 264, 216, color=P(p, "surface-1"),
                 border=P(p, "border-subtle"), radius=12)
    items = [("✓", "Mark as read", "⇧E", False, False), ("🔔", "Mute room", None, False, False),
             ("📌", "Pin to top", None, False, False), ("⧉", "Copy room link", None, False, True),
             ("↪", "Leave room", None, True, False)]
    for i, (glyph, label, shortcut, danger, sep) in enumerate(items):
        iy = 8 + i * 40 + (8 if sep else 0)
        if sep:
            menu.add(rect("Menu separator", 8, 158, 248, 1, color=P(p, "border-subtle")))
        if i == 0:
            menu.add(rect("Menu highlight", 6, iy - 2, 252, 34, color=P(p, "surface-2"), radius=7))
        menu.add(centered_text("Glyph", 14, iy, 22, 30, glyph, size=13,
                               color=P(p, "danger") if danger else P(p, "text-secondary")))
        menu.add(centered_text("Item label", 42, iy, 150, 30, label, size=12.5,
                               color=P(p, "danger") if danger else P(p, "text-primary")))
        if shortcut:
            add_kbd(menu, 222, iy + 5, shortcut, p)
    demo.add(menu)
    demo.add(text("Hint", 290, 54, 360, 36, "Selected item uses surface-2; destructive item uses danger text.",
                  size=11.5, color=P(p, "text-tertiary"), lh=1.5))

    # tooltip
    demo, y = add_specimen(board, y, "tooltip",
                           "Short, plain labels. Appears above by default; opens on hover and keyboard focus.", p, 106)
    add_icon_button(demo, 24, 34, "⌕", p, size=34, label="Search")
    tip = frame("Tooltip", 0, 0, 104, 28, color=P(p, "surface-1"), border=P(p, "border-subtle"), radius=6)
    tip.add(centered_text("Tooltip label", 0, 0, 104, 28, "Search messages", size=11.5, color=P(p, "text-primary")))
    demo.add(tip)
    demo.add(text("Hint", 84, 42, 420, 18, "Quiet by default, shown on hover and keyboard focus.",
                  size=11.5, color=P(p, "text-tertiary")))

    # kbd
    demo, y = add_specimen(board, y, "kbd",
                           "Key caps for shortcuts in menus, empty states and hints.", p, 112)
    shortcuts = [(["⌘", "K"], "Search rooms and people"), (["⌘", "/"], "Show keyboard shortcuts"),
                 (["Esc"], "Dismiss menu or dialog"), (["⇧", "E"], "Mark room as read")]
    kx = 0.0
    for keys, label in shortcuts:
        parent_x = kx
        for key in keys:
            w = add_kbd(demo, kx, 4, key, p)
            kx += w + 4
        demo.add(text("Shortcut", parent_x, 34, 180, 16, label, size=11.5, color=P(p, "text-secondary")))
        kx = parent_x + 210

    # ---- 03 Inputs ------------------------------------------------------
    y += 16
    section_starts.append(y)
    y = lab_section_header(board, y, "03", "Inputs",
                           "Fields pair a quiet recessed well with a clear focus ring and reserved space for hints and errors, "
                           "so validation never shifts the layout. The composer is the one place where typing should feel immediate.", p)
    y += 20

    # input
    demo, y = add_specimen(board, y, "input",
                           "Label above, hint or error below. The wrapper owns the border and focus ring; the inner field stays transparent.", p, 318)
    colw = (LAB_DEMO_W - 28) / 2
    add_input(demo, 0, 0, colw, p, label="Display name", value="Mina Park",
              hint="Shown to members of your workspace.")
    add_input(demo, colw + 28, 0, colw, p, label="Workspace slug", value="design team",
              error="Use lowercase letters, numbers and dashes only.")
    add_input(demo, 0, 108, LAB_DEMO_W, p, value="", placeholder="Search messages, people and files",
              leading="⌕", trailing="⌘K", focused=True)
    add_input(demo, 0, 160, colw, p, label="Status message", value="Heads down until 14:00",
              hint="Filled fields sit on surface-2 with no border until focus.", variant="filled")
    add_input(demo, colw + 28, 160, colw, p, label="Workspace ID", value="ws_7f3a91",
              hint="Only workspace owners can change this.", disabled=True)

    # composer
    demo, y = add_specimen(board, y, "composer",
                           "Two comfortable rows; longer drafts scroll inside the field. Enter sends, Shift+Enter breaks the line, and the counter tracks the 2,000 character limit.", p, 218)
    comp = frame("Composer", 0, 0, 900, 148, color=P(p, "surface-1"),
                 border=P(p, "border-subtle"), radius=14)
    # reply bar
    comp.add(rect("Reply bar", 14, 12, 872, 30, color=P(p, "surface-2"), radius=8))
    comp.add(text("Reply label", 24, 19, 680, 16, "↩  Replying to Mina Park · Can we keep the composer to one row of controls?",
                  size=11.5, color=P(p, "text-secondary")))
    comp.add(text("Cancel reply", 856, 18, 20, 16, "✕", size=11, color=P(p, "text-tertiary")))
    # field
    comp.add(rect("Composer well", 12, 50, 876, 84, color=P(p, "surface-inset"),
                  border=P(p, "border-subtle"), radius=10))
    comp.add(text("Placeholder", 26, 62, 760, 38, "Message #design", size=13.5,
                  color=P(p, "text-tertiary"), lh=1.55))
    # attach chip
    comp.add(frame("Attached file", 26, 94, 160, 26, color=P(p, "accent-soft"),
                   border=P(p, "accent-border"), radius=7))
    comp.add(text("Attached name", 36, 99, 130, 16, "▣  design-tokens-v2.png", size=10.5,
                  color=P(p, "accent-text"), family="Geist Mono"))
    comp.add(text("Remove attachment", 168, 99, 14, 16, "✕", size=9.5, color=P(p, "accent-text")))
    # toolbar
    for i, g in enumerate(["+", "☺", "📎", "▤"]):
        comp.add(centered_text("Toolbar glyph", 24 + i * 34, 104, 26, 24, g, size=14,
                               color=P(p, "text-secondary")))
    comp.add(text("Counter", 730, 108, 80, 16, "0 / 2000", size=10, color=P(p, "text-tertiary"),
                  family="Geist Mono", align="right"))
    comp.add(frame("Send button", 824, 104, 48, 26, color=P(p, "accent"), radius=10))
    comp.add(centered_text("Send", 824, 104, 48, 26, "➤", size=12, color=P(p, "text-on-accent")))
    demo.add(comp)
    demo.add(text("Hint", 920, 14, 300, 90,
                  "Enter sends.\nShift+Enter adds a line break.\nDrag a file anywhere to attach.\nEmoji and mentions stay one click away.",
                  size=11.5, color=P(p, "text-tertiary"), lh=1.7))

    # ---- 04 Data --------------------------------------------------------
    y += 16
    section_starts.append(y)
    y = lab_section_header(board, y, "04", "Data display",
                           "Identity, status and containers. Rows are tuned for scanning: one accent bar for selection, "
                           "counts in tabular mono, soft fills reserved for state.", p)
    y += 20

    # avatar
    demo, y = add_specimen(board, y, "avatar",
                           "Initials on an identity color or the accent-soft fallback. Presence sits on the lower right; size xs to xl.", p, 146)
    sizes = [("xs", 20, "MC", "#c2255c", None), ("sm", 25, "JB", "#0b7285", "online"),
             ("md", 32, "PN", "#6741d9", "idle"), ("lg", 40, "TL", "#d9480f", "online"),
             ("xl", 56, "SA", "#2b8a3e", "dnd")]
    ax = 0.0
    for nm, sz, initials, col, pres in sizes:
        add_avatar(demo, ax, (56 - sz) / 2, sz, initials, col, p, presence=pres, ring=P(p, "surface-1"))
        demo.add(text("Size label", ax - 6, 68, sz + 12, 14, f"{nm} · {sz}", size=10,
                      color=P(p, "text-tertiary"), family="Geist Mono", align="center"))
        ax += sz + 44
    demo.add(text("Presence legend", 0, 96, 640, 16,
                  "● online   ◐ idle   ⛔ dnd   ○ offline   — presence ring matches the surface behind it",
                  size=10.5, color=P(p, "text-tertiary"), family="Geist Mono"))

    # badge & count
    demo, y = add_specimen(board, y, "badge & count",
                           "Badges label state or category with a soft fill. Counters cap at 99+, hide at zero and stay tabular.", p, 128)
    bx = 0.0
    for label, tone in [("Accent", "accent"), ("Success", "success"), ("Warning", "warning"),
                        ("Danger", "danger"), ("Neutral", "neutral")]:
        bx += add_badge(demo, bx, 4, label, p, tone=tone) + 10
    bx += 24
    for label, tone in [("● Online", "success"), ("● Idle", "warning"), ("● Do not disturb", "danger")]:
        bx += add_badge(demo, bx, 4, label, p, tone=tone, dot=True) + 8
    # counters row
    cx = 0.0
    for n_, tone in [("3", "accent"), ("12", "accent"), ("99+", "accent"), ("0", "neutral")]:
        if n_ != "0":
            cx += add_badge(demo, cx, 50, n_, p, tone=tone) + 10
        else:
            demo.add(text("Zero renders nothing", cx, 54, 150, 16, "zero renders nothing →", size=10.5,
                          color=P(p, "text-tertiary"), family="Geist Mono"))
            cx += 170
    demo.add(text("Note", 0, 92, 900, 16,
                  "Unread dots (4px accent) · mentions use accent-text in mono · tab counts stay secondary",
                  size=11, color=P(p, "text-tertiary")))

    # card
    demo, y = add_specimen(board, y, "card",
                           "Elevated for interactive panels, outlined for passive content, inset for wells and metrics.", p, 292)
    cw = (LAB_DEMO_W - 2 * 18) / 3
    # elevated
    c1 = frame("Card · elevated", 0, 0, cw, 204, color=P(p, "surface-0"),
               border=P(p, "border-subtle"), radius=14)
    c1.add(text("Card title", 18, 16, cw - 70, 20, "Release checklist", size=14,
                color=P(p, "text-primary"), weight="500"))
    c1.add(text("Card desc", 18, 38, cw - 36, 16, "3 of 5 steps done", size=11.5,
                color=P(p, "text-tertiary")))
    add_badge(c1, cw - 58, 16, "v0.9", p, tone="accent")
    for i, (txt, done) in enumerate([("Tokens mapped to variables", True),
                                      ("Base kit specimens pass review", True),
                                      ("Keyboard audit on templates", False),
                                      ("Motion pass on cursors", False)]):
        ly = 76 + i * 28
        if done:
            c1.add(circle("Check circle", 18, ly + 1, 14, color=P(p, "success-soft")))
            c1.add(centered_text("Check", 18, ly + 1, 14, 14, "✓", size=9, color=P(p, "success"), weight="700"))
        else:
            c1.add(circle("Open circle", 18, ly + 1, 14, border=P(p, "border-strong"), border_w=1.5))
        c1.add(text("Step", 40, ly, cw - 56, 16, txt, size=12,
                    color=P(p, "text-secondary") if done else P(p, "text-tertiary")))
    demo.add(c1)
    demo.add(text("Variant label", 0, 214, cw, 16, "elevated · interactive panels", size=10.5,
                  color=P(p, "text-tertiary"), family="Geist Mono"))
    # outlined
    c2 = frame("Card · outlined", cw + 18, 0, cw, 204, color=None,
               border=P(p, "border-strong"), radius=14)
    c2.add(text("Card title", 18, 16, cw - 36, 20, "Weekly critique", size=14,
                color=P(p, "text-primary"), weight="500"))
    c2.add(text("Card desc", 18, 38, cw - 36, 16, "Thursdays · 10:00 · Voice room", size=11.5,
                color=P(p, "text-tertiary")))
    add_divider(c2, 18, 64, cw - 36, p)
    c2.add(text("Card body", 18, 78, cw - 36, 78,
                "Bring one work-in-progress screen and one decision you are stuck on. Notes land in #critique the same day.",
                size=12.5, color=P(p, "text-secondary"), lh=1.6))
    add_button(c2, 18, 158, "Open room", p, variant="secondary", size="sm", width=106)
    demo.add(c2)
    demo.add(text("Variant label", cw + 18, 214, cw, 16, "outlined · passive content", size=10.5,
                  color=P(p, "text-tertiary"), family="Geist Mono"))
    # inset metrics
    c3 = frame("Card · inset", (cw + 18) * 2, 0, cw, 204, color=P(p, "surface-inset"),
               border=P(p, "border-subtle"), radius=14)
    c3.add(text("Card title", 18, 16, cw - 36, 18, "SESSION PULSE", size=9.5,
                color=P(p, "text-tertiary"), weight="600", family="Geist Mono", ls=0.9))
    metrics = [("24", "rooms"), ("8", "online"), ("4.1", "ms paint p95"), ("16", "ms budget")]
    for i, (val, lab) in enumerate(metrics):
        mx = 18 + (i % 2) * (cw / 2)
        my = 50 + (i // 2) * 64
        c3.add(text("Metric", mx, my, cw / 2 - 12, 30, val, size=24, color=P(p, "text-primary"),
                    weight="600", family="Bricolage Grotesque", lh=1.15))
        c3.add(text("Metric label", mx, my + 31, cw / 2 - 12, 16, lab, size=11,
                    color=P(p, "text-tertiary")))
    demo.add(c3)
    demo.add(text("Variant label", (cw + 18) * 2, 214, cw, 16, "inset · wells and metrics", size=10.5,
                  color=P(p, "text-tertiary"), family="Geist Mono"))

    # list.room
    demo, y = add_specimen(board, y, "list.room",
                           "Dense, single-line rows with one clear selected state. Click a row to move the selection.", p, 404)
    side = frame("Sidebar sample", 0, 0, 268, 360, color=P(p, "surface-1"),
                 border=P(p, "border-subtle"), radius=12, clip=True)
    side.add(text("Search", 16, 14, 200, 16, "⌕  Search", size=12, color=P(p, "text-tertiary")))
    side.add(centered_text("Kbd", 220, 12, 32, 20, "⌘K", size=9.5, color=P(p, "text-tertiary"),
                           family="Geist Mono"))
    side.add(text("Category", 16, 48, 200, 14, "⌄  DESIGN", size=10, color=P(p, "text-tertiary"),
                  weight="600", family="Geist", ls=1.2))
    rows = [("#", "design", True, "1", False), ("#", "critique", False, None, False),
            ("♪", "design critique", False, None, False), ("#", "design-system", False, None, True),
            ("◈", "announcements", False, None, False)]
    ry = 68.0
    lx = 0.0
    for glyph, label, active, mention, muted in rows:
        lx0 = lx
        if active:
            side.add(rect("Selected row", lx0, ry, 268, 30, color=P(p, "surface-2")))
            side.add(rect("Active bar", lx0, ry + 7, 2, 16, color=P(p, "accent"), radius=1))
        side.add(centered_text("Row icon", lx0 + 16, ry, 16, 30, glyph, size=12,
                               color=P(p, "accent-text") if active else P(p, "text-tertiary")))
        side.add(centered_text("Row label", lx0 + 38, ry, 170, 30, label, size=13,
                               color=P(p, "text-primary") if active or not muted else P(p, "text-tertiary"),
                               weight="500" if active else "400"))
        if mention:
            side.add(centered_text("Mention", lx0 + 236, ry, 18, 30, mention, size=10,
                                   color=P(p, "accent-text"), family="Geist Mono"))
        elif not muted:
            side.add(circle("Unread dot", lx0 + 244, ry + 12, 6, color=P(p, "accent")))
        ry += 30
    side.add(text("Category", 16, ry + 14, 200, 14, "⌄  DIRECT MESSAGES", size=10,
                  color=P(p, "text-tertiary"), weight="600", ls=1.2))
    ry += 34
    dms = [("MC", "#c2255c", "Maya Chen", "online", None), ("JB", "#0b7285", "Jonas Berg", "online", None),
           ("PN", "#6741d9", "Priya Nair", "away", "1")]
    for initials, col, label, pres, mention in dms:
        add_avatar(side, 16, ry + 3, 21, initials, col, p, presence=pres, ring=P(p, "surface-1"))
        side.add(centered_text("DM name", 44, ry, 180, 28, label, size=13, color=P(p, "text-secondary")))
        if mention:
            side.add(centered_text("Mention", 236, ry, 18, 28, mention, size=10,
                                   color=P(p, "accent-text"), family="Geist Mono"))
        else:
            side.add(circle("Unread dot", 244, ry + 11, 6, color=P(p, "accent")))
        ry += 30
    demo.add(side)
    demo.add(text("Caption", 300, 14, 520, 90,
                  "Category headers use 10px semibold uppercase with 0.14em tracking. Rows are 30px tall (--row-h) at comfortable density; "
                  "active row uses surface-2 plus a 2px accent bar. Muted rooms drop to text-tertiary.",
                  size=12.5, color=P(p, "text-secondary"), lh=1.65))

    # empty-state
    demo, y = add_specimen(board, y, "empty-state",
                           "Say what is missing and offer the next step. One icon, one sentence, one or two actions.", p, 272)
    es = frame("Empty state", 0, 0, LAB_DEMO_W, 220, color=P(p, "surface-0"),
               border=P(p, "border-subtle"), radius=14)
    es.add(circle("Icon well", LAB_DEMO_W / 2 - 22, 28, 44, color=P(p, "surface-1"),
                  border=P(p, "border-subtle"), border_w=1.5))
    es.add(centered_text("Icon", LAB_DEMO_W / 2 - 22, 28, 44, 44, "▢", size=17, color=P(p, "text-tertiary")))
    es.add(text("Empty title", 0, 84, LAB_DEMO_W, 32, "No room selected", size=25,
                color=P(p, "text-primary"), weight="500", family="Geist", align="center", lh=1.3))
    es.add(text("Empty copy", 0, 118, LAB_DEMO_W, 22,
                "Pick a room from the sidebar, or start with a direct message to a teammate.",
                size=13, color=P(p, "text-tertiary"), align="center"))
    add_button(es, LAB_DEMO_W / 2 - 128, 160, "Browse rooms", p, variant="primary", width=124)
    add_button(es, LAB_DEMO_W / 2 + 8, 160, "Search messages", p, variant="secondary", width=136)
    demo.add(es)

    # loading
    demo, y = add_specimen(board, y, "loading",
                           "Skeletons mirror the layout they replace; spinners mark short waits inside controls or rows.", p, 186)
    demo.add(frame("Skeleton list", 0, 0, 440, 140, color=P(p, "surface-0"),
                   border=P(p, "border-subtle"), radius=12))
    for i in range(3):
        sy = 16 + i * 42
        demo.add(circle("Skeleton avatar", 16, sy, 30, color=P(p, "surface-2")))
        add_skeleton(demo, 58, sy + 2, 180, 9, p)
        add_skeleton(demo, 58, sy + 18, 300, 8, p)
    # loading button
    add_button(demo, 500, 10, "Sending…", p, loading=True, width=120)
    add_spinner(demo, 668, 16, 16, p)
    demo.add(text("Sending label", 692, 17, 140, 16, "Sending…", size=11.5, color=P(p, "text-tertiary")))
    demo.add(text("Upload label", 500, 56, 120, 16, "Uploading 72%", size=11.5, color=P(p, "text-secondary"),
                  family="Geist Mono"))
    demo.add(rect("Progress track", 500, 80, 340, 6, color=P(p, "surface-2"), radius=3))
    demo.add(rect("Progress fill", 500, 80, 245, 6, color=P(p, "accent"), radius=3))
    demo.add(text("Skeleton caption", 500, 106, 500, 30,
                  "Skeletons mirror layout (avatar + two lines). Spinners only for waits under a second; progress bars for uploads.",
                  size=11.5, color=P(p, "text-tertiary"), lh=1.5))

    # ---- 05 Messaging ---------------------------------------------------
    y += 16
    section_starts.append(y)
    y = lab_section_header(board, y, "05", "Messaging",
                           "Own messages sit right in an accent bubble; everyone else stays on the canvas with an avatar. "
                           "Threads, reactions and attachments attach to the message they belong to.", p)
    y += 20

    # bubble.thread
    demo, y = add_specimen(board, y, "bubble.thread",
                           "Own, other and grouped messages with reply quote, edited mark, pin, reactions, thread summary and a deleted tombstone.", p, 590)
    panel = frame("Message list sample", 0, 0, 760, 544, color=P(p, "surface-0"),
                  border=P(p, "border-subtle"), radius=14, clip=True)
    my = 18.0
    my += message_block(panel, 18, my, 724, p, name="Maya Chen", initials="MC", color="#c2255c",
                        time="09:23", presence="online",
                        text_value="Motion study for the unread badge: 180 ms settle, 80 ms stagger. It should feel calm, not sleepy.",
                        attachment="▣  badge-motion-study.png · 1.2 MB")
    my += 18
    my += message_block(panel, 18, my, 724, p, name="Maya Chen", initials="MC", color="#c2255c",
                        time="09:24", grouped=True,
                        text_value="Curious whether the hover state on sidebar items still reads at 13.5px.")
    my += 18
    my += message_block(panel, 18, my, 724, p, name="Theo Lindqvist", initials="TL", color="#d9480f",
                        time="09:26", presence="online",
                        text_value="The only snag: `--surface-3` is doing double duty for inputs and active rows.",
                        reply_to=("Maya Chen", "the rail is one step deeper now…"),
                        reactions=[("👍", "3", True), ("🎯", "2", False)],
                        thread=("4 replies", "10:05", True))
    my += 12
    my += message_block(panel, 18, my, 724, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                        time="09:31", own=True, edited=True,
                        text_value="Agreed — attachments, emoji and mentions move into one toolbar. Everything else stays behind the plus.")
    my += 22
    message_block(panel, 18, my, 724, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                  time="09:36", text_value="", deleted=True)
    demo.add(panel)
    demo.add(text("Caption", 784, 8, 460, 160,
                  "Own: accent bubble, 16px radius with a 5px squared corner, shadow-1. Other: no bubble in the channel, avatar 32px + plain 13.5px text. "
                  "Grouped rows hide the avatar and repeat the time on hover.\n\nReactions: 24px pills, mine uses accent-soft + accent-border. Thread links turn accent-text when unread.",
                  size=12, color=P(p, "text-tertiary"), lh=1.65))

    # bubble.media
    demo, y = add_specimen(board, y, "bubble.media",
                           "Attachments live inside the bubble below the text. File cards download, image cards open, voice notes toggle play.", p, 392)
    panel2 = frame("Media messages", 0, 0, 760, 336, color=P(p, "surface-0"),
                   border=P(p, "border-subtle"), radius=14, clip=True)
    # other image card
    add_avatar(panel2, 18, 20, 32, "SA", "#2b8a3e", p, presence="dnd", ring=P(p, "surface-0"))
    panel2.add(text("Author", 62, 18, 160, 18, "Sofia Almeida", size=13, color=P(p, "text-primary"), weight="500"))
    panel2.add(text("Time", 164, 20, 40, 14, "09:41", size=9.5, color=P(p, "text-tertiary"), family="Geist Mono"))
    panel2.add(text("Text", 62, 40, 416, 42, "Updated the empty-state illustration — first pass, still exploring two directions.",
                    size=13.5, color=P(p, "text-primary"), lh=1.5))
    # image card
    panel2.add(rect("Image card", 62, 92, 300, 150, color=P(p, "accent-soft"), radius=12))
    panel2.add(circle("Orb", 108, 116, 68, color=P(p, "accent-text"), color_opacity=0.55))
    panel2.add(circle("Orb 2", 186, 148, 40, color=P(p, "accent"), color_opacity=0.8))
    panel2.add(rect("Horizon", 84, 214, 240, 1, color=P(p, "accent-text"), color_opacity=0.5))
    panel2.add(text("Image meta", 78, 218, 250, 16, "empty-state-explorations.png · 1.2 MB",
                    size=9.5, color=P(p, "accent-text"), family="Geist Mono"))
    # file card
    panel2.add(rect("File card", 62, 254, 330, 52, color=P(p, "surface-1"),
                    border=P(p, "border-subtle"), radius=10))
    panel2.add(rect("File chip", 72, 263, 34, 34, color=P(p, "accent-soft"), radius=8))
    panel2.add(centered_text("File glyph", 72, 263, 34, 34, "▤", size=13, color=P(p, "accent-text")))
    panel2.add(text("File name", 116, 263, 190, 16, "design-tokens-v2.pdf", size=12.5,
                    color=P(p, "text-primary"), weight="500"))
    panel2.add(text("File meta", 116, 280, 160, 14, "PDF · 2.4 MB", size=10.5,
                    color=P(p, "text-tertiary"), family="Geist Mono"))
    add_icon_button(panel2, 350, 266, "⤓", p, size=28, label="Download")
    # own voice note bubble on right
    panel2.add(text("Own label", 590, 12, 120, 14, "09:43  Alex Kim  EDITED", size=9, color=P(p, "text-tertiary"),
                    family="Geist Mono"))
    panel2.add(rect("Voice bubble", 492, 32, 250, 50, color=P(p, "bubble-mine-bg"),
                    border=P(p, "accent-border"), radius=16))
    panel2.add(circle("Play button", 504, 43, 28, color="#FFFFFF", color_opacity=0.18))
    panel2.add(centered_text("Play", 504, 43, 28, 28, "▶", size=10, color=P(p, "bubble-mine-fg")))
    for i, bh in enumerate([8, 14, 20, 12, 6, 16, 22, 10, 18, 8, 14, 6]):
        panel2.add(rect("Waveform bar", 542 + i * 8, 57 - bh / 2, 3, bh, color=P(p, "bubble-mine-fg"),
                        color_opacity=0.8 if i < 7 else 0.35, radius=1.5))
    panel2.add(text("Duration", 636, 49, 40, 14, "0:18", size=10, color=P(p, "bubble-mine-fg"),
                    family="Geist Mono"))
    panel2.add(text("Thread", 662, 92, 100, 14, "3 replies · 09:52", size=10.5, color=P(p, "text-secondary")))
    demo.add(panel2)
    demo.add(text("Caption", 784, 8, 420, 120,
                  "Image cards carry a 12px radius, a caption strip and open in the lightbox. File cards pair an accent-soft chip with a download button. "
                  "Voice notes show a play toggle, waveform and duration inside the accent bubble.",
                  size=12, color=P(p, "text-tertiary"), lh=1.65))

    # bubble.send
    demo, y = add_specimen(board, y, "bubble.send",
                           "Optimistic sends show a quiet spinner under the bubble; failures stay in place with a retry action and never disappear.", p, 258)
    panel3 = frame("Optimistic sends", 0, 0, 760, 218, color=P(p, "surface-0"),
                   border=P(p, "border-subtle"), radius=14, clip=True)
    message_block(panel3, 18, 16, 724, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                  time="09:47", own=True, pending=True,
                  text_value="Wiring the tokens tonight — screenshots in the morning.")
    message_block(panel3, 18, 122, 724, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                  time="09:48", own=True, failed=True,
                  text_value="Also pushed the cursor sheet to the shared folder.")
    demo.add(panel3)
    demo.add(text("Caption", 784, 8, 430, 120,
                  "Pending: bubble at 80% opacity with a mono “Sending” spinner under it. Failed: error text + Retry, never auto-removed. "
                  "Retry replays the same client id so the server deduplicates.",
                  size=12, color=P(p, "text-tertiary"), lh=1.65))

    # attachment
    demo, y = add_specimen(board, y, "attachment",
                           "Standalone cards for uploads in flight and failed transfers. Progress is determinate; retry sits next to the failure.", p, 214)
    att = frame("Attachment upload", 0, 0, 420, 76, color=P(p, "surface-0"),
                border=P(p, "border-subtle"), radius=12)
    att.add(rect("File chip", 14, 18, 40, 40, color=P(p, "surface-2"), radius=9))
    att.add(centered_text("Glyph", 14, 18, 40, 40, "▣", size=15, color=P(p, "text-secondary")))
    att.add(text("File name", 66, 14, 280, 16, "design-tokens-v2.png", size=12.5,
                 color=P(p, "text-primary"), weight="500"))
    att.add(text("Meta", 66, 32, 280, 14, "1.4 MB of 2.0 MB · 72% · 3s left", size=10.5,
                 color=P(p, "text-tertiary"), family="Geist Mono"))
    att.add(rect("Progress track", 66, 56, 300, 5, color=P(p, "surface-2"), radius=3))
    att.add(rect("Progress fill", 66, 56, 216, 5, color=P(p, "accent"), radius=3))
    att.add(text("Cancel", 386, 20, 18, 18, "✕", size=11, color=P(p, "text-tertiary")))
    demo.add(att)
    att2 = frame("Attachment failed", 0, 92, 420, 64, color=P(p, "surface-0"),
                 border=P(p, "danger"), radius=12)
    att2.add(rect("File chip", 14, 14, 36, 36, color=P(p, "danger-soft"), radius=9))
    att2.add(centered_text("Glyph", 14, 14, 36, 36, "!", size=14, color=P(p, "danger"), weight="700"))
    att2.add(text("File name", 62, 11, 210, 16, "badge-motion-study.mp4", size=12.5,
                  color=P(p, "text-primary"), weight="500"))
    att2.add(text("Meta", 62, 29, 220, 14, "Upload failed · Check connection", size=10.5,
                  color=P(p, "danger")))
    add_button(att2, 262, 18, "Retry", p, variant="secondary", size="sm", width=68)
    att2.add(text("Remove", 352, 26, 54, 14, "Remove", size=11.5, color=P(p, "text-tertiary")))
    demo.add(att2)
    demo.add(text("Caption", 460, 8, 430, 100,
                  "Progress is determinate. Status sits under the filename in mono or danger. Retry / Remove are always visible on failure.",
                  size=12, color=P(p, "text-tertiary"), lh=1.65))

    # ---- 06 Overlays & feedback ----------------------------------------
    y += 16
    section_starts.append(y)
    y = lab_section_header(board, y, "06", "Overlays & feedback",
                           "Overlays borrow weight from shadow rather than heavy borders. Dialogs interrupt deliberately and return focus "
                           "where it started; toasts confirm quietly in the corner; tooltips explain the unlabeled.", p)
    y += 20

    # dialog
    demo, y = add_specimen(board, y, "dialog",
                           "Focus moves to the first field on open, Tab cycles inside the panel, and Esc or a backdrop click closes it.", p, 486)
    backdrop = frame("Backdrop sample", 0, 0, 760, 430, color=P(p, "surface-1"), radius=14)
    backdrop.add(rect("Backdrop tint", 0, 0, 760, 430, color="#000000", color_opacity=0.45, radius=14))
    demo.add(backdrop)
    dlg = frame("Dialog · Create a room", 118, 22, 524, 386, color=P(p, "surface-0"),
                border=P(p, "border-strong"), radius=16)
    dlg.add(text("Dialog title", 24, 22, 400, 28, "Create a room", size=20,
                 color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.3))
    dlg.add(text("Dialog desc", 24, 54, 440, 36,
                 "Rooms are where conversations live. You can change these details later.",
                 size=12, color=P(p, "text-secondary"), lh=1.5))
    add_icon_button(dlg, 476, 18, "✕", p, size=30, label="Close dialog")
    add_input(dlg, 24, 100, 476, p, label="Room name", value="release-0-9",
              hint="Lowercase letters, numbers and dashes.")
    add_input(dlg, 24, 180, 476, p, label="Topic (optional)", value="",
              placeholder="What is this room for?")
    dlg.add(text("Private label", 24, 266, 300, 18, "Make this room private", size=12.5,
                 color=P(p, "text-primary"), weight="500"))
    dlg.add(text("Private desc", 24, 285, 380, 16,
                 "Only invited members can join and read history.", size=11.5, color=P(p, "text-tertiary")))
    add_switch(dlg, 470, 270, p, on=False)
    add_divider(dlg, 24, 322, 476, p)
    add_button(dlg, 278, 338, "Cancel", p, variant="ghost", width=88)
    add_button(dlg, 376, 338, "Create room", p, variant="primary", width=124)
    demo.add(dlg)
    demo.add(text("Caption", 800, 8, 420, 120,
                  "Backdrop: overlay rgba(0,0,0,0.66). Panel: surface-0, radius-lg, shadow-2, 24px padding. "
                  "Close X always visible; Esc and backdrop click are shortcuts, not the only exit.",
                  size=12, color=P(p, "text-tertiary"), lh=1.65))

    # toast
    demo, y = add_specimen(board, y, "toast",
                           "One line of outcome plus optional detail. Tone colors the edge and the icon chip; nothing else.", p, 108)
    tx = 0.0
    for title, detail, tone, glyph in [
        ("Message pinned", "Pinned to #design-review.", "neutral", "📌"),
        ("Link copied", "Anyone in Design team can open it.", "success", "✓"),
        ("You're offline", "Messages will send once the connection returns.", "warning", "!")]:
        add_toast(demo, tx, 0, 400, p, title=title, detail=detail, tone=tone, glyph=glyph)
        tx += 416

    # toast.stack
    demo, y = add_specimen(board, y, "toast.stack",
                           "A contained sample on the right. The live ToastStack anchors to the bottom-right of the viewport: press Send test toast to push one, three at most, and dismiss it from the stack.", p, 274)
    stack = frame("Toast stack sample", 0, 0, LAB_DEMO_W, 214, color=P(p, "surface-0"),
                  border=P(p, "border-subtle"), radius=14)
    sx = LAB_DEMO_W - 392
    add_toast(stack, sx, 24, 368, p, title="Message pinned", detail="Pinned to #design-review.",
              tone="neutral", glyph="📌")
    add_toast(stack, sx, 90, 368, p, title="Link copied", detail="Anyone in Design team can open it.",
              tone="success", glyph="✓")
    add_toast(stack, sx, 156, 368, p, title="Invite sent", detail="Mina Park can now join Design team.",
              tone="success", glyph="+")
    # phantom next toast hint
    stack.add(text("Stack hint", 24, 28, 380, 50,
                   "Anchored bottom-right, 14px radius, shadow-2.\nUp to three visible; newest enters at the bottom with a 150ms fade/slide.",
                   size=12, color=P(p, "text-tertiary"), lh=1.65))
    add_button(stack, 24, 152, "Send test toast", p, variant="secondary", size="md")
    demo.add(stack)

    # tooltip (overlays)
    demo, y = add_specimen(board, y, "tooltip",
                           "Quiet by default, shown on hover and keyboard focus. Wrap icon buttons, badges or any standalone trigger.", p, 96)
    add_badge(demo, 24, 44, "3 unread", p, tone="accent", dot=True)
    tip = frame("Tooltip", 0, 2, 146, 28, color=P(p, "surface-1"), border=P(p, "border-subtle"), radius=6)
    tip.add(centered_text("Tooltip label", 0, 0, 146, 28, "3 unread messages", size=11.5,
                          color=P(p, "text-primary")))
    demo.add(tip)
    demo.add(text("Hint", 190, 48, 460, 18, "Delay 350ms in, 0ms out. Never wraps more than two lines.",
                  size=11.5, color=P(p, "text-tertiary")))

    # footer
    y += 14
    board.add(rect("Footer rule", LAB_PAD, y, LAB_W - LAB_PAD * 2, 1, color=P(p, "border-strong")))
    board.add(text("Footer left", LAB_PAD, y + 18, 700, 20,
                   "Chat PC client · design lab — 06 sections · 29 specimens · Discord dark",
                   size=12.5, color=P(p, "text-tertiary"), family="Geist", italic=True))
    board.add(text("Footer right", LAB_W - LAB_PAD - 520, y + 18, 520, 20,
                   "tokens → components → screens  ·  switch token set to preview other palettes",
                   size=10.5, color=P(p, "text-tertiary"), family="Geist Mono", align="right"))
    board.height = n(y + 66)
    return split_design_lab(board, section_starts, p)


LAB_SECTIONS = [
    ("01", "Foundations", "surface scales, accent & status, type, radius, elevation, icons"),
    ("02", "Controls", "buttons, icon buttons, switch, tabs, segmented, dropdown, tooltip, kbd"),
    ("03", "Inputs", "text fields and message composer"),
    ("04", "Data display", "avatar, badge & count, card, room list, empty state, loading"),
    ("05", "Messaging", "thread bubbles, media, optimistic sends, attachments"),
    ("06", "Overlays", "dialog, toasts, tooltip"),
]


def clone_shape(node: Node, dy: float = 0.0) -> Node:
    """Deep-copy a shape subtree with fresh ids (for distributing across pages)."""
    c = copy.copy(node)
    c.id = uid()
    c.x = node.x
    c.y = n(node.y + dy)
    c.fills = copy.deepcopy(node.fills)
    c.strokes = copy.deepcopy(node.strokes)
    if node.content is not None:
        c.content = copy.deepcopy(node.content)
    c.children = [clone_shape(ch, 0.0) for ch in node.children]
    return c


def split_design_lab(board: Node, starts: list[float], p: dict[str, str]) -> list[Page]:
    """Split the long specimen sheet into one page per section (plus shared header)."""
    # Section intro text sits 2px above the recorded section start, so use a
    # small negative margin when assigning shapes to a section.
    header_nodes = [c for c in board.children if c.y < starts[0] - 4]
    pages: list[Page] = []
    for k, (num, title, blurb) in enumerate(LAB_SECTIONS):
        lo = starts[k] - 4
        hi = starts[k + 1] - 4 if k + 1 < len(starts) else 10**9
        group = [c for c in board.children if lo <= c.y < hi]
        pg = Page(f"02.{k + 1} · Lab — {title}", PAGE_BG)
        target_top = 178.0
        shift = target_top - starts[k]
        nb = frame(f"Lab {num} · {title} · Discord Dark", 0, 0, LAB_W, 1000,
                   color=P(p, "surface-1"), radius=24)
        pg.add(nb)
        for c in header_nodes:
            nb.add(clone_shape(c, 0.0))
        for c in group:
            nb.add(clone_shape(c, shift))
        max_bottom = max((c.y + c.height for c in nb.children), default=600.0)
        nb.height = n(max_bottom + 56)
        pages.append(pg)
    return pages


# --------------------------------------------------------------------------
# Page 3 — Workspace screen (live `/` route, Discord dark)
# --------------------------------------------------------------------------

def build_workspace() -> Page:
    p = PALETTES[("discord", "dark")]
    page = Page("03 · Workspace", PAGE_BG)
    W, H = 1440.0, 900.0
    screen = frame("Workspace · #design · Discord dark · Channel details open", 0, 0, W, H,
                   color=P(p, "surface-0"), radius=18, clip=True)
    page.add(screen)

    RAIL_W, SIDE_W, HEADER_H, PANEL_W = 60.0, 268.0, 68.0, 364.0
    main_x = RAIL_W + SIDE_W
    panel_x = W - PANEL_W
    main_w = panel_x - main_x

    # ---------------- Rail ------------------------------------------------
    rail = frame("Workspace rail", 0, 0, RAIL_W, H, color=P(p, "surface-0"))
    screen.add(rail)
    rail.add(rect("Rail divider", RAIL_W - 1, 0, 1, H, color=P(p, "border-subtle")))
    workspaces = [("C", "Chat", "#3b5bdb", True, False), ("A", "Atlas", "#0b7285", False, True),
                  ("N", "Northstar", "#6741d9", False, False), ("G", "Garden", "#2b8a3e", False, True)]
    for i, (initial, name, color, active, unread) in enumerate(workspaces):
        wy = 18 + i * 50
        if active:
            rail.add(rect("Active workspace marker", 0, wy + 8, 3, 20, color=P(p, "accent"), radius=2))
            rail.add(rect("Active workspace halo", 6, wy - 2, 40, 40, border=P(p, "accent-border"), radius=12))
        wf = frame(f"Workspace · {name}", 10, wy, 36, 36, color=color, radius=10)
        wf.add(centered_text("Initial", 0, 0, 36, 36, initial, size=14, color="#FFFFFF", weight="600", family="Bricolage Grotesque"))
        rail.add(wf)
        if unread:
            rail.add(circle("Unread dot ring", 37, wy + 29, 12, color=P(p, "surface-0")))
            rail.add(circle("Unread dot", 39, wy + 31, 8, color=P(p, "accent"))).x = 39
    add_fab = frame("Add workspace", 12, 18 + len(workspaces) * 50 + 6, 36, 36,
                    color=P(p, "surface-1"), border=P(p, "border-subtle"), radius=10)
    add_fab.add(centered_text("Plus", 0, 0, 36, 36, "+", size=18, color=P(p, "text-tertiary")))
    rail.add(add_fab)
    # bottom rail icons
    rail.add(centered_text("Template gallery", 12, H - 92, 36, 36, "▥", size=16, color=P(p, "text-tertiary")))
    rail.add(circle("Settings well", 12, H - 50, 36, color=P(p, "surface-2")))
    rail.add(centered_text("Settings", 12, H - 50, 36, 36, "⚙", size=15, color=P(p, "text-secondary")))

    # ---------------- Sidebar --------------------------------------------
    side = frame("Sidebar · Workspace navigation", RAIL_W, 0, SIDE_W, H, color=P(p, "surface-1"))
    screen.add(side)
    side.add(rect("Sidebar divider", SIDE_W - 1, 0, 1, H, color=P(p, "border-subtle")))
    # masthead
    side.add(frame("Workspace badge", 16, 18, 32, 32, color=P(p, "surface-2"), radius=9))
    side.add(centered_text("Workspace initial", 16, 18, 32, 32, "C", size=13, color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque"))
    side.add(text("Workspace name", 58, 16, 140, 20, "Chat", size=14, color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque"))
    side.add(text("Workspace sub", 58, 36, 140, 16, "Design team", size=11.5, color=P(p, "text-tertiary")))
    side.add(centered_text("Chevron", 232, 24, 20, 20, "⌄", size=13, color=P(p, "text-tertiary")))
    # search
    side.add(frame("Search button", 16, 74, 236, 32, color=P(p, "surface-inset"), border=P(p, "border-subtle"), radius=8))
    side.add(text("Search label", 28, 81, 150, 18, "⌕  Search", size=12.5, color=P(p, "text-tertiary")))
    add_kbd(side, 214, 79, "⌘K", p)
    # threads / mentions
    for i, (glyph, label, count, accent) in enumerate([("▢", "Threads", "3", True), ("@", "Mentions", "1", True)]):
        bx = 16 + i * 122
        side.add(frame(f"Sidebar button · {label}", bx, 112, 114, 30, color=P(p, "surface-2") if False else None, radius=8))
        side.add(centered_text("Glyph", bx + 6, 112, 18, 30, glyph, size=12, color=P(p, "text-tertiary")))
        side.add(centered_text("Label", bx + 26, 112, 60, 30, label, size=12, color=P(p, "text-secondary")))
        if count:
            side.add(frame("Count pill", bx + 78, 119, 28, 17, color=P(p, "accent-soft"), radius=8))
            side.add(centered_text("Count", bx + 78, 119, 28, 17, count, size=9.5, color=P(p, "accent-text"), weight="600", family="Geist Mono"))
    side.add(rect("Masthead rule", 16, 152, 236, 1, color=P(p, "border-subtle")))

    # channel list
    def category(y0: float, label: str) -> float:
        side.add(centered_text("chevron", 16, y0, 14, 24, "⌄", size=10, color=P(p, "text-tertiary")))
        side.add(centered_text("Category", 33, y0, 200, 24, label, size=10, color=P(p, "text-tertiary"),
                               weight="600", ls=1.3))
        return y0 + 30

    def room_row(y0: float, glyph: str, label: str, *, active: bool = False, unread: bool = False,
                 mention: str | None = None, muted: bool = False, extra: str = "glyph") -> float:
        if active:
            side.add(rect("Active row", 0, y0, SIDE_W - 1, 30, color=P(p, "surface-2")))
            side.add(rect("Active bar", 0, y0 + 7, 2, 16, color=P(p, "accent"), radius=1))
        if extra == "avatars":
            add_avatar(side, 38, y0 + 7, 16, "MC", "#c2255c", p)
            add_avatar(side, 50, y0 + 7, 16, "SA", "#2b8a3e", p)
            tx = 74
        else:
            side.add(centered_text("Room icon", 18, y0, 16, 30, glyph, size=12,
                                   color=P(p, "accent-text") if active else P(p, "text-tertiary")))
            tx = 38
        side.add(centered_text("Room name", tx, y0, 160, 30, label, size=13,
                               color=P(p, "text-primary") if active or (unread and not muted) else (
                                   P(p, "text-tertiary") if muted else P(p, "text-secondary")),
                               weight="500" if active or unread else "400"))
        if mention:
            side.add(centered_text("Mention count", 232, y0, 22, 30, mention, size=10,
                                   color=P(p, "accent-text"), weight="600", family="Geist Mono"))
        elif unread:
            side.add(circle("Unread dot", 245, y0 + 12, 6, color=P(p, "accent")))
        elif muted:
            side.add(centered_text("Muted bell", 236, y0, 18, 30, "⊘", size=10, color=P(p, "text-tertiary")))
        return y0 + 30

    cy = 166.0
    cy = category(cy, "INFORMATION")
    cy = room_row(cy, "#", "announcements", unread=True)
    cy = room_row(cy, "#", "welcome")
    cy += 8
    cy = category(cy, "DESIGN")
    cy = room_row(cy, "#", "design", active=True, mention="1")
    cy = room_row(cy, "#", "critique")
    cy = room_row(cy, "♪", "design critique", extra="avatars")
    cy = room_row(cy, "#", "design-system", muted=True)
    cy += 8
    cy = category(cy, "ENGINEERING")
    cy = room_row(cy, "#", "general", mention="2")
    cy = room_row(cy, "#", "engineering", mention="1")
    cy = room_row(cy, "#", "releases")
    cy = room_row(cy, "#", "backend", muted=True)
    cy += 8
    cy = category(cy, "DIRECT MESSAGES")
    for initials, col, label, pres, mention in [("MC", "#c2255c", "Maya Chen", "online", None),
                                                 ("JB", "#0b7285", "Jonas Berg", "online", None),
                                                 ("PN", "#6741d9", "Priya Nair", "idle", "1"),
                                                 ("SA", "#2b8a3e", "Sofia Almeida", "dnd", None)]:
        add_avatar(side, 20, cy + 4, 22, initials, col, p, presence=pres, ring=P(p, "surface-1"))
        side.add(centered_text("DM name", 50, cy, 170, 30, label, size=13, color=P(p, "text-secondary")))
        if mention:
            side.add(centered_text("Mention count", 232, cy, 22, 30, mention, size=10,
                                   color=P(p, "accent-text"), weight="600", family="Geist Mono"))
        else:
            side.add(circle("Unread dot", 245, cy + 12, 6, color=P(p, "accent")))
        cy += 30
    # user footer
    side.add(rect("Footer top border", 0, H - 64, SIDE_W - 1, 1, color=P(p, "border-subtle")))
    side.add(rect("User footer", 0, H - 63, SIDE_W - 1, 63, color=P(p, "surface-inset")))
    add_avatar(side, 14, H - 46, 32, "AK", "#3b5bdb", p, presence="online", ring=P(p, "surface-inset"))
    side.add(text("User name", 54, H - 44, 120, 16, "Alex Kim", size=12.5, color=P(p, "text-primary"), weight="600"))
    side.add(text("User status", 54, H - 27, 120, 14, "Online", size=11, color=P(p, "success")))
    for i, glyph in enumerate(["🎙", "🎧", "⚙"]):
        bx = 184 + i * 25
        side.add(centered_text(f"Footer action {i}", bx, H - 46, 26, 30, glyph, size=12.5, color=P(p, "text-secondary")))

    # ---------------- Main -----------------------------------------------
    main = frame("Main · #design", main_x, 0, main_w, H, color=P(p, "surface-0"))
    screen.add(main)

    # header
    hdr = frame("Chat header", 0, 0, main_w, HEADER_H, color=P(p, "surface-0"))
    main.add(hdr)
    hdr.add(rect("Header border", 0, HEADER_H - 1, main_w, 1, color=P(p, "border-subtle")))
    hdr.add(text("Channel glyph", 28, 24, 20, 22, "#", size=19, color=P(p, "text-tertiary"), weight="500"))
    hdr.add(text("Channel name", 48, 22, 120, 26, "design", size=18, color=P(p, "text-primary"), weight="600", family="Bricolage Grotesque", ls=-0.2))
    hdr.add(rect("Header separator", 128, 27, 1, 15, color=P(p, "border-strong")))
    hdr.add(text("Channel topic", 142, 25, 300, 20, "Design system, critique, and interface craft",
                 size=12, color=P(p, "text-secondary")))
    # right cluster (right aligned)
    rx = main_w - 28
    add_icon_button(hdr, rx - 30, 18, "⋯", p, size=32, label="Channel options")
    rx -= 38
    # theme switcher pill
    theme_pill = frame("Theme switcher", rx - 34, 18, 34, 32, color=P(p, "surface-2"), radius=9)
    theme_pill.add(circle("Theme swatch", 9, 9, 14, color=P(p, "accent")))
    theme_pill.add(circle("Theme swatch 2", 15, 13, 8, color=P(p, "accent-2")))
    hdr.add(theme_pill)
    rx -= 42
    hdr.add(rect("Divider", rx - 8, 25, 1, 17, color=P(p, "border-subtle")))
    rx -= 18
    add_icon_button(hdr, rx - 32, 18, "▥", p, size=32, active=True, label="Close channel details")
    rx -= 38
    add_icon_button(hdr, rx - 32, 18, "⌕", p, size=32, label="Search messages")
    rx -= 42
    threads = frame("Threads button", rx - 86, 18, 86, 32, color=None, radius=8)
    threads.add(centered_text("Icon", 8, 0, 18, 32, "▢", size=12, color=P(p, "text-tertiary")))
    threads.add(centered_text("Label", 28, 0, 54, 32, "Threads", size=12, color=P(p, "text-secondary")))
    hdr.add(threads)

    # messages
    msgs = frame("Messages", 0, HEADER_H, main_w, 686, color=P(p, "surface-0"), clip=True)
    main.add(msgs)
    # day divider
    msgs.add(rect("Day rule left", 24, 28, main_w / 2 - 92, 1, color=P(p, "border-subtle")))
    msgs.add(rect("Day rule right", main_w / 2 + 92, 28, main_w / 2 - 116, 1, color=P(p, "border-subtle")))
    msgs.add(centered_text("Day label", main_w / 2 - 88, 18, 176, 22, "TODAY, DECEMBER 17",
                           size=9.5, color=P(p, "text-tertiary"), weight="600", family="Geist Mono", ls=1.0))
    mx = 24.0
    mw = main_w - 48
    my = 44.0
    my += message_block(msgs, mx, my, mw, p, name="Maya Chen", initials="MC", color="#c2255c",
                        time="09:02", presence="online",
                        text_value="Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more.") + 12
    my += message_block(msgs, mx, my, mw, p, name="Maya Chen", initials="MC", color="#c2255c",
                        time="09:03", grouped=True,
                        text_value="Curious whether the hover state on sidebar items still reads at 13.5px.") + 14
    my += message_block(msgs, mx + 44, my, mw - 44, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                        time="09:07", own=True,
                        text_value="@Maya Chen the rail contrast is better. Sidebar hover is subtle but visible — let's keep it.") + 16
    my += message_block(msgs, mx, my, mw, p, name="Theo Lindqvist", initials="TL", color="#d9480f",
                        time="09:12", presence="online",
                        text_value="The only snag: `--surface-3` is doing double duty for inputs and active rows. Can we split tokens before we freeze?",
                        reply_to=("Maya Chen", "the rail is one step deeper now, so the main panel breathes a little more.")) + 14
    my += message_block(msgs, mx, my, mw, p, name="Jonas Berg", initials="JB", color="#0b7285",
                        time="09:15", presence="online",
                        text_value="On the sync side, I measured paint at 4.1 ms with 20k rooms in IndexedDB. No jank in the rail.") + 10
    my += message_block(msgs, mx + 44, my, mw - 44, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                        time="09:18", own=True,
                        reactions=[("👍", "3", True), ("🎯", "2", False)],
                        text_value="Good. Latency budget stays at 16 ms; if we cross it, we cut the avatar stagger first, not the token system.") + 14
    my += message_block(msgs, mx, my, mw, p, name="Sofia Almeida", initials="SA", color="#2b8a3e",
                        time="09:23", presence="dnd",
                        text_value="Motion study for the unread badge: 180 ms settle, 80 ms stagger. It should feel calm, not sleepy.",
                        attachment="▣  badge-motion-study.png · 1.2 MB",
                        thread=("4 replies", "10:05", True))

    # composer
    comp = frame("Composer", 24, 760, main_w - 48, 122, color=P(p, "surface-1"),
                 border=P(p, "border-subtle"), radius=14)
    main.add(comp)
    comp.add(text("Placeholder", 16, 13, 500, 24, "Message #design", size=13.5,
                  color=P(p, "text-tertiary")))
    comp.add(text("Hint", 16, 50, 480, 18, "Enter to send  ·  Shift+Enter for a new line",
                  size=10, color=P(p, "text-tertiary"), family="Geist Mono"))
    for i, glyph in enumerate(["+", "☺", "📎"]):
        comp.add(centered_text(f"Composer tool {i}", 10 + i * 32, 78, 28, 28, glyph, size=14,
                               color=P(p, "text-tertiary")))
    comp.add(text("Counter", main_w - 48 - 176, 86, 76, 16, "0 / 2000", size=9.5,
                  color=P(p, "text-tertiary"), family="Geist Mono", align="right"))
    send = frame("Send button", main_w - 48 - 56, 80, 40, 28, color=P(p, "accent"), radius=9)
    send.add(centered_text("Send glyph", 0, 0, 40, 28, "➤", size=11, color=P(p, "text-on-accent")))
    comp.add(send)
    main.add(text("Footer hint", 24, 886, main_w - 48, 14,
                  "Markdown  ·  Drag files to attach  ·  ↑ to edit your last message",
                  size=9, color=P(p, "text-tertiary"), family="Geist Mono", align="center"))

    # ---------------- Channel details panel ------------------------------
    panel = frame("Channel details · #design", panel_x, 0, PANEL_W, H, color=P(p, "surface-1"))
    screen.add(panel)
    panel.add(rect("Panel divider", 0, 0, 1, H, color=P(p, "border-subtle")))
    # header
    ph = frame("Panel header", 0, 0, PANEL_W, HEADER_H, color=P(p, "surface-1"))
    panel.add(ph)
    ph.add(rect("Header border", 0, HEADER_H - 1, PANEL_W, 1, color=P(p, "border-subtle")))
    ph.add(frame("Channel icon box", 20, 16, 36, 36, color=P(p, "accent-soft"),
                 border=P(p, "accent-border"), radius=10))
    ph.add(centered_text("Channel icon", 20, 16, 36, 36, "#", size=15, color=P(p, "accent-text"), weight="500"))
    ph.add(text("Section label", 68, 12, 200, 14, "CHANNEL DETAILS", size=9.5, color=P(p, "text-tertiary"),
                weight="600", family="Geist Mono", ls=1.1))
    ph.add(text("Panel title", 68, 28, 200, 28, "design", size=20, color=P(p, "text-primary"),
                weight="500", family="Geist", lh=1.2))
    add_icon_button(ph, PANEL_W - 48, 18, "✕", p, size=32, label="Close channel details")
    # tabs
    tabs = frame("Panel tabs", 0, HEADER_H, PANEL_W, 40, color=P(p, "surface-1"))
    panel.add(tabs)
    tabs.add(rect("Tabs baseline", 0, 39, PANEL_W, 1, color=P(p, "border-subtle")))
    for i, (label, count) in enumerate([("Overview", None), ("Members", "8"), ("Pins", "3")]):
        tx = 20 + i * 84
        active = label == "Overview"
        tabs.add(centered_text("Tab", tx, 0, 64, 40, label, size=12, color=P(p, "text-primary") if active else P(p, "text-tertiary"), weight="500"))
        if count:
            tabs.add(text("Tab count", tx + 62, 13, 24, 14, count, size=10, color=P(p, "text-tertiary"), family="Geist Mono"))
        if active:
            tabs.add(rect("Active underline", tx, 38, 54, 2, color=P(p, "accent-text")))

    # topic section
    py = 128.0
    panel.add(text("Topic label", 20, py, 200, 16, "TOPIC", size=11, color=P(p, "text-secondary"),
                   weight="600", ls=0.8))
    panel.add(text("Edit topic", PANEL_W - 64, py, 44, 16, "Edit", size=11.5, color=P(p, "accent-text"),
                   weight="500", align="right"))
    panel.add(text("Topic copy", 20, py + 24, PANEL_W - 40, 42,
                   "Design system, critique, and interface craft. Tokens, components and the weekly polish pass.",
                   size=12.5, color=P(p, "text-secondary"), lh=1.55))
    py += 88
    panel.add(text("Glance label", 20, py, 200, 16, "AT A GLANCE", size=11, color=P(p, "text-secondary"),
                   weight="600", ls=0.8))
    py += 24
    cw = (PANEL_W - 40 - 12) / 2
    for i, (num, label, glyph) in enumerate([("8", "Members", "›"), ("3", "Pinned", "›")]):
        gx = 20 + i * (cw + 12)
        card = frame(f"Stat · {label}", gx, py, cw, 76, color=P(p, "surface-0"),
                     border=P(p, "border-subtle"), radius=14)
        card.add(text("Number", 14, 13, 80, 24, num, size=20, color=P(p, "text-primary"),
                      family="Geist Mono", lh=1.2))
        card.add(text("Glyph", cw - 30, 14, 18, 18, glyph, size=14, color=P(p, "text-tertiary"), align="right"))
        card.add(text("Label", 14, 46, cw - 28, 16, label, size=11.5, color=P(p, "text-secondary"), weight="500"))
        panel.add(card)
    py += 100
    # people
    panel.add(text("People label", 20, py, 200, 16, "PEOPLE", size=11, color=P(p, "text-secondary"),
                   weight="600", ls=0.8))
    panel.add(text("See all", PANEL_W - 64, py, 44, 16, "See all", size=11.5, color=P(p, "accent-text"),
                   weight="500", align="right"))
    py += 26
    people = [("MC", "#c2255c", "Maya", "online"), ("AK", "#3b5bdb", "Alex", "online"),
              ("JB", "#0b7285", "Jonas", "online"), ("TL", "#d9480f", "Theo", "online"),
              ("PN", "#6741d9", "Priya", "idle")]
    for i, (initials, col, name, pres) in enumerate(people):
        add_avatar(panel, 20 + i * 28, py, 30, initials, col, p, presence=pres, ring=P(p, "surface-1"))
    panel.add(text("People summary", 20, py + 42, PANEL_W - 40, 16,
                   "+3 more  ·  8 in this room", size=11.5, color=P(p, "text-tertiary")))
    py += 86
    # notifications
    panel.add(text("Notify label", 20, py, 200, 16, "NOTIFICATIONS", size=11, color=P(p, "text-secondary"),
                   weight="600", ls=0.8))
    py += 24
    # custom segmented (3 options, active "All messages")
    seg = frame("Notify control", 20, py, PANEL_W - 40, 38, color=P(p, "surface-inset"),
                border=P(p, "border-subtle"), radius=10)
    for i, label in enumerate(["All messages", "Mentions only", "None"]):
        sx = 4 + i * ((PANEL_W - 48) / 3)
        sw = (PANEL_W - 48) / 3
        active = i == 0
        if active:
            seg.add(rect("Selected", sx, 4, sw, 30, color=P(p, "surface-1"),
                         border=P(p, "border-subtle"), radius=7))
        seg.add(centered_text(label, sx, 4, sw, 30, label, size=11.5,
                              color=P(p, "text-primary") if active else P(p, "text-secondary"),
                              weight="500" if active else "400"))
    panel.add(seg)
    py += 62
    # actions
    panel.add(text("Actions label", 20, py, 200, 16, "ACTIONS", size=11, color=P(p, "text-secondary"),
                   weight="600", ls=0.8))
    py += 24
    for glyph, label, shortcut, danger in [("⌕", "Search in channel", "⌘K", False),
                                           ("⧉", "Copy channel link", None, False),
                                           ("▤", "Pinned messages", "3", False),
                                           ("↪", "Leave channel", None, True)]:
        panel.add(centered_text("Action glyph", 22, py, 20, 36, glyph, size=13,
                                color=P(p, "danger") if danger else P(p, "text-tertiary")))
        panel.add(centered_text("Action label", 46, py, 300, 36, label, size=12.5,
                                color=P(p, "danger") if danger else P(p, "text-secondary")))
        if shortcut:
            add_kbd(panel, PANEL_W - 62, py + 8, shortcut, p)
        py += 38
    # tiny pinned preview card at bottom
    pin = frame("Pinned preview", 20, H - 132, PANEL_W - 40, 104, color=P(p, "surface-0"),
                border=P(p, "border-subtle"), radius=14)
    pin.add(text("Pin glyph", 14, 14, 16, 16, "📌", size=11, color=P(p, "text-tertiary")))
    pin.add(text("Pin meta", 34, 14, 240, 14, "PINNED BY MAYA CHEN", size=9, color=P(p, "text-tertiary"),
                 weight="600", family="Geist Mono", ls=0.7))
    pin.add(text("Pin text", 14, 38, PANEL_W - 68, 52,
                 "Latency budget stays at 16 ms; if we cross it, we cut the avatar stagger first, not the token system.",
                 size=12, color=P(p, "text-secondary"), lh=1.55))
    panel.add(pin)

    # tiny floating tooltip sample? keep clean
    return page


# --------------------------------------------------------------------------
# Page 4 — Reusable component masters (Penpot library)
# --------------------------------------------------------------------------

def _build_component_masters(p: dict[str, str], theme_label: str) -> tuple[list[Node], dict[str, dict]]:
    """Build one copy of every component variant rendered with palette ``p``."""
    page = Page("04 · Components", PAGE_BG)
    comps: dict[str, dict] = {}
    master_nodes: list[Node] = []

    def master(name: str, path: str, x: float, y: float, w: float, h: float, *,
               color: str | None = None, border: str | None = None, radius: float = 0.0,
               clip: bool = False) -> Node:
        f = frame(f"{name} · {theme_label}", x, y, w, h, color=color, border=border,
                  radius=radius, clip=clip)
        cid = uid()
        f.component_id = cid
        comps[cid] = {
            "name": f"{name} · {theme_label}", "variant": name, "theme": theme_label,
            "path": path, "main": f.id, "page": page.id,
        }
        page.add(f)
        master_nodes.append(f)
        return f

    def heading(x: float, y: float, index: str, title: str) -> None:
        page.add(text("Section index", x, y + 2, 40, 20, index, size=16, color=p["accent-text"],
                      family="Geist", italic=True))
        page.add(text("Section heading", x + 36, y - 2, 700, 26, title, size=18,
                      color=p["text-primary"], weight="600", family="Bricolage Grotesque", ls=-0.3))

    # Page heading --------------------------------------------------------
    page.add(text("Page eyebrow", 0, 0, 800, 16, "04  ·  COMPONENT LIBRARY  ·  DISCORD DARK",
                  size=10.5, color=p["accent-text"], weight="600", family="Geist Mono", ls=1.2))
    page.add(text("Page title", -2, 22, 900, 46, "Reusable component masters",
                  size=34, color=p["text-primary"], weight="600", family="Bricolage Grotesque", lh=1.2, ls=-0.8))
    page.add(text("Page intro", 0, 72, 980, 22,
                  "Every frame below is a Penpot main component (Assets panel → Components). Drag instances into screens; "
                  "edit the master here to propagate the change.",
                  size=13, color=p["text-secondary"], family="Geist", lh=1.5))

    # ---- 01 Buttons & controls -----------------------------------------
    heading(0, 128, "01", "Buttons & controls")
    f = master("Primary", "Button", 0, 162, 124, 36, color=p["accent"], radius=10)
    f.add(centered_text("Label", 0, 0, 124, 36, "Create room", size=13, color=p["text-on-accent"], weight="500"))
    f = master("Secondary", "Button", 136, 162, 124, 36, color=p["surface-1"], border=p["border-strong"], radius=10)
    f.add(centered_text("Label", 0, 0, 124, 36, "Invite people", size=13, color=p["text-primary"], weight="500"))
    f = master("Subtle", "Button", 272, 162, 108, 36, color=p["surface-2"], radius=10)
    f.add(centered_text("Label", 0, 0, 108, 36, "Copy link", size=13, color=p["text-primary"], weight="500"))
    f = master("Ghost", "Button", 392, 162, 92, 36, radius=10)
    f.add(centered_text("Label", 0, 0, 92, 36, "Cancel", size=13, color=p["text-secondary"], weight="500"))
    f = master("Danger", "Button", 496, 162, 136, 36, color=p.get("danger-solid", p["danger"]), radius=10)
    f.add(centered_text("Label", 0, 0, 136, 36, "Leave channel", size=13, color=p.get("danger-fg", p["text-on-accent"]), weight="500"))
    f = master("Default", "Icon Button", 656, 162, 34, 34, radius=8)
    f.add(centered_text("Glyph", 0, 0, 34, 34, "⌕", size=15, color=p["text-secondary"]))
    f = master("Active", "Icon Button", 702, 162, 34, 34, color=p["surface-2"], radius=8)
    f.add(centered_text("Glyph", 0, 0, 34, 34, "▥", size=15, color=p["text-primary"]))
    f = master("On", "Switch", 760, 168, 38, 22, color=p["accent"], radius=11)
    f.add(circle("Knob", 19, 3, 16, color="#FFFFFF"))
    f = master("Off", "Switch", 810, 168, 38, 22, color=p["surface-3"], radius=11)
    f.add(circle("Knob", 3, 3, 16, color="#FFFFFF"))
    f = master("Checked", "Checkbox", 870, 171, 16, 16, color=p["accent"], radius=4)
    f.add(centered_text("Check", 0, 0, 16, 16, "✓", size=11, color=p["text-on-accent"], weight="700"))
    f = master("Command", "Kbd", 908, 168, 44, 21, color=p["surface-inset"], border=p["border-subtle"], radius=5)
    f.add(centered_text("Key", 0, 0, 44, 21, "⌘K", size=10.5, color=p["text-tertiary"], weight="500", family="Geist Mono"))
    f = master("Accent", "Badge", 976, 169, 56, 20, color=p["accent-soft"], radius=10)
    f.add(centered_text("Label", 0, 0, 56, 20, "Accent", size=10.5, color=p["accent-text"], weight="600"))
    f = master("Online Dot", "Badge", 1044, 169, 70, 20, color=p["success-soft"], radius=10)
    f.add(circle("Dot", 8, 7, 6, color=p["success"]))
    f.add(centered_text("Label", 8, 0, 56, 20, "Online", size=10.5, color=p["success"], weight="600"))
    # tabs + segmented as masters
    tf = master("Room Tabs", "Tabs", 0, 222, 300, 40)
    cur = 0.0
    for i, (label, count) in enumerate([("Overview", "24"), ("Members", "8"), ("Pins", "3")]):
        w = 62 + (18 if count else 10)
        active = i == 0
        tf.add(text("Tab label", cur, 11, w - 18, 18, label, size=13,
                    color=p["text-primary"] if active else p["text-secondary"],
                    weight="500" if active else "400"))
        if count:
            tf.add(text("Count", cur + w - 24, 12, 20, 16, count, size=10.5, color=p["text-tertiary"],
                        family="Geist Mono"))
        if active:
            tf.add(rect("Indicator", cur, 37, 56, 2.5, color=p["accent"], radius=1.5))
        cur += w
    tf.add(rect("Baseline", 0, 39, 300, 1, color=p["border-subtle"]))
    sf = master("Display Filter", "Segmented Control", 340, 224, 250, 36, color=p["surface-inset"], border=p["border-subtle"], radius=10)
    each = 242 / 3
    for i, label in enumerate(["All", "Unread", "Mentions"]):
        sx = 4 + i * each
        if i == 0:
            sf.add(rect("Selected", sx, 4, each, 28, color=p["surface-1"], border=p["border-subtle"], radius=7))
        sf.add(centered_text(label, sx, 4, each, 28, label, size=12.5,
                             color=p["text-primary"] if i == 0 else p["text-secondary"],
                             weight="500" if i == 0 else "400"))
    # dropdown
    df = master("Room Menu", "Dropdown", 620, 214, 240, 176, color=p["surface-1"],
                border=p["border-subtle"], radius=12)
    for i, (glyph, label, shortcut) in enumerate([("✓", "Mark as read", "⇧E"), ("🔔", "Mute room", None),
                                                   ("📌", "Pin to top", None), ("⧉", "Copy room link", None)]):
        iy = 6 + i * 40
        if i == 0:
            df.add(rect("Highlight", 5, iy, 230, 34, color=p["surface-2"], radius=7))
        df.add(centered_text("Glyph", 12, iy, 22, 34, glyph, size=12.5,
                             color=p["text-secondary"]))
        df.add(centered_text("Label", 38, iy, 150, 34, label, size=12.5, color=p["text-primary"]))
        if shortcut:
            add_kbd(df, 198, iy + 7, shortcut, p)

    # ---- 02 Inputs ------------------------------------------------------
    heading(0, 462, "02", "Inputs & composer")
    f = master("Text Field", "Input", 0, 496, 360, 68, clip=False)
    f.add(text("Label", 0, 0, 200, 16, "Display name", size=12.5, color=p["text-primary"], weight="500", lh=1.2))
    f.add(frame("Field", 0, 21, 360, 36, color=p["surface-inset"], border=p["border-subtle"], radius=10))
    f.add(text("Value", 12, 29, 320, 20, "Mina Park", size=13.5, color=p["text-primary"]))
    f.add(text("Hint", 0, 62, 340, 14, "Shown to members of your workspace.", size=11.5, color=p["text-tertiary"]))
    f = master("Text Field / Error", "Input", 392, 496, 360, 82)
    f.add(text("Label", 0, 0, 200, 16, "Workspace slug", size=12.5, color=p["text-primary"], weight="500", lh=1.2))
    f.add(frame("Field", 0, 21, 360, 36, color=p["surface-inset"], border=p["danger"], radius=10))
    f.add(text("Value", 12, 29, 320, 20, "design team", size=13.5, color=p["text-primary"]))
    f.add(text("Error", 0, 62, 340, 28, "Use lowercase letters, numbers and dashes only.", size=11.5, color=p["danger"]))
    f = master("Text Field / Focused", "Input", 784, 496, 360, 68)
    f.add(text("Label", 0, 0, 200, 16, "Topic", size=12.5, color=p["text-primary"], weight="500", lh=1.2))
    f.add(frame("Field", 0, 21, 360, 36, color=p["surface-inset"], border=p["accent-border"], radius=10))
    f.add(text("Value", 12, 29, 320, 20, "Design system, critique, and interface craft", size=13.5, color=p["text-primary"]))
    f.add(text("Hint", 0, 62, 340, 14, "Focused fields use accent-border plus a soft focus ring.", size=11.5, color=p["text-tertiary"]))
    # composer master
    f = master("Message Composer", "Composer", 1176, 496, 700, 122, color=p["surface-1"],
               border=p["border-subtle"], radius=14)
    f.add(text("Placeholder", 16, 13, 500, 24, "Message #design", size=13.5, color=p["text-tertiary"]))
    f.add(text("Hint", 16, 50, 480, 18, "Enter to send  ·  Shift+Enter for a new line", size=10,
               color=p["text-tertiary"], family="Geist Mono"))
    for i, glyph in enumerate(["+", "☺", "📎"]):
        f.add(centered_text("Tool", 10 + i * 32, 78, 28, 28, glyph, size=14, color=p["text-tertiary"]))
    f.add(text("Counter", 700 - 176, 86, 76, 16, "0 / 2000", size=9.5, color=p["text-tertiary"],
               family="Geist Mono", align="right"))
    f.add(frame("Send", 700 - 56, 80, 40, 28, color=p["accent"], radius=9))
    f.add(centered_text("Send glyph", 700 - 56, 80, 40, 28, "➤", size=11, color=p["text-on-accent"]))

    # ---- 03 Data display -----------------------------------------------
    heading(0, 654, "03", "Data display")
    f = master("Online", "Avatar", 0, 688, 32, 32)
    add_avatar(f, 0, 0, 32, "MC", "#c2255c", p, presence="online", ring=P(p, "surface-0"))
    f = master("Busy", "Avatar", 52, 688, 32, 32)
    add_avatar(f, 0, 0, 32, "SA", "#2b8a3e", p, presence="dnd", ring=P(p, "surface-0"))
    f = master("Away", "Avatar", 104, 688, 32, 32)
    add_avatar(f, 0, 0, 32, "PN", "#6741d9", p, presence="idle", ring=P(p, "surface-0"))
    # badge tones
    for i, (label, tone) in enumerate([("Success", "success"), ("Warning", "warning"),
                                        ("Danger", "danger"), ("Neutral", "neutral")]):
        bg, fg, _ = tone_colors(p, tone)
        f = master(label, "Badge", 160 + i * 78, 694, 68, 20, color=bg, radius=10)
        f.add(centered_text("Label", 0, 0, 68, 20, label, size=10.5, color=fg, weight="600"))
    # card master
    f = master("Elevated", "Card", 0, 742, 300, 178, color=p["surface-0"],
               border=p["border-subtle"], radius=14)
    f.add(text("Title", 16, 14, 200, 20, "Release checklist", size=14, color=p["text-primary"], weight="500"))
    f.add(text("Description", 16, 36, 200, 16, "3 of 5 steps done", size=11.5, color=p["text-tertiary"]))
    add_badge(f, 224, 14, "v0.9", p, tone="accent")
    for i, (txt, done) in enumerate([("Tokens mapped to variables", True), ("Base kit specimens pass review", True),
                                      ("Keyboard audit on templates", False), ("Motion pass on cursors", False)]):
        ly = 68 + i * 26
        if done:
            f.add(circle("Check circle", 16, ly + 1, 14, color=p["success-soft"]))
            f.add(centered_text("Check", 16, ly + 1, 14, 14, "✓", size=9, color=p["success"], weight="700"))
        else:
            f.add(circle("Open circle", 16, ly + 1, 14, border=p["border-strong"], border_w=1.5))
        f.add(text("Step", 38, ly, 250, 16, txt, size=12,
                    color=p["text-secondary"] if done else p["text-tertiary"]))
    # room row master
    f = master("Selected", "Room Row", 340, 742, 268, 30, color=p["surface-2"])
    f.add(rect("Active bar", 0, 7, 2, 16, color=p["accent"], radius=1))
    f.add(centered_text("Hash", 18, 0, 16, 30, "#", size=12, color=p["accent-text"]))
    f.add(centered_text("Name", 38, 0, 180, 30, "design", size=13, color=p["text-primary"], weight="500"))
    f.add(centered_text("Mention", 232, 0, 22, 30, "1", size=10, color=p["accent-text"],
                        weight="600", family="Geist Mono"))
    # toast master
    tf2 = master("Success Toast", "Toast", 0, 950, 380, 58, color=p["surface-1"],
                 border=p["border-subtle"], radius=14)
    tf2.add(rect("Tone edge", 0, 10, 3, 38, color=p["success"], radius=2))
    tf2.add(frame("Icon chip", 14, 13, 32, 32, color=p["success-soft"], radius=9))
    tf2.add(centered_text("Glyph", 14, 13, 32, 32, "✓", size=14, color=p["success"]))
    tf2.add(text("Title", 56, 10, 280, 18, "Link copied", size=12.5, color=p["text-primary"], weight="500"))
    tf2.add(text("Detail", 56, 29, 280, 16, "Anyone in Design team can open it.", size=11.5, color=p["text-tertiary"]))
    tf2.add(centered_text("Dismiss", 344, 19, 20, 20, "✕", size=11, color=p["text-tertiary"]))
    # loading master
    lf = master("Skeleton Row", "Loading", 400, 950, 360, 50)
    lf.add(circle("Avatar", 0, 6, 30, color=p["surface-2"]))
    add_skeleton(lf, 42, 8, 180, 9, p)
    add_skeleton(lf, 42, 24, 280, 8, p)
    sp = master("Spinner", "Loading", 780, 956, 18, 18)
    sp.add(circle("Track", 0, 0, 18, border=p["border-subtle"], border_w=2))
    sp.add(circle("Arc", 0, 0, 18, border=p["accent"], border_w=2.2))
    sp.add(rect("Gap", 9, -1, 10, 9, color=p["surface-0"]))

    # ---- 04 Messaging ---------------------------------------------------
    heading(0, 1042, "04", "Messaging")
    # own message bubble master
    f = master("Own", "Message Bubble", 0, 1076, 440, 82)
    f.add(text("Meta", 0, 0, 220, 14, "09:31  ALEX KIM  EDITED", size=9, color=p["text-tertiary"],
               family="Geist Mono"))
    f.add(rect("Bubble", 0, 20, 440, 58, color=p["bubble-mine-bg"], border=p["accent-border"], radius=16))
    f.add(text("Message", 16, 31, 408, 42,
               "Agreed — attachments, emoji and mentions move into one toolbar. Everything else stays behind the plus.",
               size=13.5, color=p["bubble-mine-fg"], lh=1.55))
    # other message bubble master
    f = master("Other", "Message Bubble", 480, 1076, 460, 86)
    add_avatar(f, 0, 2, 32, "TL", "#d9480f", p, presence="online", ring=P(p, "surface-0"))
    f.add(text("Author", 44, 0, 180, 18, "Theo Lindqvist", size=13, color=p["text-primary"], weight="500"))
    f.add(text("Time", 168, 2, 44, 14, "09:26", size=9.5, color=p["text-tertiary"], family="Geist Mono"))
    f.add(text("Reply", 44, 22, 400, 16, "↩  Maya Chen  the rail is one step deeper now…", size=11.5,
               color=p["text-tertiary"]))
    f.add(text("Message", 44, 42, 416, 44,
               "The only snag: `--surface-3` is doing double duty for inputs and active rows.",
               size=13.5, color=p["text-primary"], lh=1.6))
    # reaction pill
    f = master("Reaction", "Pill", 980, 1084, 52, 24, color=p["accent-soft"],
               border=p["accent-border"], radius=12)
    f.add(centered_text("Emoji", 8, 0, 18, 24, "👍", size=11.5, color=p["text-primary"]))
    f.add(centered_text("Count", 26, 0, 20, 24, "3", size=10, color=p["accent-text"], family="Geist Mono"))
    # attachment master
    f = master("Image Upload", "Attachment", 0, 1194, 340, 170, color=p["surface-1"],
               border=p["border-subtle"], radius=14, clip=True)
    f.add(rect("Preview", 0, 0, 340, 118, color=p["accent-soft"]))
    f.add(circle("Orb 1", 60, 24, 62, color=p["accent-text"], color_opacity=0.55))
    f.add(circle("Orb 2", 144, 58, 36, color=p["accent"], color_opacity=0.8))
    f.add(rect("Horizon", 24, 92, 292, 1, color=p["accent-text"], color_opacity=0.5))
    f.add(text("Preview label", 24, 88, 200, 18, "unread, softly", size=13, color=p["accent-text"],
               family="Geist", italic=True))
    f.add(circle("File icon chip", 12, 128, 28, color=p["accent-soft"]))
    f.add(centered_text("File glyph", 12, 128, 28, 28, "▣", size=11, color=p["accent-text"]))
    f.add(text("File name", 48, 126, 220, 16, "badge-motion-study.png", size=12.5, color=p["text-primary"], weight="500"))
    f.add(text("File meta", 48, 142, 220, 14, "PNG · 1.2 MB", size=10, color=p["text-tertiary"], family="Geist Mono"))
    add_icon_button(f, 300, 132, "⤓", p, size=28, label="Download")

    # ---- 05 Chat shell --------------------------------------------------
    heading(420, 1194, "05", "Chat shell")
    # workspace rail master
    rail = master("Workspace Rail", "Workspace", 420, 1232, 60, 336, color=p["surface-0"], clip=True)
    rail.add(rect("Divider", 59, 0, 1, 336, color=p["border-subtle"]))
    for i, (initial, color, active, unread) in enumerate([("C", "#3b5bdb", True, False), ("A", "#0b7285", False, True),
                                                           ("N", "#6741d9", False, False), ("G", "#2b8a3e", False, True)]):
        wy = 14 + i * 46
        if active:
            rail.add(rect("Active marker", 0, wy + 8, 3, 20, color=p["accent"], radius=2))
        rail.add(frame(f"WS {initial}", 10, wy, 36, 36, color=color, radius=10))
        rail.add(centered_text("Initial", 10, wy, 36, 36, initial, size=14, color="#FFFFFF", weight="600", family="Bricolage Grotesque"))
        if unread:
            rail.add(circle("Dot ring", 36, wy + 29, 12, color=p["surface-0"]))
            rail.add(circle("Dot", 38, wy + 31, 8, color=p["accent"]))
    rail.add(frame("Add", 12, 14 + 4 * 46 + 4, 36, 36, color=p["surface-1"], border=p["border-subtle"], radius=10))
    rail.add(centered_text("Add plus", 12, 14 + 4 * 46 + 4, 36, 36, "+", size=18, color=p["text-tertiary"]))
    rail.add(centered_text("Gallery", 12, 336 - 84, 36, 36, "▥", size=16, color=p["text-tertiary"]))
    rail.add(circle("Settings well", 12, 336 - 44, 36, color=p["surface-2"]))
    rail.add(centered_text("Settings", 12, 336 - 44, 36, 36, "⚙", size=15, color=p["text-secondary"]))
    # sidebar master
    sb = master("Sidebar", "Workspace", 500, 1232, 268, 600, color=p["surface-1"], clip=True)
    sb.add(rect("Divider", 267, 0, 1, 600, color=p["border-subtle"]))
    sb.add(frame("Workspace badge", 16, 18, 32, 32, color=p["surface-2"], radius=9))
    sb.add(centered_text("Initial", 16, 18, 32, 32, "C", size=13, color=p["text-primary"], weight="600", family="Bricolage Grotesque"))
    sb.add(text("Workspace name", 58, 16, 140, 20, "Chat", size=14, color=p["text-primary"], weight="600", family="Bricolage Grotesque"))
    sb.add(text("Workspace sub", 58, 36, 140, 16, "Design team", size=11.5, color=p["text-tertiary"]))
    sb.add(frame("Search", 16, 74, 236, 32, color=p["surface-inset"], border=p["border-subtle"], radius=8))
    sb.add(text("Search label", 28, 81, 150, 18, "⌕  Search", size=12.5, color=p["text-tertiary"]))
    add_kbd(sb, 214, 79, "⌘K", p)
    sb.add(rect("Rule", 16, 152, 236, 1, color=p["border-subtle"]))
    cy2 = 166.0
    for label in ["INFORMATION", "DESIGN", "ENGINEERING", "DIRECT MESSAGES"]:
        sb.add(centered_text("Chevron", 16, cy2, 14, 24, "⌄", size=10, color=p["text-tertiary"]))
        sb.add(centered_text("Category", 33, cy2, 200, 24, label, size=10, color=p["text-tertiary"], weight="600", ls=1.3))
        cy2 += 28
        rooms = {"INFORMATION": [("#", "announcements", True, None), ("#", "welcome", False, None)],
                 "DESIGN": [("#", "design", True, "1"), ("#", "critique", False, None), ("#", "design-system", False, None)],
                 "ENGINEERING": [("#", "general", True, "2"), ("#", "engineering", True, "1"), ("#", "backend", False, None)],
                 "DIRECT MESSAGES": [("MC:#c2255c", "Maya Chen", True, None), ("JB:#0b7285", "Jonas Berg", True, None),
                                     ("PN:#6741d9", "Priya Nair", False, "1")]}[label]
        for glyph, name, unread, mention in rooms:
            active = name == "design"
            if active:
                sb.add(rect("Active row", 0, cy2, 267, 30, color=p["surface-2"]))
                sb.add(rect("Active bar", 0, cy2 + 7, 2, 16, color=p["accent"], radius=1))
            if ":" in glyph:
                initials, col = glyph.split(":")
                add_avatar(sb, 20, cy2 + 4, 22, initials, col, p, ring=P(p, "surface-1"))
                sb.add(centered_text("DM name", 50, cy2, 160, 30, name, size=13, color=p["text-secondary"]))
            else:
                sb.add(centered_text("Hash", 18, cy2, 16, 30, glyph, size=12,
                                     color=p["accent-text"] if active else p["text-tertiary"]))
                sb.add(centered_text("Room", 38, cy2, 180, 30, name, size=13,
                                     color=p["text-primary"] if active or (unread and name != "backend") else p["text-secondary"],
                                     weight="500" if active or unread else "400"))
            if mention:
                sb.add(centered_text("Mention", 232, cy2, 22, 30, mention, size=10, color=p["accent-text"],
                                     weight="600", family="Geist Mono"))
            elif unread and not active:
                sb.add(circle("Dot", 245, cy2 + 12, 6, color=p["accent"]))
            cy2 += 30
        cy2 += 6
    sb.add(rect("Footer border", 0, 536, 267, 1, color=p["border-subtle"]))
    sb.add(rect("Footer", 0, 537, 267, 63, color=p["surface-inset"]))
    add_avatar(sb, 14, 554, 32, "AK", "#3b5bdb", p, presence="online", ring=P(p, "surface-inset"))
    sb.add(text("User name", 54, 556, 120, 16, "Alex Kim", size=12.5, color=p["text-primary"], weight="600"))
    sb.add(text("User status", 54, 573, 120, 14, "Online", size=11, color=p["success"]))
    for i, glyph in enumerate(["🎙", "🎧", "⚙"]):
        sb.add(centered_text("Action", 184 + i * 25, 554, 26, 30, glyph, size=12.5, color=p["text-secondary"]))
    # chat header master
    ch = master("Chat Header", "Chat Header", 800, 1232, 700, 68, color=p["surface-0"], clip=True)
    ch.add(rect("Border", 0, 67, 700, 1, color=p["border-subtle"]))
    ch.add(text("Glyph", 28, 24, 20, 22, "#", size=19, color=p["text-tertiary"], weight="500"))
    ch.add(text("Channel", 48, 22, 120, 26, "design", size=18, color=p["text-primary"], weight="600", family="Bricolage Grotesque", ls=-0.2))
    ch.add(rect("Separator", 128, 27, 1, 15, color=p["border-strong"]))
    ch.add(text("Topic", 142, 25, 300, 20, "Design system, critique, and interface craft", size=12, color=p["text-secondary"]))
    add_icon_button(ch, 700 - 38, 18, "⋯", p, size=32, label="Channel options")
    add_icon_button(ch, 700 - 76, 18, "⌕", p, size=32, label="Search messages")
    add_icon_button(ch, 700 - 114, 18, "▥", p, size=32, active=True, label="Close channel details")
    threads = frame("Threads", 700 - 206, 18, 86, 32, radius=8)
    threads.add(centered_text("Icon", 8, 0, 18, 32, "▢", size=12, color=p["text-tertiary"]))
    threads.add(centered_text("Label", 28, 0, 54, 32, "Threads", size=12, color=p["text-secondary"]))
    ch.add(threads)
    # message list master
    ml = master("Message List", "Messages", 800, 1320, 700, 316, color=p["surface-0"], clip=True)
    ml.add(rect("Day left", 24, 28, 240, 1, color=p["border-subtle"]))
    ml.add(rect("Day right", 436, 28, 240, 1, color=p["border-subtle"]))
    ml.add(centered_text("Day", 262, 18, 176, 22, "TODAY, DECEMBER 17", size=9.5, color=p["text-tertiary"],
                         weight="600", family="Geist Mono", ls=1.0))
    my2 = 44.0
    my2 += message_block(ml, 24, my2, 652, p, name="Maya Chen", initials="MC", color="#c2255c",
                         time="09:02", presence="online",
                         text_value="Morning. I pushed the new surface scale to the preview branch — the rail is one step deeper now, so the main panel breathes a little more.") + 12
    my2 += message_block(ml, 24, my2, 652, p, name="Theo Lindqvist", initials="TL", color="#d9480f",
                         time="09:12", presence="online",
                         text_value="The only snag: `--surface-3` is doing double duty for inputs and active rows.",
                         reply_to=("Maya Chen", "the rail is one step deeper now…")) + 12
    my2 += message_block(ml, 68, my2, 608, p, name="Alex Kim", initials="AK", color="#3b5bdb",
                         time="09:18", own=True, reactions=[("👍", "3", True), ("🎯", "2", False)],
                         text_value="Latency budget stays at 16 ms; cut the avatar stagger first, not the token system.")
    # empty state view master
    es = master("Empty State", "Empty State", 800, 1672, 700, 230, color=p["surface-0"],
                border=p["border-subtle"], radius=14)
    es.add(circle("Icon well", 328, 28, 44, color=p["surface-1"], border=p["border-subtle"], border_w=1.5))
    es.add(centered_text("Icon", 328, 28, 44, 44, "▢", size=17, color=p["text-tertiary"]))
    es.add(text("Title", 0, 86, 700, 32, "No room selected", size=25, color=p["text-primary"],
                weight="500", family="Geist", align="center", lh=1.3))
    es.add(text("Copy", 0, 120, 700, 22, "Pick a room from the sidebar, or start with a direct message to a teammate.",
                size=13, color=p["text-tertiary"], align="center"))
    add_button(es, 220, 166, "Browse rooms", p, variant="primary", width=124)
    add_button(es, 356, 166, "Search messages", p, variant="secondary", width=136)

    # ---- 06 Chat panels -------------------------------------------------
    heading(0, 1818, "06", "Chat panels & overlays")
    # thread panel master
    tp = master("Thread Panel", "Thread", 0, 1950, 364, 600, color=p["surface-1"],
                border=p["border-subtle"], radius=14, clip=True)
    tp.add(text("Eyebrow", 20, 16, 200, 14, "THREAD", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=1.1))
    tp.add(text("Title", 20, 32, 240, 26, "#design", size=18, color=p["text-primary"], weight="500", family="Geist"))
    add_icon_button(tp, 316, 18, "✕", p, size=32, label="Close thread")
    tp.add(rect("Rule", 0, 67, 364, 1, color=p["border-subtle"]))
    # parent message
    add_avatar(tp, 20, 88, 32, "SA", "#2b8a3e", p, presence="dnd", ring=p["surface-1"])
    tp.add(text("Author", 62, 86, 160, 18, "Sofia Almeida", size=13, color=p["text-primary"], weight="500"))
    tp.add(text("Time", 152, 88, 40, 14, "09:23", size=9.5, color=p["text-tertiary"], family="Geist Mono"))
    tp.add(text("Parent text", 62, 108, 280, 74,
                "Motion study for the unread badge: 180 ms settle, 80 ms stagger. It should feel calm, not sleepy.",
                size=13.5, color=p["text-primary"], lh=1.62))
    tp.add(rect("Attachment thumb", 62, 190, 260, 78, color=p["accent-soft"], radius=10))
    tp.add(text("Attachment", 76, 242, 220, 16, "▣  badge-motion-study.png · 1.2 MB", size=10, color=p["accent-text"], family="Geist Mono"))
    tp.add(rect("Replies rule", 20, 286, 324, 1, color=p["border-subtle"]))
    tp.add(text("Replies label", 20, 298, 200, 14, "4 REPLIES", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=0.9))
    ry = 324.0
    for initials, col, name, tm, msg_txt in [("AK", "#3b5bdb", "Alex Kim", "09:31", "The pause should land at 180 ms, not 80."),
                                              ("TL", "#d9480f", "Theo Lindqvist", "09:36", "Agreed. 80 ms stagger only between the two pulses."),
                                              ("SA", "#2b8a3e", "Sofia Almeida", "09:42", "Updated the spec and pushed a new capture.")]:
        ry += message_block(tp, 20, ry, 324, p, name=name, initials=initials, color=col, time=tm,
                            presence="online", text_value=msg_txt) + 12
    tp.add(rect("Reply box", 16, 540, 332, 44, color=p["surface-inset"], border=p["border-subtle"], radius=10))
    tp.add(text("Reply placeholder", 30, 553, 260, 18, "Reply to thread…", size=12.5, color=p["text-tertiary"]))
    tp.add(centered_text("Reply send", 316, 548, 28, 28, "➤", size=11, color=p["accent-text"]))
    # channel panel master (compact)
    cp = master("Channel Panel", "Channel", 392, 1950, 364, 600, color=p["surface-1"],
                border=p["border-subtle"], radius=14, clip=True)
    cp.add(frame("Icon box", 20, 16, 36, 36, color=p["accent-soft"], border=p["accent-border"], radius=10))
    cp.add(centered_text("Icon", 20, 16, 36, 36, "#", size=15, color=p["accent-text"], weight="500"))
    cp.add(text("Eyebrow", 68, 14, 200, 14, "CHANNEL DETAILS", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=1.1))
    cp.add(text("Title", 68, 30, 200, 26, "design", size=19, color=p["text-primary"], weight="500", family="Geist"))
    add_icon_button(cp, 316, 18, "✕", p, size=32, label="Close channel details")
    cp.add(rect("Rule", 0, 67, 364, 1, color=p["border-subtle"]))
    for i, (label, count) in enumerate([("Overview", None), ("Members", "8"), ("Pins", "3")]):
        tx = 20 + i * 86
        cp.add(centered_text("Tab", tx, 68, 64, 40, label, size=12,
                             color=p["text-primary"] if i == 0 else p["text-tertiary"], weight="500"))
        if count:
            cp.add(text("Tab count", tx + 62, 81, 24, 14, count, size=10, color=p["text-tertiary"], family="Geist Mono"))
        if i == 0:
            cp.add(rect("Underline", tx, 106, 54, 2, color=p["accent-text"]))
    cp.add(rect("Tab rule", 0, 107, 364, 1, color=p["border-subtle"]))
    cp.add(text("Topic label", 20, 128, 200, 16, "TOPIC", size=11, color=p["text-secondary"], weight="600", ls=0.8))
    cp.add(text("Edit", 314, 128, 30, 16, "Edit", size=11.5, color=p["accent-text"], weight="500", align="right"))
    cp.add(text("Topic copy", 20, 152, 324, 42,
                "Design system, critique, and interface craft. Tokens, components and the weekly polish pass.",
                size=12.5, color=p["text-secondary"], lh=1.55))
    cp.add(text("Glance label", 20, 216, 200, 16, "AT A GLANCE", size=11, color=p["text-secondary"], weight="600", ls=0.8))
    cw2 = (364 - 40 - 12) / 2
    for i, (num, label) in enumerate([("8", "Members"), ("3", "Pinned")]):
        gx = 20 + i * (cw2 + 12)
        cp.add(frame(f"Stat {label}", gx, 240, cw2, 72, color=p["surface-0"], border=p["border-subtle"], radius=14))
        cp.add(centered_text("Number", gx + 14, 250, 80, 24, num, size=20, color=p["text-primary"], family="Geist Mono"))
        cp.add(centered_text("Glyph", gx + cw2 - 32, 250, 18, 24, "›", size=14, color=p["text-tertiary"]))
        cp.add(text("Label", gx + 14, 286, cw2 - 28, 16, label, size=11.5, color=p["text-secondary"], weight="500"))
    cp.add(text("People label", 20, 340, 200, 16, "PEOPLE", size=11, color=p["text-secondary"], weight="600", ls=0.8))
    for i, (initials, col, pres) in enumerate([("MC", "#c2255c", "online"), ("AK", "#3b5bdb", "online"),
                                                ("JB", "#0b7285", "online"), ("TL", "#d9480f", "online"),
                                                ("PN", "#6741d9", "idle")]):
        add_avatar(cp, 20 + i * 28, 364, 30, initials, col, p, presence=pres, ring=p["surface-1"])
    cp.add(text("People summary", 20, 404, 300, 16, "+3 more  ·  8 in this room", size=11.5, color=p["text-tertiary"]))
    cp.add(text("Notify label", 20, 446, 200, 16, "NOTIFICATIONS", size=11, color=p["text-secondary"], weight="600", ls=0.8))
    seg2 = frame("Notify", 20, 470, 324, 38, color=p["surface-inset"], border=p["border-subtle"], radius=10)
    for i, label in enumerate(["All messages", "Mentions only", "None"]):
        sx = 4 + i * (316 / 3)
        sw = 316 / 3
        if i == 0:
            seg2.add(rect("Selected", sx, 4, sw, 30, color=p["surface-1"], border=p["border-subtle"], radius=7))
        seg2.add(centered_text(label, sx, 4, sw, 30, label, size=11.5,
                               color=p["text-primary"] if i == 0 else p["text-secondary"], weight="500" if i == 0 else "400"))
    cp.add(seg2)
    cp.add(text("Action 1", 22, 532, 300, 30, "⌕  Search in channel                    ⌘K", size=12, color=p["text-secondary"]))
    cp.add(text("Action 2", 22, 566, 300, 30, "↪  Leave channel", size=12, color=p["danger"]))
    # voice stage master
    vs = master("Voice Stage", "Voice", 792, 1950, 700, 352, color=p["surface-0"],
                border=p["border-subtle"], radius=14, clip=True)
    vs.add(frame("Stage header", 0, 0, 700, 58, color=p["surface-1"]))
    vs.add(rect("Header rule", 0, 57, 700, 1, color=p["border-subtle"]))
    vs.add(centered_text("Glyph", 20, 16, 24, 24, "♪", size=14, color=p["accent-text"]))
    vs.add(text("Room name", 52, 13, 300, 22, "design critique", size=16, color=p["text-primary"], weight="600", family="Bricolage Grotesque"))
    vs.add(text("Sub", 52, 34, 300, 14, "Voice room · 4 connected", size=11, color=p["text-tertiary"]))
    add_badge(vs, 600, 19, "LIVE", p, tone="success", dot=True)
    people = [("MC", "#c2255c", "Maya Chen", "online", False), ("AK", "#3b5bdb", "Alex Kim", "online", True),
              ("JB", "#0b7285", "Jonas Berg", "online", False), ("SA", "#2b8a3e", "Sofia Almeida", "dnd", False)]
    for i, (initials, col, name, pres, speaking) in enumerate(people):
        px = 20 + (i % 2) * 336
        poy = 76 + (i // 2) * 106
        tile = frame(f"Participant · {name}", px, poy, 324, 92, color=p["surface-1"],
                     border=p["accent"] if speaking else p["border-subtle"], radius=12)
        tile.add(circle("Avatar backdrop", 18, 22, 44, color=col))
        tile.add(centered_text("Initials", 18, 22, 44, 44, initials, size=15, color="#FFFFFF", weight="600"))
        tile.add(text("Name", 76, 28, 180, 18, name, size=13, color=p["text-primary"], weight="500"))
        tile.add(text("Status", 76, 50, 180, 14, "Speaking…" if speaking else ("Muted" if i == 2 else "Listening"),
                      size=11, color=p["accent-text"] if speaking else p["text-tertiary"]))
        tile.add(centered_text("Mic glyph", 284, 34, 24, 24, "⊘" if i == 2 else "🎙", size=12,
                               color=p["danger"] if i == 2 else p["text-tertiary"]))
        vs.add(tile)
    # controls
    bar_x = 132.0
    for i, (glyph, label, danger) in enumerate([("🎙", "Mute", False), ("▹", "Camera", False),
                                                 ("▣", "Share", False), ("↪", "Leave", True)]):
        bx = bar_x + i * 114
        vs.add(frame(f"Control · {label}", bx, 300, 100, 34,
                     color=p["danger"] if danger else p["surface-2"], radius=10))
        vs.add(centered_text("Glyph", bx, 300, 100, 34, glyph + "  " + label, size=11.5,
                             color="#FFFFFF" if danger else p["text-primary"], weight="500"))
    # search overlay master
    so = master("Search Overlay", "Search", 792, 2350, 640, 470, color=p["surface-0"],
                border=p["border-strong"], radius=16, clip=True)
    so.add(frame("Search field", 20, 20, 600, 46, color=p["surface-inset"], border=p["accent-border"], radius=12))
    so.add(text("Search icon", 34, 33, 20, 20, "⌕", size=15, color=p["text-tertiary"]))
    so.add(text("Query", 62, 33, 400, 22, "design tokens", size=14.5, color=p["text-primary"]))
    add_kbd(so, 566, 32, "Esc", p)
    so.add(text("Scope", 20, 84, 80, 14, "SCOPE", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=0.8))
    add_segmented(so, 76, 76, p, ["All", "Messages", "Files", "People"], "All", 280)
    so.add(text("Meta", 620, 88, 0, 16, "", size=10, color=p["text-tertiary"]))
    so.add(text("Result count", 420, 88, 200, 16, "12 results · #design", size=10.5, color=p["text-tertiary"],
                family="Geist Mono", align="right"))
    results = [("MC", "#c2255c", "Maya Chen", "#design", "09:02", "I pushed the new surface scale to the preview branch — the rail is one step deeper now."),
               ("JB", "#0b7285", "Jonas Berg", "#engineering", "Yesterday · 16:20", "Measured paint at 4.1 ms with 20k rooms; no jank in the rail."),
               ("TL", "#d9480f", "Theo Lindqvist", "#design", "Yesterday · 11:04", "Can we split tokens before we freeze? `--surface-3` is doing double duty.")]
    ry2 = 132.0
    for i, (initials, col, name, room, ts, snippet) in enumerate(results):
        if i == 0:
            so.add(rect("Selected result", 12, ry2 - 6, 616, 82, color=p["surface-1"],
                        border=p["border-subtle"], radius=12))
        add_avatar(so, 24, ry2 + 4, 30, initials, col, p, presence="online", ring=p["surface-0"])
        so.add(text("Author", 64, ry2, 130, 18, name, size=12.5, color=p["text-primary"], weight="500"))
        so.add(text("Room", 148, ry2 + 1, 80, 16, room, size=11.5, color=p["accent-text"]))
        so.add(text("Time", 440, ry2 + 2, 172, 14, ts, size=9.5, color=p["text-tertiary"], family="Geist Mono", align="right"))
        so.add(text("Snippet", 64, ry2 + 22, 548, 44, snippet, size=12.5, color=p["text-secondary"], lh=1.55))
        ry2 += 88
    so.add(rect("Footer rule", 0, 416, 640, 1, color=p["border-subtle"]))
    so.add(text("Footer keys", 20, 432, 500, 18, "↑↓ navigate   ↵ open   Esc close   ⌘K search anywhere", size=10,
                color=p["text-tertiary"], family="Geist Mono"))
    # settings dialog master
    sd = master("Settings Dialog", "Settings", 0, 2870, 640, 420, color=p["surface-0"],
                border=p["border-strong"], radius=16, clip=True)
    sd.add(text("Eyebrow", 24, 25, 300, 14, "SETTINGS", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=1.1))
    sd.add(text("Title", 24, 42, 400, 28, "Appearance & workspace", size=20, color=p["text-primary"],
                weight="600", family="Bricolage Grotesque", ls=-0.3))
    add_icon_button(sd, 590, 20, "✕", p, size=30, label="Close settings")
    sd.add(text("Theme label", 24, 94, 200, 16, "PALETTE", size=10.5, color=p["text-secondary"], weight="600",
                family="Geist Mono", ls=0.8))
    pals = [("Discord", PALETTES[("discord", "dark")], True),
            ("Slack", PALETTES[("slack", "dark")], False),
            ("Linear", PALETTES[("linear", "dark")], False),
            ("Mono", PALETTES[("mono", "dark")], False)]
    for i, (name, pal, active) in enumerate(pals):
        px = 24 + i * 148
        tile = frame(f"Palette · {name}", px, 118, 136, 64, color=pal["surface-0"],
                     border=P(p, "accent-border") if active else p["border-subtle"],
                     border_w=1.5 if active else 1.0, radius=10)
        tile.add(circle("Accent dot", 12, 12, 14, color=pal["accent"]))
        tile.add(text("Palette name", 12, 36, 110, 16, name, size=11.5, color=pal["text-primary"], weight="500"))
        if active:
            tile.add(frame("Mode pill", 88, 10, 36, 18, color=pal["accent-soft"], radius=5))
            tile.add(centered_text("Mode", 88, 10, 36, 18, "DARK", size=7.5, color=pal["accent-text"], weight="600", family="Geist Mono"))
        sd.add(tile)
    sd.add(text("Mode label", 24, 198, 200, 16, "MODE", size=10.5, color=p["text-secondary"], weight="600",
                family="Geist Mono", ls=0.8))
    add_segmented(sd, 24, 220, p, ["Light", "Dark", "System"], "Dark", 264)
    sd.add(text("Density label", 330, 198, 200, 16, "DENSITY", size=10.5, color=p["text-secondary"], weight="600",
                family="Geist Mono", ls=0.8))
    add_segmented(sd, 330, 220, p, ["Compact", "Comfortable", "Roomy"], "Comfortable", 286)
    sd.add(text("Radius label", 24, 272, 200, 16, "CORNER RADIUS", size=10.5, color=p["text-secondary"], weight="600",
                family="Geist Mono", ls=0.8))
    for i, (name, preview, active) in enumerate([("Sharp", 3, False), ("Soft", 9, True), ("Round", 16, False)]):
        rx = 24 + i * 196
        sd.add(frame(f"Radius · {name}", rx, 294, 184, 48, color=p["surface-0"],
                     border=P(p, "accent-border") if active else p["border-subtle"], radius=10))
        sd.add(rect("Radius sample", rx + 14, 310, 24, 16, color=P(p, "accent-soft") if active else p["surface-2"],
                    border=P(p, "accent-text") if active else p["text-tertiary"], radius=preview))
        sd.add(centered_text("Radius name", rx + 48, 0 + 294, 120, 48, name, size=12,
                             color=p["accent-text"] if active else p["text-secondary"], weight="500"))
    sd.add(rect("Footer rule", 0, 366, 640, 1, color=p["border-subtle"]))
    add_button(sd, 468, 376, "Done", p, variant="primary", width=92)
    add_button(sd, 368, 376, "Reset", p, variant="ghost", width=88)
    # template gallery master
    tg = master("Template Gallery", "Templates", 672, 2870, 700, 250, color=p["surface-0"],
                border=p["border-subtle"], radius=14, clip=True)
    tg.add(text("Eyebrow", 24, 20, 300, 14, "TEMPLATES", size=9.5, color=p["text-tertiary"], weight="600",
                family="Geist Mono", ls=1.0))
    tg.add(text("Title", 24, 38, 400, 30, "Start from a frame", size=21, color=p["text-primary"], weight="600",
                family="Bricolage Grotesque", ls=-0.3))
    tg.add(text("Sub", 24, 70, 500, 18, "Six framed compositions of the same workspace — ready to present.", size=12, color=p["text-secondary"]))
    cards = [("Chat", "Live room with channel details", True), ("Threads", "Thread panel open beside the room", False),
             ("Voice", "Stage, tiles and call controls", False)]
    for i, (name, desc, active) in enumerate(cards):
        cx = 24 + i * 220
        card = frame(f"Template · {name}", cx, 106, 204, 118, color=p["surface-1"],
                     border=p["accent-border"] if active else p["border-subtle"], radius=12)
        card.add(rect("Mini rail", 10, 10, 16, 62, color=p["surface-inset"], radius=4))
        card.add(rect("Mini sidebar", 30, 10, 44, 62, color=p["surface-0"], radius=4))
        card.add(rect("Mini main", 78, 10, 116, 62, color=p["surface-0"], radius=4))
        card.add(rect("Mini bubble", 110, 24, 64, 12, color=p["accent"], radius=4))
        card.add(rect("Mini line", 84, 44, 46, 5, color=p["surface-2"], radius=2))
        card.add(rect("Mini line 2", 84, 54, 62, 5, color=p["surface-2"], radius=2))
        card.add(text("Name", 12, 80, 180, 18, name, size=12.5, color=p["text-primary"], weight="500"))
        card.add(text("Desc", 12, 98, 188, 14, desc, size=10, color=p["text-tertiary"]))
        tg.add(card)

    return master_nodes, comps


def build_components() -> tuple[list[Page], dict[str, dict]]:
    """One page per component family; each page stacks every theme's row of
    variants (e.g. Button shows Primary/Secondary/Subtle/Ghost/Danger for
    Discord, Slack, Linear and Mono, each in dark and light)."""
    from itertools import groupby

    families: dict[str, list[tuple[str, tuple[str, str], str, Node]]] = {}
    comps: dict[str, dict] = {}
    for pid, label, mode, *_ in THEME_META:
        theme_label = f"{label} {mode.capitalize()}"
        nodes, theme_comps = _build_component_masters(PALETTES[(pid, mode)], theme_label)
        comps.update(theme_comps)
        for nd in nodes:
            c = theme_comps[nd.component_id]
            families.setdefault(c["path"], []).append(
                (theme_label, (pid, mode), c["variant"], nd))

    pages: list[Page] = []
    lp = PALETTES[("discord", "light")]
    pad, col_gap, row_gap = 28.0, 104.0, 32.0
    for path, entries in families.items():
        pg = Page(path, PAGE_BG)
        variant_count = len(entries) // len(THEME_META)
        eyebrow = (f"04  ·  COMPONENT  ·  {variant_count} VARIANT{'S' if variant_count != 1 else ''}"
                   f"  ×  {len(THEME_META)} THEMES")
        pg.add(text("Page eyebrow", 0, 0, 900, 16, eyebrow, size=10.5, color=lp["accent-text"],
                    weight="600", family="Geist Mono", ls=1.2))
        pg.add(text("Page title", -2, 22, 900, 46, path, size=34, color=lp["text-primary"],
                    weight="600", family="Bricolage Grotesque", lh=1.2, ls=-0.8))
        y = 104.0
        for theme_label, grp in groupby(entries, key=lambda e: e[0]):
            grp = list(grp)
            p_row = PALETTES[grp[0][1]]
            x = pad
            max_h = 0.0
            for _, _, _, nd in grp:
                max_h = max(max_h, nd.height)
            row_w = pad * 2 + sum(nd.width for _, _, _, nd in grp) + col_gap * (len(grp) - 1)
            row_h = 84.0 + max_h + 28.0
            pg.add(rect(f"Backdrop · {theme_label}", 0, y, row_w, row_h,
                        color=p_row["surface-0"], border=p_row["border-subtle"], radius=18))
            pg.add(text("Theme label", pad, y + 16, row_w - pad * 2, 16, theme_label.upper(),
                        size=10.5, color=p_row["text-secondary"], weight="600",
                        family="Geist Mono", ls=1.1))
            for _, _, variant, nd in grp:
                pg.add(text("Variant label", x, y + 42, max(nd.width, 160), 16, variant,
                            size=10.5, color=p_row["text-tertiary"], weight="500",
                            family="Geist Mono", ls=0.6))
                nd.x = x
                nd.y = y + 84.0
                pg.add(nd)
                comps[nd.component_id]["page"] = pg.id
                x += nd.width + col_gap
            y += row_h + row_gap
        pages.append(pg)
    return pages, comps


# --------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------

def serialize_file(pages: list[Page], components: dict[str, dict], tokens: dict,
                   name: str) -> tuple[dict[str, str], str, str]:
    """Returns (zip entries path->text, file_id, manifest)."""
    file_id = uid()
    project_id = uid()
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%fZ")
    files: dict[str, str] = {}

    manifest = {
        "type": "penpot/export-files", "version": 1, "generatedBy": "penpot/2.18.7",
        "referer": "penpot",
        "files": [{"id": file_id, "name": name, "features": FEATURES}],
        "relations": [],
    }
    files["manifest.json"] = json.dumps(manifest, separators=(",", ":"))
    meta = {
        "features": FEATURES, "teamId": uid(), "hasMediaTrimmed": False, "name": name,
        "revn": 0, "modifiedAt": now, "vern": 0, "id": file_id, "isShared": False,
        "options": {"componentsV2": True, "baseFontSize": "16px"},
        "migrations": MIGRATIONS, "version": 67, "projectId": project_id,
        "createdAt": now,
    }
    files[f"files/{file_id}.json"] = json.dumps(meta, separators=(",", ":"))

    for index, page in enumerate(pages):
        files[f"files/{file_id}/pages/{page.id}.json"] = json.dumps(
            {"id": page.id, "name": page.name, "index": index, "background": page.background},
            separators=(",", ":"))
        root_shapes = []

        def absorb(board: Node, container: Node, ox: float, oy: float) -> None:
            """Flatten nested containers into absolute shapes under the artboard.

            Penpot's nested-frame coordinate model is subtle; keeping every
            artboard one level deep (frame > flat shapes) renders reliably.
            A container frame becomes a background rect (when filled) followed
            by its contents in paint order.
            """
            for child in container.children:
                ax, ay = ox + child.x, oy + child.y
                if child.typ == "frame":
                    if child.fills or child.strokes:
                        bg = rect(child.name, ax, ay, child.width, child.height,
                                  radius=child.radius)
                        bg.fills = copy.deepcopy(child.fills)
                        bg.strokes = copy.deepcopy(child.strokes)
                        board.children.append(bg)
                    absorb(board, child, ax, ay)
                else:
                    leaf = copy.copy(child)
                    leaf.x, leaf.y = ax, ay
                    leaf.children = []
                    leaf.fills = copy.deepcopy(child.fills)
                    leaf.strokes = copy.deepcopy(child.strokes)
                    board.children.append(leaf)

        flat_tops: list[Node] = []
        for top in page.top:
            if top.typ != "frame":
                flat_tops.append(top)
                continue
            board = frame(top.name, top.x, top.y, top.width, top.height, radius=top.radius,
                          clip=top.clip)
            board.id = top.id
            board.fills = copy.deepcopy(top.fills)
            board.strokes = copy.deepcopy(top.strokes)
            board.component_id = top.component_id
            board.extra = copy.deepcopy(top.extra)
            # Penpot stores shape geometry in page-absolute coordinates, so
            # children of an artboard offset from the page origin shift by
            # the artboard position as well.
            absorb(board, top, top.x, top.y)
            flat_tops.append(board)

        for top in flat_tops:
            root_shapes.append(top.id)
            data = top.to_dict(parent_id=ZERO, page_id=page.id,
                               frame_id=top.id if top.typ == "frame" else ZERO)
            files[f"files/{file_id}/pages/{page.id}/{top.id}.json"] = json.dumps(data, separators=(",", ":"))
            for child in top.children:
                data = child.to_dict(parent_id=top.id, page_id=page.id, frame_id=top.id)
                files[f"files/{file_id}/pages/{page.id}/{child.id}.json"] = json.dumps(data, separators=(",", ":"))
        root = frame("Root Frame", 0, 0, 0.01, 0.01, color="#FFFFFF")
        root.id = ZERO
        root.children = []
        root_dict = root.to_dict(parent_id=ZERO, page_id=page.id, frame_id=ZERO)
        root_dict["shapes"] = root_shapes
        files[f"files/{file_id}/pages/{page.id}/{ZERO}.json"] = json.dumps(root_dict, separators=(",", ":"))

    for comp_id, comp in components.items():
        entry = {
            "id": comp_id, "name": comp["name"], "path": comp["path"],
            "mainInstanceId": comp["main"], "mainInstancePage": comp["page"],
            "modifiedAt": now, "objects": {},
        }
        files[f"files/{file_id}/components/{comp_id}.json"] = json.dumps(entry, separators=(",", ":"))

    files[f"files/{file_id}/tokens.json"] = json.dumps(flatten_tokens(tokens), separators=(",", ":"))
    return files, file_id, manifest


def write_penpot(path: Path, pages: list[Page], components: dict[str, dict], tokens: dict,
                 name: str) -> None:
    files, _fid, _manifest = serialize_file(pages, components, tokens, name)
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for entry, payload in files.items():
            z.writestr(entry, payload)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(Path(__file__).with_name("chat-design-system.penpot")))
    args = ap.parse_args()
    tokens = build_tokens()
    component_pages, comps = build_components()

    # Penpot 2.20 has no collapsible page folders; an empty page named "---"
    # renders as a horizontal separator in the Pages panel. Use separators
    # between the four main areas.
    def separator() -> Page:
        return Page("---", PAGE_BG)

    pages: list[Page] = [build_foundations(THEME_META), separator(), *build_design_lab(),
                         separator(), build_workspace(), separator(), *component_pages]
    write_penpot(Path(args.out), pages, comps, tokens, "Chat Design System")
    print(f"wrote {args.out} ({Path(args.out).stat().st_size / 1024:.1f} KB, "
          f"{len(pages)} pages, {len(comps)} components)")


if __name__ == "__main__":
    main()
