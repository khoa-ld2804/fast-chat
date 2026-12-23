"""Generate the FigCraft-native Notebook component library (script -> .figcraft).

Reads design/component-manifest.json when present; otherwise uses the 46-family
CATALOG in clients/rune/crates/chat-ui/src/kit/mod.rs.

Outputs a figcraft-cli `run` script; build_library.sh executes it with --in/--out.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent  # design/figcraft
REPO = HERE.parent.parent                      # repo root
WORK = HERE / ".work"
WORK.mkdir(parents=True, exist_ok=True)
ROOT = WORK
OUT_DIR = HERE

# Notebook light token values (from the Penpot-imported native variables)
TOK = {
    "accent": "#41634b", "accent-hover": "#35533d", "accent-soft": "#e4ece4",
    "accent-border": "#5e7c6a", "accent-text": "#365a42", "accent-2": "#b93e30",
    "border-subtle": "#c6bcab", "border-strong": "#6b6459",
    "surface-0": "#f6f1e7", "surface-1": "#fcfaf4", "surface-2": "#ede6d8",
    "surface-3": "#e2d9c8", "surface-inset": "#eae3d4",
    "text-primary": "#2a2722", "text-secondary": "#453f37", "text-tertiary": "#5c554b",
    "text-on-accent": "#fcfbf6",
    "success": "#236b4a", "success-soft": "#d8ebdd",
    "warning": "#6b4c00", "warning-soft": "#f5e5a4",
    "danger": "#b3342b", "danger-solid": "#b3342b", "danger-fg": "#fff9f5",
    "danger-soft": "#f7dad4", "focus-ring": "#42654e",
    "bubble-mine-bg": "#4f755b", "bubble-mine-fg": "#fcfbf6", "bubble-mine-text": "#fcfbf6",
    "bubble-other-bg": "#ede6d8", "bubble-other-fg": "#2a2722", "bubble-other-text": "#2a2722",
}
WHITE = "#ffffff"
INK = "#24221f"

# ---------------------------------------------------------------- item DSL
def R(x, y, w, h, fill=None, stroke=None, radius=8, dash=None, sw=1):
    return dict(k="r", x=x, y=y, w=w, h=h, fill=fill, stroke=stroke, radius=radius, dash=dash, sw=sw)

def E(x, y, w, h, fill=None, stroke=None, sw=1, dash=None):
    return dict(k="e", x=x, y=y, w=w, h=h, fill=fill, stroke=stroke, sw=sw, dash=dash)

def T(x, y, txt, size=12, color="text-primary", weight=500, font="Geist",
      align=None, w=None, ls=None, case=None, italic=False):
    return dict(k="t", x=x, y=y, txt=txt, size=size, color=color, weight=weight,
                font=font, align=align, w=w, ls=ls, case=case, italic=italic)

def V(props, w, h, items):
    return dict(props=props, w=w, h=h, items=items)

# ---------------------------------------------------------------- components
def defs():
    out = []
    def add(name, module, variants):
        out.append(dict(name=name, module=module, variants=variants))

    # 1 Button
    add("Button", "controls", [
        V({"Tone": "Primary", "Size": "Medium"}, 128, 38, [T(0, 10, "Save changes", 13, "text-on-accent", 600, align="center", w=128)]),
        V({"Tone": "Secondary", "Size": "Medium"}, 118, 38, [T(0, 10, "Members", 13, "text-primary", 600, align="center", w=118)]),
        V({"Tone": "Subtle", "Size": "Medium"}, 118, 38, [T(0, 10, "Create note", 13, "accent-text", 600, align="center", w=118)]),
        V({"Tone": "Ghost", "Size": "Medium"}, 96, 38, [T(0, 10, "Cancel", 13, "text-secondary", 500, align="center", w=96)]),
        V({"Tone": "Danger", "Size": "Medium"}, 118, 38, [T(0, 10, "Leave space", 13, "danger-fg", 600, align="center", w=118)]),
        V({"Tone": "Primary", "Size": "Small"}, 86, 28, [T(0, 6, "Save", 11, "text-on-accent", 600, align="center", w=86)]),
        V({"Tone": "Primary", "Size": "Large"}, 146, 46, [T(0, 13, "Save changes", 14.5, "text-on-accent", 600, align="center", w=146)]),
    ])
    # 2 IconButton
    add("IconButton", "controls", [
        V({"Variant": "Ghost"}, 36, 36, [T(0, 6, "+", 20, "text-secondary", 500, align="center", w=36)]),
        V({"Variant": "Active"}, 36, 36, [T(0, 6, "＋", 18, "accent-text", 600, align="center", w=36)]),
        V({"Variant": "Danger"}, 36, 36, [T(0, 6, "×", 18, "danger", 600, align="center", w=36)]),
    ])
    # 3 Switch
    sw_items = lambda track, knob, kx: [R(0, 0, 40, 22, track, None, 999), E(kx, 3, 16, 16, knob)]
    add("Switch", "controls", [
        V({"State": "On"}, 40, 22, sw_items("accent", "surface-1", 21)),
        V({"State": "Off"}, 40, 22, sw_items("surface-3", "surface-1", 3)),
        V({"State": "Disabled"}, 40, 22, [R(0, 0, 40, 22, "surface-2", "border-subtle", 999), E(3, 3, 16, 16, "surface-3")]),
    ])
    # 4 Checkbox
    add("Checkbox", "controls", [
        V({"State": "Checked"}, 16, 16, [T(0, 2, "✓", 10, "text-on-accent", 700, align="center", w=16)]),
        V({"State": "Unchecked"}, 16, 16, []),
        V({"State": "Indeterminate"}, 16, 16, [R(4, 7, 8, 2, "text-on-accent", None, 1)]),
    ])
    # 5 Kbd
    add("Kbd", "controls", [
        V({"Variant": "Keycap"}, 26, 22, [T(0, 4, "K", 10, "text-secondary", 500, "Geist Mono", align="center", w=26)]),
        V({"Variant": "Combo"}, 54, 22, [T(0, 4, "⌘ K", 10, "text-secondary", 500, "Geist Mono", align="center", w=54)]),
    ])
    # 6 Badge
    badge_fill = {"Neutral": ("surface-2", "text-secondary"), "Accent": ("accent-soft", "accent-text"),
                  "Success": ("success-soft", "success"), "Warning": ("warning-soft", "warning"),
                  "Danger": ("danger-soft", "danger")}
    bvars = []
    for tone, (bg, fg) in badge_fill.items():
        bvars.append(V({"Tone": tone, "Style": "Soft"}, 66, 22, [T(0, 4, tone, 10.5, fg, 600, align="center", w=66)]))
    bvars.append(V({"Tone": "Accent", "Style": "Solid"}, 66, 22, [T(0, 4, "Accent", 10.5, "text-on-accent", 600, align="center", w=66)]))
    bvars.append(V({"Tone": "Neutral", "Style": "Dot"}, 72, 22, [E(10, 8, 6, 6, "text-tertiary"), T(22, 4, "Neutral", 10.5, "text-secondary", 600)]))
    bvars.append(V({"Tone": "Success", "Style": "Dot"}, 72, 22, [E(10, 8, 6, 6, "success"), T(22, 4, "Online", 10.5, "text-secondary", 600)]))
    add("Badge", "controls", bvars)
    # 7 CountBadge
    add("CountBadge", "controls", [
        V({"Variant": "Accent"}, 24, 18, [T(0, 3, "3", 10, "text-on-accent", 700, align="center", w=24)]),
        V({"Variant": "Muted"}, 30, 18, [T(0, 3, "9+", 10, "text-secondary", 600, align="center", w=30)]),
    ])
    # 8 Tabs
    add("Tabs", "controls", [
        V({"State": "Active"}, 128, 36, [T(0, 9, "General", 13, "text-primary", 600, align="center", w=128)]),
        V({"State": "Inactive"}, 128, 36, [T(0, 9, "Members", 13, "text-secondary", 500, align="center", w=128)]),
        V({"State": "WithCount"}, 128, 36, [T(0, 9, "Design", 13, "text-secondary", 500, align="center", w=128), R(84, 8, 26, 18, "accent-soft", None, 999), T(84, 11, "12", 10, "accent-text", 600, "Geist Mono", align="center", w=26)]),
    ])
    # 9 SegmentedControl
    add("SegmentedControl", "controls", [
        V({"State": "Selected"}, 86, 28, [R(2, 2, 82, 24, "accent-soft", "accent-border", 7), T(0, 7, "Design", 11.5, "accent-text", 600, align="center", w=86)]),
        V({"State": "Unselected"}, 86, 28, [T(0, 7, "General", 11.5, "text-secondary", 500, align="center", w=86)]),
    ])
    # 10 Dropdown
    add("Dropdown", "controls", [
        V({"Variant": "Default"}, 248, 34, [T(14, 8, "Edit message", 12.5, "text-secondary", 500), T(160, 9, "E", 10, "text-tertiary", 500, "Geist Mono", align="right", w=74)]),
        V({"Variant": "Highlight"}, 248, 34, [T(14, 8, "Reply in thread", 12.5, "accent-text", 600), T(160, 9, "T", 10, "accent-text", 500, "Geist Mono", align="right", w=74)]),
        V({"Variant": "Danger"}, 248, 34, [T(14, 8, "Delete message", 12.5, "danger", 600), T(160, 9, "⌫", 10, "danger", 500, "Geist Mono", align="right", w=74)]),
    ])
    # 11 Spinner
    add("Spinner", "controls", [
        V({"Size": "Small"}, 18, 18, [E(1, 1, 16, 16, None, "border-subtle", 2), E(13, 2, 4, 4, "accent")]),
        V({"Size": "Medium"}, 28, 28, [E(1, 1, 26, 26, None, "border-subtle", 2.5), E(20, 3, 6, 6, "accent")]),
        V({"Tone": "Accent"}, 28, 28, [E(1, 1, 26, 26, None, "accent-soft", 2.5), E(20, 3, 6, 6, "accent")]),
    ])
    # 12 Skeleton
    add("Skeleton", "controls", [
        V({"Variant": "Block"}, 180, 56, []),
        V({"Variant": "Row"}, 220, 16, []),
        V({"Variant": "Circle"}, 36, 36, []),
    ])
    # 13 ProgressBar
    add("ProgressBar", "controls", [
        V({"Tone": "Accent", "Value": "TwoThirds"}, 200, 8, [R(0, 0, 132, 8, "accent", None, 999)]),
        V({"Tone": "Success", "Value": "Full"}, 200, 8, [R(0, 0, 200, 8, "success", None, 999)]),
        V({"Tone": "Warning", "Value": "Quarter"}, 200, 8, [R(0, 0, 50, 8, "warning", None, 999)]),
    ])
    # 14 Card
    add("Card", "surfaces", [
        V({"Elevation": "Elevated", "Padding": "Medium"}, 320, 132, [T(20, 18, "Design review", 18, "text-primary", 700, "Bricolage Grotesque"), T(20, 46, "Friday, 15:00 · Notebook paper", 12.5, "text-secondary", 400), R(20, 82, 96, 28, "accent-soft", "accent-border", 8), T(20, 88, "Open notes", 11.5, "accent-text", 600, align="center", w=96)]),
        V({"Elevation": "Outlined", "Padding": "Medium"}, 320, 132, [T(20, 18, "Pinned thread", 18, "text-primary", 700, "Bricolage Grotesque"), T(20, 46, "Hand-cut borders keep edges soft.", 12.5, "text-secondary", 400), R(20, 82, 86, 28, "surface-1", "border-subtle", 8), T(20, 88, "View thread", 11.5, "text-secondary", 600, align="center", w=86)]),
        V({"Elevation": "Inset", "Padding": "Medium"}, 320, 132, [T(20, 18, "Token note", 18, "text-primary", 700, "Bricolage Grotesque"), T(20, 46, "Inset well for code and quotes.", 12.5, "text-secondary", 400)]),
        V({"Elevation": "Outlined", "Padding": "None"}, 320, 64, [T(20, 22, "No padding card", 14, "text-primary", 600)]),
        V({"Elevation": "Elevated", "Padding": "Small"}, 320, 96, [T(20, 16, "Small padding", 16, "text-primary", 700, "Bricolage Grotesque"), T(20, 42, "Tight but breathable.", 12, "text-secondary", 400)]),
    ])
    # 15 CardHeader
    add("CardHeader", "surfaces", [
        V({"Variant": "Default"}, 340, 58, [T(0, 0, "Design review", 16, "text-primary", 700, "Bricolage Grotesque"), T(0, 26, "Friday, 15:00 · 8 replies", 11.5, "text-tertiary", 400)]),
        V({"Variant": "WithAction"}, 340, 58, [T(0, 0, "Attachments", 16, "text-primary", 700, "Bricolage Grotesque"), T(0, 26, "2 files · shared this week", 11.5, "text-tertiary", 400), R(262, 4, 78, 28, "surface-1", "border-subtle", 8), T(262, 10, "View all", 11, "text-secondary", 600, align="center", w=78)]),
    ])
    # 17 Divider
    add("Divider", "surfaces", [
        V({"Variant": "Hairline"}, 260, 9, [R(0, 4, 260, 1, "border-subtle", None, 0)]),
        V({"Variant": "Labelled"}, 260, 18, [R(0, 9, 100, 1, "border-subtle", None, 0), T(110, 3, "OR", 9.5, "text-tertiary", 500, "Geist Mono", align="center", w=40, ls=0.8), R(160, 9, 100, 1, "border-subtle", None, 0)]),
        V({"Variant": "Vertical"}, 1, 64, [R(0, 0, 1, 64, "border-subtle", None, 0)]),
    ])
    # 18 EmptyState
    add("EmptyState", "surfaces", [
        V({"Size": "Medium"}, 360, 208, [R(148, 8, 64, 64, "surface-2", "border-subtle", 14, dash=[5, 4]), T(148, 26, "✉", 24, "text-tertiary", 500, align="center", w=64), T(0, 88, "No messages yet", 18, "text-primary", 700, "Bricolage Grotesque", align="center", w=360), T(40, 118, "Start a conversation or invite your team to this channel.", 12.5, "text-secondary", 400, align="center", w=280), R(129, 156, 102, 32, "accent", None, 8), T(129, 164, "Say hello", 12, "text-on-accent", 600, align="center", w=102)]),
        V({"Size": "Small"}, 300, 128, [R(122, 4, 56, 56, "surface-2", "border-subtle", 12, dash=[5, 4]), T(122, 20, "⌕", 22, "text-tertiary", 500, align="center", w=56), T(0, 72, "No results found", 15, "text-primary", 700, "Bricolage Grotesque", align="center", w=300), T(20, 98, "Try a different phrase or filter.", 11.5, "text-tertiary", 400, align="center", w=260)]),
    ])
    # 19 Callout
    callout_styles = {
        "Neutral": ("surface-2", "border-subtle", "text-primary", "text-secondary", [6, 4]),
        "Warning": ("warning-soft", "warning", "warning", "warning", None),
        "Danger": ("danger-soft", "danger", "danger", "danger", None),
        "Success": ("success-soft", "success", "success", "success", None),
    }
    cv = []
    for tone, (bg, bd, tc, bc, dash) in callout_styles.items():
        cv.append(V({"Tone": tone}, 360, 74, [T(16, 12, {"Neutral": "Notebook tip", "Warning": "Heads up", "Danger": "Couldn't load", "Success": "Saved"}[tone], 13, tc, 600), T(16, 36, {"Neutral": "Tokens follow the active light or dark mode.", "Warning": "Draft saved locally only.", "Danger": "Connection dropped before history arrived.", "Success": "Your draft is stored on this device."}[tone], 11.5, bc if tone in ("Warning", "Danger", "Success") else "text-secondary", 400)]))
    add("Callout", "surfaces", cv)
    # 20 Toast
    add("Toast", "surfaces", [
        V({"Tone": "Notice"}, 340, 46, [T(16, 13, "Version saved", 12.5, "text-primary", 600), T(232, 14, "Undo", 11.5, "accent-text", 600, "Geist Mono", align="right", w=92)]),
        V({"Tone": "Error"}, 340, 46, [T(16, 13, "Couldn't load messages", 12.5, "danger", 600), T(232, 14, "Retry", 11.5, "danger", 600, "Geist Mono", align="right", w=92)]),
        V({"Tone": "Success"}, 340, 46, [T(16, 13, "Changes saved to this browser", 12.5, "success", 600)]),
    ])
    # 21 Field
    fstyles = {
        "Default": ("surface-1", "border-subtle", 1, "text-primary", "Channel topic", "Design review", "Shown at the top of the channel"),
        "Focused": ("surface-1", "focus-ring", 2, "text-primary", "Channel topic", "Design review", "Focused: use focus-ring at 2 px"),
        "Error": ("surface-1", "danger", 1, "text-primary", "Channel topic", "design review!", "Use lowercase letters and hyphens only."),
        "Disabled": ("surface-2", "border-subtle", 1, "text-tertiary", "Channel topic", "Managed by admin", "Only admins can edit this field"),
    }
    fv = []
    for st, (bg, bd, sw, fg, lab, val, hint) in fstyles.items():
        hc = "danger" if st == "Error" else ("text-tertiary" if st != "Focused" else "accent-text")
        fv.append(V({"State": st}, 300, 82, [T(0, 0, lab, 11, "text-secondary", 600), T(0, 36, val, 12.5, fg, 500), T(0, 66, hint, 10.5, hc, 400)]))
    add("Field", "surfaces", fv)
    # 23 AttachmentCard
    add("AttachmentCard", "surfaces", [
        V({"State": "Ready"}, 300, 64, [R(14, 12, 40, 40, "accent-soft", None, 8), T(14, 23, "PNG", 10, "accent-text", 600, "Geist Mono", align="center", w=40), T(66, 14, "notebook-cover.png", 12.5, "text-primary", 600), T(66, 36, "1.2 MB · Ready", 10.5, "text-tertiary", 400)]),
        V({"State": "Pending"}, 300, 64, [R(14, 12, 40, 40, "surface-2", "border-subtle", 8), T(14, 23, "64%", 10, "text-secondary", 600, "Geist Mono", align="center", w=40), T(66, 14, "sketch-scan.pdf", 12.5, "text-primary", 600), T(66, 36, "Uploading… · 2.4 MB of 3.8 MB", 10.5, "text-tertiary", 400), R(14, 58, 180, 3, "accent", None, 999)]),
        V({"State": "Failed"}, 300, 64, [R(14, 12, 40, 40, "danger-soft", None, 8), T(14, 23, "PDF", 10, "danger", 600, "Geist Mono", align="center", w=40), T(66, 14, "sketch-scan.pdf", 12.5, "text-primary", 600), T(66, 36, "Upload failed · retry available", 10.5, "danger", 400)]),
    ])
    # 25 PresenceDot
    add("PresenceDot", "data", [
        V({"State": "Online"}, 12, 12, []),
        V({"State": "Away"}, 12, 12, []),
        V({"State": "Busy"}, 12, 12, []),
        V({"State": "Offline"}, 12, 12, []),
    ])
    # 26 Avatar
    av = []
    for name, d, fs in [("Small", 28, 10.5), ("Medium", 36, 12), ("Large", 48, 15), ("XLarge", 64, 20)]:
        av.append(V({"Size": name}, d, d, [T(0, (d - fs * 1.3) / 2, "SA", fs, "accent-text", 700, align="center", w=d)]))
    add("Avatar", "data", av)
    # 27 AvatarStack
    add("AvatarStack", "data", [
        V({"Count": "Three"}, 116, 36, [E(48, 4, 28, 28, "accent-soft", "surface-0", 2), E(24, 4, 28, 28, "surface-3", "surface-0", 2), E(0, 4, 28, 28, "accent-soft", "surface-0", 2), T(0, 11, "SA", 10, "accent-text", 700, align="center", w=28), T(24, 11, "MK", 10, "text-primary", 700, align="center", w=28), T(48, 11, "JP", 10, "accent-text", 700, align="center", w=28), R(84, 8, 32, 22, "surface-2", "border-subtle", 999), T(84, 12, "+3", 10, "text-secondary", 600, "Geist Mono", align="center", w=32)]),
        V({"Count": "Four"}, 144, 36, [E(72, 4, 28, 28, "success-soft", "surface-0", 2), E(48, 4, 28, 28, "accent-soft", "surface-0", 2), E(24, 4, 28, 28, "surface-3", "surface-0", 2), E(0, 4, 28, 28, "accent-soft", "surface-0", 2), T(0, 11, "SA", 10, "accent-text", 700, align="center", w=28), T(24, 11, "MK", 10, "text-primary", 700, align="center", w=28), T(48, 11, "JP", 10, "accent-text", 700, align="center", w=28), T(72, 11, "AL", 10, "success", 700, align="center", w=28)]),
    ])
    # 28 RoomRow
    add("RoomRow", "data", [
        V({"State": "Active"}, 280, 40, [T(12, 9, "#", 16, "accent-text", 600, "Bricolage Grotesque"), T(34, 11, "design", 13, "accent-text", 700), R(240, 10, 28, 20, "accent-soft", "accent-border", 6), T(240, 14, "3", 10, "accent-text", 600, "Geist Mono", align="center", w=28)]),
        V({"State": "Unread"}, 280, 40, [T(12, 9, "#", 16, "text-tertiary", 600, "Bricolage Grotesque"), T(34, 11, "general", 13, "text-primary", 700), R(244, 10, 24, 20, "accent", None, 6), T(244, 14, "5", 10, "text-on-accent", 700, "Geist Mono", align="center", w=24)]),
        V({"State": "Muted"}, 280, 40, [T(12, 9, "#", 16, "text-tertiary", 600, "Bricolage Grotesque"), T(34, 11, "releases", 13, "text-tertiary", 500), T(240, 11, "muted", 9.5, "text-tertiary", 500, "Geist Mono", align="right", w=30)]),
    ])
    # 29 NavItem
    add("NavItem", "data", [
        V({"State": "Active"}, 200, 36, [T(14, 9, "◇  Chat", 12.5, "accent-text", 600)]),
        V({"State": "Inactive"}, 200, 36, [T(14, 9, "◇  Projects", 12.5, "text-secondary", 500)]),
    ])
    # 30 RailItem
    add("RailItem", "data", [
        V({"State": "Active"}, 44, 44, [T(0, 12, "FC", 13, "text-on-accent", 700, "Bricolage Grotesque", align="center", w=44)]),
        V({"State": "Inactive"}, 44, 44, [T(0, 12, "FC", 13, "text-secondary", 700, "Bricolage Grotesque", align="center", w=44)]),
    ])
    # 31 UserRow
    add("UserRow", "data", [
        V({"State": "Online"}, 260, 52, [E(0, 8, 36, 36, "accent-soft", "accent-border", 1.5), T(0, 18, "SA", 12, "accent-text", 700, align="center", w=36), T(48, 8, "Sofia Almeida", 13, "text-primary", 600), T(48, 28, "Online · Studio", 10.5, "text-tertiary", 400), E(224, 12, 10, 10, "success")]),
        V({"State": "Away"}, 260, 52, [E(0, 8, 36, 36, "warning-soft", None), T(0, 18, "MK", 12, "warning", 700, align="center", w=36), T(48, 8, "Maya Kapoor", 13, "text-primary", 600), T(48, 28, "Away · 12m", 10.5, "text-tertiary", 400), E(224, 12, 10, 10, "warning")]),
        V({"State": "Offline"}, 260, 52, [E(0, 8, 36, 36, "surface-3", "border-subtle", 1.5), T(0, 18, "JP", 12, "text-tertiary", 700, align="center", w=36), T(48, 8, "Jonas Park", 13, "text-secondary", 600), T(48, 28, "Offline", 10.5, "text-tertiary", 400), E(224, 12, 10, 10, "border-strong")]),
    ])
    # 32 SearchField
    add("SearchField", "data", [
        V({"Variant": "Default"}, 280, 36, [T(14, 10, "⌕  Search messages, people, files", 11.5, "text-tertiary", 400), R(238, 8, 34, 20, "surface-2", "border-subtle", 5), T(238, 11, "⌘K", 9.5, "text-tertiary", 500, "Geist Mono", align="center", w=34)]),
        V({"Variant": "Filled"}, 280, 36, [T(14, 10, "⌕  notebook", 11.5, "text-primary", 500), T(254, 12, "×", 13, "text-tertiary", 500, align="center", w=16)]),
    ])
    # 33 LabelChip
    add("LabelChip", "data", [
        V({"Variant": "Default"}, 86, 26, [T(0, 6, "# design", 11, "text-secondary", 500, align="center", w=86)]),
        V({"Variant": "Selected"}, 86, 26, [T(0, 6, "✓ v2.1", 11, "accent-text", 600, align="center", w=86)]),
        V({"Variant": "Warning"}, 86, 26, [T(0, 6, "! draft", 11, "warning", 600, align="center", w=86)]),
    ])
    # 34 PriorityBadge
    add("PriorityBadge", "data", [
        V({"Priority": "Low"}, 52, 20, [T(0, 4, "Low", 10, "text-secondary", 600, align="center", w=52)]),
        V({"Priority": "Medium"}, 64, 20, [T(0, 4, "Medium", 10, "accent-text", 600, align="center", w=64)]),
        V({"Priority": "High"}, 56, 20, [T(0, 4, "High", 10, "warning", 600, align="center", w=56)]),
        V({"Priority": "Urgent"}, 64, 20, [T(0, 4, "Urgent", 10, "danger", 700, align="center", w=64)]),
    ])

    # 35 MessageBubble
    add("MessageBubble", "chat", [
        V({"Kind": "Mine"}, 300, 96, [T(14, 12, "Notebook pass is up. Hand-cut cards and dashed bubbles.", 12, "bubble-mine-text", 500, w=196), T(14, 62, "22:18 · Edited", 9.5, "bubble-mine-text", 400, "Geist Mono", ls=0.4), T(226, 62, "✓✓ Delivered", 9.5, "bubble-mine-text", 500, "Geist Mono", align="right", w=60)]),
        V({"Kind": "Other"}, 300, 104, [T(14, 10, "Sofia Almeida", 11, "accent-text", 600), T(14, 30, "Remember: design review on Friday at 15:00. Tokens are mapped in chat-ui theme with AA contrast checks.", 12, "bubble-other-text", 400, w=236), T(14, 80, "22:14", 9.5, "text-tertiary", 400, "Geist Mono")]),
        V({"Kind": "Compact"}, 236, 56, [T(12, 12, "Pinned the review notes 📌", 11.5, "bubble-other-text", 500, w=186), T(12, 34, "22:15 · 2 reactions", 9.5, "text-tertiary", 400, "Geist Mono")]),
        V({"Kind": "Deleted"}, 236, 46, [T(0, 14, "Message deleted", 11, "text-tertiary", 400, "Geist", align="center", w=236, italic=True)]),
    ])
    # 36 Composer
    add("Composer", "chat", [
        V({"Variant": "Default"}, 520, 96, [T(18, 16, "Message #general", 12.5, "text-tertiary", 400), T(18, 62, "Enter to send · Shift+Enter newline", 10, "text-tertiary", 400), R(438, 50, 66, 32, "accent", None, 9), T(438, 59, "Send →", 11.5, "text-on-accent", 600, align="center", w=66)]),
        V({"Variant": "Reply"}, 520, 128, [T(18, 14, "↩ Replying to Sofia Almeida", 11, "accent-text", 600), T(18, 40, "Bringing the Notebook light pass — sage ink and dotted paper.", 12.5, "text-primary", 400, w=470), T(18, 96, "Enter to send", 10, "text-tertiary", 400), R(438, 84, 66, 32, "accent", None, 9), T(438, 93, "Send →", 11.5, "text-on-accent", 600, align="center", w=66)]),
    ])
    # 37 ChatHeader
    add("ChatHeader", "chat", [
        V({"Variant": "Channel"}, 520, 60, [R(16, 12, 36, 36, "accent-soft", None, 9), T(16, 18, "#", 20, "accent-text", 600, "Bricolage Grotesque", align="center", w=36), T(64, 8, "design", 20, "text-primary", 700, "Bricolage Grotesque"), T(64, 36, "Design critique & hand-cut UI notes", 11, "text-tertiary", 400)]),
        V({"Variant": "Direct"}, 520, 60, [E(16, 12, 36, 36, "accent-soft", "accent-border", 1.5), T(16, 22, "SA", 12, "accent-text", 700, align="center", w=36), T(64, 8, "Sofia Almeida", 18, "text-primary", 700, "Bricolage Grotesque"), T(64, 34, "Online · replies in ~2m", 11, "text-tertiary", 400), E(476, 16, 8, 8, "success")]),
    ])
    # 38 DayDivider
    add("DayDivider", "chat", [
        V({"Variant": "Line"}, 320, 20, [R(0, 10, 112, 1, "border-subtle", None, 0), T(120, 3, "TODAY", 9.5, "text-tertiary", 500, "Geist Mono", align="center", w=80, ls=1), R(208, 10, 112, 1, "border-subtle", None, 0)]),
        V({"Variant": "Plain"}, 120, 20, [T(0, 3, "YESTERDAY", 9.5, "text-tertiary", 500, "Geist Mono", ls=1)]),
    ])
    # 39 TypingIndicator
    add("TypingIndicator", "chat", [
        V({"Variant": "Default"}, 180, 24, [E(0, 8, 6, 6, "accent-soft", "accent-border", 1), E(10, 8, 6, 6, "accent-soft", "accent-border", 1), E(20, 8, 6, 6, "accent", None), T(36, 4, "Maya is typing…", 11.5, "text-tertiary", 400)]),
    ])
    # 40 PageHeader
    add("PageHeader", "layout", [
        V({"Variant": "WithActions"}, 640, 72, [T(0, 0, "Projects", 28, "text-primary", 700, "Bricolage Grotesque"), T(0, 40, "Everything your team is building, in one place.", 12.5, "text-secondary", 400), R(518, 8, 122, 34, "accent", None, 9), T(518, 17, "+ New project", 12, "text-on-accent", 600, align="center", w=122)]),
        V({"Variant": "Simple"}, 640, 56, [T(0, 0, "Design", 26, "text-primary", 700, "Bricolage Grotesque"), T(0, 34, "Tokens, masters and states", 12, "text-tertiary", 400)]),
    ])
    # 41 DialogPanel
    add("DialogPanel", "layout", [
        V({"Size": "Medium"}, 480, 240, [T(28, 26, "Leave design-review?", 24, "text-primary", 700, "Bricolage Grotesque"), T(28, 68, "You will stop receiving notifications and new posts from this forum. Your replies stay visible.", 12.5, "text-secondary", 400, w=420), R(28, 132, 424, 1, "border-subtle", None, 0), R(286, 176, 76, 36, "surface-1", "border-subtle", 8), T(286, 186, "Cancel", 12, "text-primary", 600, align="center", w=76), R(374, 176, 78, 36, "danger-solid", None, 8), T(374, 186, "Leave", 12, "danger-fg", 600, align="center", w=78)]),
        V({"Size": "Large"}, 640, 272, [T(32, 28, "Transfer ownership", 26, "text-primary", 700, "Bricolage Grotesque"), T(32, 72, "Choose a member to become the new owner of this workspace. You will keep admin access.", 13, "text-secondary", 400, w=570), R(32, 126, 576, 48, "surface-2", "border-subtle", 10), T(48, 142, "Sofia Almeida · sofia@fast.chat", 12.5, "text-primary", 500), R(32, 150, 1, 1, "border-subtle", None, 0), R(414, 208, 84, 36, "surface-1", "border-subtle", 8), T(414, 218, "Cancel", 12, "text-primary", 600, align="center", w=84), R(510, 208, 98, 36, "accent", None, 8), T(510, 218, "Transfer", 12, "text-on-accent", 600, align="center", w=98)]),
    ])
    # 42 OverlayPanel
    add("OverlayPanel", "layout", [
        V({"Size": "Medium"}, 480, 260, [T(24, 22, "Search", 22, "text-primary", 700, "Bricolage Grotesque"), R(24, 62, 432, 36, "surface-2", "accent-border", 8), T(38, 72, "⌕  design review", 12, "text-primary", 500), T(24, 116, "Jump to", 10, "text-tertiary", 600, "Geist Mono", ls=0.8, case="upper"), T(24, 142, "#  design", 12.5, "accent-text", 600), T(24, 170, "Thread · Design review notes", 12.5, "text-secondary", 500), T(24, 198, "File · Notebook pass.pdf", 12.5, "text-secondary", 500)]),
        V({"Size": "Small"}, 360, 184, [T(20, 18, "Quick actions", 20, "text-primary", 700, "Bricolage Grotesque"), T(20, 58, "Edit message", 12.5, "text-secondary", 500), T(20, 86, "Reply in thread", 12.5, "accent-text", 600), T(20, 114, "Copy link", 12.5, "text-secondary", 500), T(20, 142, "Delete message", 12.5, "danger", 600)]),
    ])
    # 43 SearchResultRow
    add("SearchResultRow", "layout", [
        V({"State": "Active"}, 420, 60, [R(12, 12, 36, 36, "accent-soft", None, 8), T(12, 21, "#", 16, "accent-text", 600, "Bricolage Grotesque", align="center", w=36), T(60, 10, "design", 13, "text-primary", 600), T(60, 30, "Design critique & hand-cut UI notes · 3 members online", 10.5, "text-tertiary", 400)]),
        V({"State": "Inactive"}, 420, 60, [R(12, 12, 36, 36, "surface-2", "border-subtle", 8), T(12, 21, "#", 16, "text-tertiary", 600, "Bricolage Grotesque", align="center", w=36), T(60, 10, "releases", 13, "text-secondary", 500), T(60, 30, "Ship notes, changelogs and rollout checks", 10.5, "text-tertiary", 400)]),
    ])
    # 44 SettingsSection
    add("SettingsSection", "layout", [
        V({"Rows": "Two"}, 460, 152, [T(0, 0, "APPEARANCE", 10, "accent-text", 600, "Geist Mono", ls=1), T(20, 42, "Theme", 13, "text-primary", 600), T(20, 62, "Notebook · Light & Dark", 11, "text-tertiary", 400), R(52, 82, 388, 1, "border-subtle", None, 0), T(20, 96, "Message density", 13, "text-primary", 600), T(20, 116, "Comfortable spacing", 11, "text-tertiary", 400), R(394, 98, 46, 26, "accent", None, 999), E(417, 101, 20, 20, "surface-1")]),
        V({"Rows": "One"}, 460, 96, [T(0, 0, "APPEARANCE", 10, "accent-text", 600, "Geist Mono", ls=1), T(20, 42, "Theme", 13, "text-primary", 600), T(20, 62, "Follow system", 11, "text-tertiary", 400), R(394, 44, 46, 26, "surface-3", None, 999), E(397, 47, 20, 20, "surface-1")]),
    ])
    # 45 SettingsRow
    add("SettingsRow", "layout", [
        V({"State": "Default"}, 420, 60, [T(0, 4, "Show typing indicators", 13, "text-primary", 600), T(0, 26, "See when others are replying", 11, "text-tertiary", 400), R(374, 16, 46, 26, "accent", None, 999), E(397, 19, 20, 20, "surface-1")]),
        V({"State": "Danger"}, 420, 60, [T(0, 4, "Leave workspace", 13, "danger", 600), T(0, 26, "You will need an invite to return", 11, "text-tertiary", 400), R(350, 16, 70, 28, "danger-soft", "danger", 8), T(350, 22, "Leave", 11, "danger", 600, align="center", w=70)]),
    ])
    # ---- canonical composites + web primitives added from design/component-manifest.json (C4/C7, 9)
    # 43 Comment
    add("Comment", "composite", [
        V({"State": "Open"}, 360, 112, [R(12, 12, 28, 28, "accent-soft", None, 999), T(12, 18, "SA", 10, "accent-text", 700, align="center", w=28), T(48, 10, "Sofia Almeida", 11.5, "text-primary", 600), T(48, 27, "2m ago · edited", 9, "text-tertiary", 400, "Geist Mono"), T(48, 46, "Keep hand-cut radii on surfaces; flatten rows to 7px smooth.", 11.5, "text-secondary", 400, w=296), T(48, 84, "Reply   ·   Resolve   ·   React", 9.5, "accent-text", 500, "Geist Mono")]),
        V({"State": "Resolved"}, 360, 112, [R(12, 12, 28, 28, "success-soft", None, 999), T(12, 18, "MC", 10, "success", 700, align="center", w=28), T(48, 10, "Maya Chen", 11.5, "text-primary", 600), T(48, 27, "1h ago · best answer", 9, "success", 500, "Geist Mono"), T(48, 46, "Agree. Sidebar rows already use tight corners.", 11.5, "text-secondary", 400, w=296), R(48, 82, 70, 18, "success-soft", None, 999), T(48, 85, "Resolved", 9, "success", 600, "Geist Mono", align="center", w=70)]),
        V({"State": "Author"}, 360, 112, [R(12, 12, 28, 28, "accent", None, 999), T(12, 18, "AK", 10, "text-on-accent", 700, align="center", w=28), T(48, 10, "Alex Kim · Author", 11.5, "text-primary", 600), T(48, 27, "3m ago", 9, "text-tertiary", 400, "Geist Mono"), T(48, 46, "Pushed the token table to the shared docs.", 11.5, "text-secondary", 400, w=296), T(48, 84, "Reply   ·   React", 9.5, "accent-text", 500, "Geist Mono")]),
        V({"State": "Actions"}, 360, 112, [R(12, 12, 28, 28, "surface-2", "border-subtle", 999), T(12, 18, "JP", 10, "text-secondary", 700, align="center", w=28), T(48, 10, "Jonas Park", 11.5, "text-primary", 600), T(48, 27, "3h ago", 9, "text-tertiary", 400, "Geist Mono"), T(48, 46, "Waiting on the parity manifest to land.", 11.5, "text-secondary", 400, w=296), T(48, 84, "Edit   ·   Delete   ·   Copy link", 9.5, "text-tertiary", 500, "Geist Mono")]),
    ])
    # 44 DocTreeRow
    add("DocTreeRow", "composite", [
        V({"State": "Active", "Depth": "Root"}, 270, 34, [R(0, 3, 270, 28, "accent-soft", "accent-border", 8), T(10, 8, "▤  Notebook pass", 11.5, "accent-text", 600)]),
        V({"State": "Active", "Depth": "Nested"}, 270, 34, [R(0, 3, 270, 28, "accent-soft", "accent-border", 8), T(28, 8, "Tokens · Colour", 11, "accent-text", 600)]),
        V({"State": "Inactive", "Depth": "Root"}, 270, 34, [T(10, 8, "▤  Studio handbook", 11.5, "text-secondary", 500)]),
        V({"State": "Inactive", "Depth": "Nested"}, 270, 34, [T(28, 8, "Release notes", 11, "text-secondary", 400), R(222, 10, 36, 16, "surface-2", "border-subtle", 999), T(222, 12, "12", 8.5, "text-tertiary", 500, "Geist Mono", align="center", w=36)]),
    ])
    # 45 ForumPostCard
    add("ForumPostCard", "composite", [
        V({"State": "Open"}, 420, 138, [R(12, 12, 30, 30, "accent-soft", None, 999), T(12, 20, "SA", 10, "accent-text", 700, "Geist Mono", align="center", w=30), T(50, 10, "Sofia Almeida · Design · 2h ago", 9.5, "text-tertiary", 500, "Geist Mono"), T(50, 28, "How should Notebook handle hand-cut radii in dense lists?", 14, "text-primary", 700, "Bricolage Grotesque", w=350), T(12, 70, "Spacing gets noisy when every card keeps its asymmetric corner.", 11, "text-secondary", 400, w=300), R(12, 98, 62, 20, "surface-2", "border-subtle", 999), T(12, 102, "design", 9.5, "text-secondary", 500, "Geist Mono", align="center", w=62), T(342, 72, "32", 18, "text-primary", 700, "Bricolage Grotesque", align="center", w=28), T(342, 94, "VOTES", 7.5, "text-tertiary", 600, "Geist Mono", align="center", w=28), T(378, 72, "9", 18, "accent-text", 700, "Bricolage Grotesque", align="center", w=28), T(378, 94, "REPLIES", 7.5, "text-tertiary", 600, "Geist Mono", align="center", w=28)]),
        V({"State": "Pinned"}, 420, 138, [R(12, 12, 30, 30, "accent-soft", None, 999), T(12, 20, "MC", 10, "accent-text", 700, "Geist Mono", align="center", w=30), T(50, 10, "Maya Chen · Announce · 12m ago", 9.5, "text-tertiary", 500, "Geist Mono"), R(362, 10, 46, 18, "accent", None, 999), T(362, 13, "Pinned", 8.5, "text-on-accent", 600, "Geist Mono", align="center", w=46), T(50, 28, "Show & tell: Notebook dashboard with dotted paper grid", 14, "text-primary", 700, "Bricolage Grotesque", w=350), T(12, 70, "Sharing the first pass of the workspace overview with tokens mapped.", 11, "text-secondary", 400, w=300), T(342, 72, "48", 18, "text-primary", 700, "Bricolage Grotesque", align="center", w=28), T(378, 72, "14", 18, "accent-text", 700, "Bricolage Grotesque", align="center", w=28)]),
        V({"State": "Resolved"}, 420, 138, [R(12, 12, 30, 30, "success-soft", None, 999), T(12, 20, "SA", 10, "success", 700, "Geist Mono", align="center", w=30), T(50, 10, "Sofia Almeida · Question · 1h ago", 9.5, "text-tertiary", 500, "Geist Mono"), R(12, 46, 78, 18, "success-soft", None, 999), T(12, 49, "Best answer", 8.5, "success", 600, "Geist Mono", align="center", w=78), T(50, 28, "How should Notebook handle hand-cut radii in dense lists?", 14, "text-primary", 700, "Bricolage Grotesque", w=350), T(12, 72, "Resolved by Sofia · flatten rows to tight uniform corners at 32–40px.", 11, "text-secondary", 400, w=300), T(342, 72, "32", 18, "text-primary", 700, "Bricolage Grotesque", align="center", w=28), T(378, 72, "9", 18, "accent-text", 700, "Bricolage Grotesque", align="center", w=28)]),
        V({"State": "Unread"}, 420, 138, [E(8, 36, 6, 6, "accent"), R(20, 12, 30, 30, "accent-soft", None, 999), T(20, 20, "JP", 10, "accent-text", 700, "Geist Mono", align="center", w=30), T(58, 10, "Jonas Park · Bug · 3h ago", 9.5, "text-tertiary", 500, "Geist Mono"), T(58, 28, "Voting rail wraps under the title on 390px", 14, "text-primary", 700, "Bricolage Grotesque", w=342), T(20, 70, "Repro on mobile Safari when a post title is longer than two lines.", 11, "text-secondary", 400, w=292), T(342, 72, "19", 18, "text-primary", 700, "Bricolage Grotesque", align="center", w=28), T(378, 72, "3", 18, "accent-text", 700, "Bricolage Grotesque", align="center", w=28)]),
    ])
    # 46 TaskCard
    add("TaskCard", "composite", [
        V({"State": "Default"}, 248, 108, [T(12, 10, "Wire Notebook variables into library", 12.5, "text-primary", 600, w=224), R(12, 42, 56, 20, "accent-soft", "accent-border", 999), T(12, 46, "Design", 9.5, "accent-text", 600, "Geist Mono", align="center", w=56), R(196, 42, 40, 20, "warning-soft", None, 999), T(196, 46, "High", 9.5, "warning", 600, "Geist Mono", align="center", w=40), T(12, 78, "DESIGN-421 · Due Fri", 9, "text-tertiary", 400, "Geist Mono"), E(194, 74, 24, 24, "accent-soft", "accent-border", 1.5), T(194, 79, "AK", 8, "accent-text", 700, align="center", w=24), E(222, 74, 24, 24, "surface-3", "surface-0", 1.5)]),
        V({"State": "Selected"}, 248, 108, [T(12, 10, "Wire Notebook variables into library", 12.5, "text-primary", 600, w=224), R(12, 42, 56, 20, "accent-soft", "accent-border", 999), T(12, 46, "Design", 9.5, "accent-text", 600, "Geist Mono", align="center", w=56), R(196, 42, 40, 20, "warning-soft", None, 999), T(196, 46, "High", 9.5, "warning", 600, "Geist Mono", align="center", w=40), T(12, 78, "DESIGN-421 · Due Fri", 9, "accent-text", 500, "Geist Mono"), E(194, 74, 24, 24, "accent-soft", "accent-border", 1.5), T(194, 79, "AK", 8, "accent-text", 700, align="center", w=24)]),
        V({"State": "Dragging"}, 248, 108, [T(12, 10, "Audit component catalog", 12.5, "text-primary", 600, w=224), R(12, 42, 56, 20, "surface-2", "border-subtle", 999), T(12, 46, "Design", 9.5, "text-secondary", 600, "Geist Mono", align="center", w=56), R(196, 42, 44, 20, "surface-2", None, 999), T(196, 46, "Low", 9.5, "text-secondary", 600, "Geist Mono", align="center", w=44), T(12, 78, "DROP TARGET · REVIEW", 9, "text-tertiary", 500, "Geist Mono")]),
        V({"State": "Done"}, 248, 108, [T(12, 10, "Foundations tokens", 12.5, "text-tertiary", 600, w=224), R(12, 42, 48, 20, "success-soft", None, 999), T(12, 46, "Done", 9.5, "success", 600, "Geist Mono", align="center", w=48), T(12, 78, "DESIGN-310 · Merged", 9, "text-tertiary", 400, "Geist Mono"), R(196, 76, 44, 18, "surface-2", "border-subtle", 999), T(196, 79, "v0.21", 8.5, "text-tertiary", 600, "Geist Mono", align="center", w=44)]),
    ])
    # 47 ThemeSwatchTile
    add("ThemeSwatchTile", "composite", [
        V({"Theme": "NotebookLight"}, 190, 116, [T(14, 10, "Notebook · Light", 12.5, "accent-text", 600), T(14, 28, "Warm paper, sage ink · #F6F1E7", 9.5, "text-tertiary", 400, "Geist Mono"), R(14, 50, 162, 50, "surface-0", "border-subtle", 8), T(24, 58, "Aa", 22, "text-primary", 700, "Caveat"), R(126, 58, 38, 12, "accent", None, 999)]),
        V({"Theme": "NotebookDark"}, 190, 116, [T(14, 10, "Notebook · Dark", 12.5, "text-primary", 600), T(14, 28, "Chalk ink, sage light · #1C1B19", 9.5, "text-tertiary", 400, "Geist Mono"), R(14, 50, 162, 50, "surface-0", "border-subtle", 8), T(24, 58, "Aa", 22, "text-primary", 700, "Caveat"), R(126, 58, 38, 12, "accent", None, 999)]),
        V({"Theme": "GraphiteLight"}, 190, 116, [T(14, 10, "Graphite · Light", 12.5, "text-secondary", 600), T(14, 28, "Chalk ink, paper white · #FAFAF9", 9.5, "text-tertiary", 400, "Geist Mono"), R(14, 50, 162, 50, "surface-1", "border-subtle", 8), T(24, 58, "Aa", 22, "text-primary", 700, "Caveat"), R(126, 58, 38, 12, "accent", None, 999)]),
        V({"Theme": "GraphiteDark"}, 190, 116, [T(14, 10, "Graphite · Dark", 12.5, "text-secondary", 600), T(14, 28, "Soft graphite, sage accent", 9.5, "text-tertiary", 400, "Geist Mono"), R(14, 50, 162, 50, "tile-graphite" if False else "surface-0", "border-subtle", 8), T(24, 58, "Aa", 22, "text-primary", 700, "Caveat"), R(126, 58, 38, 12, "accent", None, 999)]),
    ])
    # 48 VoteRail
    add("VoteRail", "composite", [
        V({"State": "Upvoted"}, 48, 108, [R(6, 6, 36, 30, "accent", None, 9), T(6, 13, "▲", 14, "text-on-accent", 700, align="center", w=36), T(6, 42, "32", 20, "accent-text", 700, "Bricolage Grotesque", align="center", w=36), T(6, 74, "▼", 14, "text-tertiary", 500, align="center", w=36)]),
        V({"State": "Neutral"}, 48, 108, [T(6, 13, "▲", 14, "text-tertiary", 600, align="center", w=36), T(6, 42, "31", 20, "text-primary", 700, "Bricolage Grotesque", align="center", w=36), T(6, 74, "▼", 14, "text-tertiary", 500, align="center", w=36)]),
        V({"State": "Downvoted"}, 48, 108, [T(6, 13, "▲", 14, "text-tertiary", 600, align="center", w=36), T(6, 42, "30", 20, "danger", 700, "Bricolage Grotesque", align="center", w=36), R(6, 70, 36, 30, "danger-soft", None, 9), T(6, 77, "▼", 14, "danger", 700, align="center", w=36)]),
    ])
    # 49 RichContent
    add("RichContent", "composite", [
        V({"Kind": "Markdown"}, 380, 96, [T(12, 10, "Markdown", 15, "text-primary", 700, "Bricolage Grotesque"), T(12, 34, "Paragraphs, **bold**, _italic_ and lists render from one shared markdown pipeline. Links open in a new tab.", 11, "text-secondary", 400, w=352)]),
        V({"Kind": "CodeBlock"}, 380, 96, [R(8, 6, 364, 84, "surface-2", "border-subtle", 8), T(18, 14, "$ figcraft-cli convert app.penpot app.figcraft", 10.5, "accent-text", 500, "Geist Mono"), T(18, 36, "$ figcraft-cli run script.json --in app.figcraft", 10.5, "text-secondary", 400, "Geist Mono"), T(18, 58, "88 variables · 51 component sets", 10.5, "text-tertiary", 400, "Geist Mono")]),
        V({"Kind": "LinkMention"}, 380, 96, [T(12, 12, "Mention", 15, "text-primary", 700, "Bricolage Grotesque"), T(12, 38, "@sofia  shared  ", 12, "text-secondary", 400), R(118, 36, 108, 22, "accent-soft", "accent-border", 6), T(124, 41, "Notebook pass", 11, "accent-text", 600, "Geist Mono"), T(12, 66, "https://fast.chat/docs/notebook-pass", 10.5, "accent-text", 400, "Geist Mono")]),
        V({"Kind": "Attachments"}, 380, 96, [T(12, 10, "Attachments", 15, "text-primary", 700, "Bricolage Grotesque"), R(12, 38, 220, 44, "surface-2", "border-subtle", 9), R(20, 46, 28, 28, "accent-soft", None, 7), T(20, 54, "PNG", 8, "accent-text", 600, "Geist Mono", align="center", w=28), T(56, 46, "notebook-cover.png", 10.5, "text-primary", 600), T(56, 62, "1.2 MB · Ready", 9, "text-tertiary", 400, "Geist Mono"), T(246, 54, "＋ 2 more", 10, "accent-text", 500, "Geist Mono")]),
        V({"Kind": "InlineMedia"}, 380, 96, [R(8, 6, 180, 84, "accent-soft", "accent-border", 10), T(18, 32, "Aa", 30, "accent-text", 700, "Caveat"), T(200, 12, "Inline media", 15, "text-primary", 700, "Bricolage Grotesque"), T(200, 38, "Images keep their natural ratio and open in the lightbox.", 10.5, "text-secondary", 400, w=168)]),
        V({"Kind": "Quote"}, 380, 96, [R(8, 6, 3, 84, "accent", None, 2), T(22, 10, "Warm paper, sage ink.", 20, "text-primary", 700, "Caveat"), T(22, 44, "— Notebook foundations, page 01", 10, "text-tertiary", 500, "Geist Mono")]),
    ])
    # 50 Tooltip
    add("Tooltip", "composite", [
        V({"Side": "Top"}, 168, 44, [R(0, 0, 168, 34, "text-primary", None, 8), T(10, 9, "Search · ⌘K", 11, "surface-1", 600, "Geist Mono"), R(10, 36, 14, 8, "text-primary", None, 2)]),
        V({"Side": "Bottom"}, 168, 44, [R(10, 8, 14, 8, "text-primary", None, 2), R(0, 12, 168, 34, "text-primary", None, 8), T(10, 21, "Hide sidebars · ⌘ ⧵", 11, "surface-1", 600, "Geist Mono")]),
        V({"Side": "Left"}, 168, 44, [R(0, 6, 160, 34, "text-primary", None, 8), T(10, 15, "Pin message", 11, "surface-1", 600, "Geist Mono"), R(160, 16, 8, 14, "text-primary", None, 2)]),
        V({"Side": "Right"}, 168, 44, [R(8, 16, 8, 14, "text-primary", None, 2), R(14, 6, 154, 34, "text-primary", None, 8), T(24, 15, "Members · 6 online", 11, "surface-1", 600, "Geist Mono")]),
    ])
    # 51 GradientMark
    add("GradientMark", "composite", [
        V({"Variant": "Inline"}, 168, 34, [R(0, 6, 20, 20, "accent", None, 6), R(4, 10, 12, 12, "accent-soft", None, 4), E(8, 14, 4, 4, "surface-1"), T(30, 8, "Fast Chat", 17, "text-primary", 700, "Bricolage Grotesque")]),
        V({"Variant": "WithRule"}, 260, 34, [R(0, 6, 20, 20, "accent", None, 6), R(4, 10, 12, 12, "accent-soft", None, 4), E(8, 14, 4, 4, "surface-1"), T(30, 8, "Fast Chat", 17, "text-primary", 700, "Bricolage Grotesque"), R(120, 17, 140, 1, "border-subtle", None, 0), T(176, 11, "STUDIO", 9, "text-tertiary", 600, "Geist Mono", ls=1.2)]),
    ])
    return out


# Literal-only overrides for shapes whose base style comes from a variant property
BASE_STYLE = {
    # (component, property-key) -> (prop-name, mapping option -> dict of frame props)
    ("Button", "Tone"): {
        "Primary": dict(fill="accent", stroke=None, text="text-on-accent"),
        "Secondary": dict(fill="surface-1", stroke="border-strong", text="text-primary"),
        "Subtle": dict(fill="accent-soft", stroke=None, text="accent-text"),
        "Ghost": dict(fill="surface-0", stroke="border-subtle", text="text-secondary"),
        "Danger": dict(fill="danger-solid", stroke=None, text="danger-fg"),
    },
    ("IconButton", "Variant"): {
        "Ghost": dict(fill="surface-1", stroke="border-subtle"),
        "Active": dict(fill="accent-soft", stroke="accent-border"),
        "Danger": dict(fill="danger-soft", stroke="danger"),
    },
    ("Checkbox", "State"): {
        "Checked": dict(fill="accent", stroke=None),
        "Unchecked": dict(fill="surface-1", stroke="border-strong"),
        "Indeterminate": dict(fill="accent", stroke=None),
    },
    ("Kbd", "Variant"): {
        "Keycap": dict(fill="surface-2", stroke="border-subtle"),
        "Combo": dict(fill="surface-2", stroke="border-subtle"),
    },
    ("Badge", "Tone"): {},
    ("CountBadge", "Variant"): {
        "Accent": dict(fill="accent", stroke=None),
        "Muted": dict(fill="surface-3", stroke=None),
    },
    ("Tabs", "State"): {
        "Active": dict(fill=None, stroke=None),
        "Inactive": dict(fill=None, stroke=None),
        "WithCount": dict(fill=None, stroke=None),
    },
    ("SegmentedControl", "State"): {
        "Selected": dict(fill="surface-1", stroke="border-subtle"),
        "Unselected": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("Dropdown", "Variant"): {
        "Default": dict(fill="surface-1", stroke="border-subtle"),
        "Highlight": dict(fill="accent-soft", stroke="accent-border"),
        "Danger": dict(fill="danger-soft", stroke="danger"),
    },
    ("Skeleton", "Variant"): {
        "Block": dict(fill="surface-2", stroke=None),
        "Row": dict(fill="surface-2", stroke=None),
        "Circle": dict(fill="surface-2", stroke=None),
    },
    ("Card", "Elevation"): {
        "Elevated": dict(fill="surface-1", stroke="border-subtle"),
        "Outlined": dict(fill="surface-1", stroke="border-strong"),
        "Inset": dict(fill="surface-2", stroke="border-subtle"),
    },
    ("EmptyState", "Size"): {
        "Medium": dict(fill="surface-1", stroke="border-subtle"),
        "Small": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("Callout", "Tone"): {
        "Neutral": dict(fill="surface-2", stroke="border-subtle", dash=[6, 4]),
        "Warning": dict(fill="warning-soft", stroke="warning"),
        "Danger": dict(fill="danger-soft", stroke="danger"),
        "Success": dict(fill="success-soft", stroke="success"),
    },
    ("Toast", "Tone"): {
        "Notice": dict(fill="surface-1", stroke="border-subtle"),
        "Error": dict(fill="danger-soft", stroke="danger"),
        "Success": dict(fill="success-soft", stroke="success"),
    },
    ("Field", "State"): {
        "Default": dict(fill="surface-1", stroke="surface-3"),
        "Focused": dict(fill="surface-1", stroke="focus-ring"),
        "Error": dict(fill="surface-1", stroke="danger"),
        "Disabled": dict(fill="surface-2", stroke="border-subtle"),
    },
    ("Checklist", "Progress"): {},
    ("AttachmentCard", "State"): {
        "Ready": dict(fill="surface-1", stroke="border-subtle"),
        "Pending": dict(fill="surface-1", stroke="accent-border"),
        "Failed": dict(fill="surface-1", stroke="danger"),
    },
    ("StatTile", "Variant"): {
        "Unread": dict(fill="surface-1", stroke="border-subtle"),
        "Messages": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("PresenceDot", "State"): {
        "Online": dict(fill="success", stroke=None),
        "Away": dict(fill="warning", stroke=None),
        "Busy": dict(fill="danger", stroke=None),
        "Offline": dict(fill="surface-3", stroke="border-strong"),
    },
    ("Avatar", "Size"): {
        "Small": dict(fill="accent-soft", stroke="accent-border"),
        "Medium": dict(fill="accent-soft", stroke="accent-border"),
        "Large": dict(fill="accent-soft", stroke="accent-border"),
        "XLarge": dict(fill="accent-soft", stroke="accent-border"),
    },
    ("RoomRow", "State"): {
        "Active": dict(fill="accent-soft", stroke="accent-border"),
        "Unread": dict(fill=None, stroke=None),
        "Muted": dict(fill=None, stroke=None),
    },
    ("NavItem", "State"): {
        "Active": dict(fill="accent-soft", stroke=None),
        "Inactive": dict(fill=None, stroke=None),
    },
    ("RailItem", "State"): {
        "Active": dict(fill="accent", stroke=None),
        "Inactive": dict(fill="surface-2", stroke="border-subtle"),
    },
    ("UserRow", "State"): {},
    ("SearchField", "Variant"): {
        "Default": dict(fill="surface-1", stroke="border-subtle"),
        "Filled": dict(fill="surface-2", stroke="accent-border"),
    },
    ("LabelChip", "Variant"): {
        "Default": dict(fill="surface-1", stroke="border-subtle"),
        "Selected": dict(fill="accent-soft", stroke="accent-border"),
        "Warning": dict(fill="warning-soft", stroke="warning"),
    },
    ("PriorityBadge", "Priority"): {
        "Low": dict(fill="surface-2", stroke=None),
        "Medium": dict(fill="accent-soft", stroke=None),
        "High": dict(fill="warning-soft", stroke=None),
        "Urgent": dict(fill="danger-soft", stroke=None),
    },
    ("MessageBubble", "Kind"): {
        "Mine": dict(fill="bubble-mine-bg", stroke=None),
        "Other": dict(fill="bubble-other-bg", stroke="border-subtle"),
        "Compact": dict(fill="surface-2", stroke="border-subtle"),
        "Deleted": dict(fill=None, stroke="border-subtle", dash=[5, 4]),
    },
    ("Composer", "Variant"): {
        "Default": dict(fill="surface-1", stroke="border-subtle"),
        "Reply": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("ChatHeader", "Variant"): {
        "Channel": dict(fill=None, stroke=None),
        "Direct": dict(fill=None, stroke=None),
    },
    ("DayDivider", "Variant"): {
        "Line": dict(fill=None, stroke=None),
        "Plain": dict(fill=None, stroke=None),
    },
    ("TypingIndicator", "Variant"): {
        "Default": dict(fill=None, stroke=None),
    },
    ("PageHeader", "Variant"): {
        "WithActions": dict(fill=None, stroke=None),
        "Simple": dict(fill=None, stroke=None),
    },
    ("DialogPanel", "Size"): {
        "Medium": dict(fill="surface-1", stroke="border-subtle"),
        "Large": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("OverlayPanel", "Size"): {
        "Medium": dict(fill="surface-0", stroke="border-subtle"),
        "Small": dict(fill="surface-0", stroke="border-subtle"),
    },
    ("SearchResultRow", "State"): {
        "Active": dict(fill="accent-soft", stroke="accent-border"),
        "Inactive": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("SettingsSection", "Rows"): {
        "Two": dict(fill="surface-1", stroke="border-subtle"),
        "One": dict(fill="surface-1", stroke="border-subtle"),
    },
    ("SettingsRow", "State"): {
        "Default": dict(fill="surface-1", stroke="border-subtle"),
        "Danger": dict(fill="danger-soft", stroke="danger"),
    },
    ("ChoiceTile", "State"): {
        "Selected": dict(fill="accent-soft", stroke="accent-border", sw=2),
        "Unselected": dict(fill="surface-1", stroke="border-subtle", sw=1),
    },
}

# Some components need extra literal (non-token) frame geometry overrides
EXTRA_GEOM = {
    ("Skeleton", "Block"): dict(radius=8),
    ("Skeleton", "Row"): dict(radius=6),
    ("Skeleton", "Circle"): dict(radius=999),
    ("PresenceDot", "Online"): dict(radius=999),
    ("PresenceDot", "Away"): dict(radius=999),
    ("PresenceDot", "Busy"): dict(radius=999),
    ("PresenceDot", "Offline"): dict(radius=999),
    ("Avatar", "Small"): dict(radius=999),
    ("Avatar", "Medium"): dict(radius=999),
    ("Avatar", "Large"): dict(radius=999),
    ("Avatar", "XLarge"): dict(radius=999),
    ("Kbd", "Keycap"): dict(radius=5),
    ("Kbd", "Combo"): dict(radius=5),
    ("ProgressBar", "Accent"): dict(radius=999),
    ("ProgressBar", "Success"): dict(radius=999),
    ("ProgressBar", "Warning"): dict(radius=999),
    ("Skeleton", "Block"): dict(radius=8),
    ("Switch", "On"): dict(radius=999),
    ("Switch", "Off"): dict(radius=999),
    ("Switch", "Disabled"): dict(radius=999),
}


def build_style_lookup():
    # derive default frame style for a variant from BASE_STYLE using its property keys
    pass


class Script:
    def __init__(self):
        self.steps = []
        self.n = 0

    def nid(self):
        self.n += 1
        return f"n{self.n}"

    def add(self, command, params):
        self.steps.append({"command": command, "params": params})


# ---------------------------------------------------------------- emitter
class Emitter:
    def __init__(self):
        self.steps = []
        self.n = 0

    def nid(self):
        self.n += 1
        return f"r{self.n}"

    def bind(self, ref, field, token):
        self.steps.append({"command": "variable.bind", "params": {"ids": [{"$ref": ref}], "field": field, "variable": f"Notebook/color.{token}"}})

    def paint(self, props, key, value, ref, field, sw=None):
        """Set props[key] to the light colour; queue binding if token."""
        if value is None:
            return
        if value in TOK:
            props[key] = TOK[value]
            self.pending_binds.append((ref, field, value))
        else:
            props[key] = value

    def emit_frame(self, name, x, y, w, h, parent, fill=None, stroke=None, radius=8, dash=None, sw=1,
                   clip=False, parent_is_page=False):
        ref = self.nid()
        self.pending_binds = []
        props = {"clip": clip}
        if fill is not None:
            self.paint(props, "fill", fill, ref, "fill")
        else:
            props["fill"] = "none"
        if stroke is not None:
            self.paint(props, "stroke", stroke, ref, "stroke")
            props["strokeWeight"] = sw
            props["strokeAlign"] = "inside"
            if dash:
                props["dashes"] = dash
        if radius is not None:
            props["cornerRadius"] = radius
        params = {"name": name, "x": x, "y": y, "width": w, "height": h, "props": props, "select": False}
        if parent and not parent_is_page:
            params["parent"] = {"$ref": parent}
        self.steps.append({"command": "frame.create", "as": ref, "params": params})
        for r, f, tok in self.pending_binds:
            self.bind(r, f, tok)
        return ref

    def emit_item(self, parent_ref, it, index):
        k = it["k"]
        ref = self.nid()
        pending = []

        def use_paint(props, pkey, val, field):
            if val is None:
                return
            if val in TOK:
                props[pkey] = TOK[val]
                pending.append((ref, field, val))
            else:
                props[pkey] = val

        if k == "r":
            props = {}
            use_paint(props, "fill", it["fill"], "fill")
            if it["fill"] is None:
                props["fill"] = "none"
            if it["stroke"] is not None:
                use_paint(props, "stroke", it["stroke"], "stroke")
                props["strokeWeight"] = it["sw"]
                if it["dash"]:
                    props["dashes"] = it["dash"]
            if it["radius"] is not None:
                props["cornerRadius"] = it["radius"]
            self.steps.append({"command": "node.create", "as": ref, "params": {
                "type": "rectangle", "parent": {"$ref": parent_ref}, "x": it["x"], "y": it["y"],
                "width": it["w"], "height": it["h"], "name": f"Rect {index}", "props": props, "select": False}})
        elif k == "e":
            props = {}
            use_paint(props, "fill", it["fill"], "fill")
            if it["fill"] is None:
                props["fill"] = "none"
            if it["stroke"] is not None:
                use_paint(props, "stroke", it["stroke"], "stroke")
                props["strokeWeight"] = it["sw"]
                if it["dash"]:
                    props["dashes"] = it["dash"]
            self.steps.append({"command": "node.create", "as": ref, "params": {
                "type": "ellipse", "parent": {"$ref": parent_ref}, "x": it["x"], "y": it["y"],
                "width": it["w"], "height": it["h"], "name": f"Ellipse {index}", "props": props, "select": False}})
        elif k == "t":
            props = {"fontFamily": it["font"], "fontSize": it["size"], "fontWeight": it["weight"]}
            use_paint(props, "fill", it["color"], "fill")
            if it["align"]:
                props["textAlign"] = it["align"]
            if it["ls"]:
                props["letterSpacing"] = it["ls"]
            if it["case"]:
                props["textCase"] = it["case"]
            if it["italic"]:
                props["fontStyle"] = "Italic"
            params = {"parent": {"$ref": parent_ref}, "x": it["x"], "y": it["y"], "text": it["txt"],
                      "name": f"Text {index}", "props": props, "select": False}
            if it["w"] is not None:
                params["width"] = it["w"]
            self.steps.append({"command": "text.create", "as": ref, "params": params})
        else:
            raise ValueError(k)
        for r, f, tok in pending:
            self.bind(r, f, tok)
        return ref


def variant_frame_style(comp_name, vprops, extra_override=None):
    """Return dict(fill, stroke, radius, dash, sw) for a variant master frame."""
    style = dict(fill=None, stroke=None, radius=12, dash=None, sw=1)
    # derived badge fills
    if comp_name == "Badge":
        tone, st = vprops["Tone"], vprops["Style"]
        tone_map = {"Neutral": ("surface-2", "border-subtle"), "Accent": ("accent-soft", "accent-border"),
                    "Success": ("success-soft", "success"), "Warning": ("warning-soft", "warning"),
                    "Danger": ("danger-soft", "danger")}
        if st == "Soft":
            style.update(fill=tone_map[tone][0], stroke=None)
        elif st == "Solid":
            style.update(fill="accent", stroke=None)
        elif st == "Dot":
            style.update(fill="surface-1", stroke="border-subtle")
        return style
    if comp_name == "Button":
        tone = vprops["Tone"]
        m = BASE_STYLE[(comp_name, "Tone")][tone]
        style.update(fill=m["fill"], stroke=m["stroke"], radius=8)
        return style
    if comp_name == "Tabs":
        if vprops["State"] == "Active":
            style.update(fill=None, stroke=None, radius=0, dash=[1, 0])
        return style
    if comp_name == "Divider":
        return style
    # find matching property key
    for k, v in vprops.items():
        if (comp_name, k) in BASE_STYLE:
            m = BASE_STYLE[(comp_name, k)].get(v)
            if m:
                style.update(m)
            break
    if comp_name == "Badge":
        pass
    return style


def frame_style_for(comp_name, vprops):
    style = variant_frame_style(comp_name, vprops)
    # base radius per family
    if comp_name in ("Field",):
        style.setdefault("radius", 8)
    if comp_name in ("SearchField",):
        style["radius"] = 8
    if comp_name in ("Card", "StatTile", "EmptyState", "Callout", "Toast", "AttachmentCard",
                     "AvatarStack", "UserRow", "DialogPanel", "OverlayPanel", "SettingsSection",
                     "ChoiceTile", "Composer", "MessageBubble", "PageHeader", "CardHeader",
                     "SectionHeader", "Checklist", "Tabs"):
        style.setdefault("radius", 12)
    if comp_name in ("EmptyState", "AttachmentCard", "Callout", "Toast", "MessageBubble",
                     "ChoiceTile", "SettingsSection", "DialogPanel", "OverlayPanel", "Field",
                     "Composer", "Card", "StatTile", "Checklist", "UserRow", "Badge", "Kbd",
                     "LabelChip", "PriorityBadge", "CountBadge", "SegmentedControl", "Dropdown",
                     "Kbd", "SearchField", "Tabs", "Dropdown", "LabelChip", "PriorityBadge"):
        style["radius"] = min(style.get("radius", 12), 8) if comp_name not in ("Card", "StatTile", "EmptyState", "DialogPanel", "OverlayPanel", "ChoiceTile", "SettingsSection", "Composer", "Checklist") else style.get("radius", 12)
    # explicit known radius design
    radius_map = {
        "Button": 8, "IconButton": 8, "Kbd": 5, "Badge": 6, "CountBadge": 6, "Tabs": 0,
        "SegmentedControl": 9, "Dropdown": 8, "Skeleton": 8, "ProgressBar": 999,
        "Card": 12, "CardHeader": 0, "SectionHeader": 0, "Divider": 0, "EmptyState": 0,
        "Callout": 10, "Toast": 10, "Field": 0, "Checklist": 0, "AttachmentCard": 10,
        "StatTile": 12, "PresenceDot": 999, "Avatar": 999, "AvatarStack": 0, "RoomRow": 8,
        "NavItem": 8, "RailItem": 12, "UserRow": 0, "SearchField": 8, "LabelChip": 999,
        "PriorityBadge": 999, "MessageBubble": 12, "Composer": 14, "ChatHeader": 0,
        "DayDivider": 0, "TypingIndicator": 0, "PageHeader": 0, "DialogPanel": 14,
        "OverlayPanel": 14, "SearchResultRow": 10, "SettingsSection": 12, "SettingsRow": 10,
        "ChoiceTile": 12, "Kbd": 5, "Switch": 999, "Checkbox": 4,
    }
    if comp_name in radius_map:
        style["radius"] = radius_map[comp_name]
    if comp_name == "Switch":
        style["radius"] = 999
    if comp_name == "Checkbox":
        style["radius"] = 4
        if vprops.get("State") == "Unchecked": style["sw"] = 1.5
    if comp_name == "Kbd": style["dash"] = None
    if comp_name == "Badge": style["radius"] = 6
    if comp_name == "ProgressBar": style["radius"] = 999
    if comp_name == "RailItem":
        style["radius"] = 12
    if comp_name == "AvatarStack":
        style.update(fill=None, stroke=None)
    if comp_name == "UserRow":
        style.update(fill=None, stroke=None)
    if comp_name == "PresenceDot":
        style["radius"] = 999
        style["fill"] = style.get("fill") or "success"
    if comp_name == "Avatar":
        style["radius"] = 999
    if comp_name == "SettingsRow":
        style["radius"] = 10
    if comp_name == "Tabs":
        style["radius"] = 0
    if comp_name == "RoomRow" and vprops.get("State") == "Active":
        style["radius"] = 8
    if comp_name == "Badge":
        style["radius"] = 6
    if comp_name == "Checkbox" and vprops.get("State") == "Unchecked":
        pass
    # composites (added from manifest C4/C7)
    comp_style = {
        "Comment": dict(fill="surface-1", stroke="border-subtle", radius=12),
        "DocTreeRow": dict(fill=None, stroke=None, radius=8),
        "ForumPostCard": dict(fill="surface-1", stroke="border-subtle", radius=12),
        "TaskCard": dict(fill="surface-1", stroke="border-subtle", radius=10),
        "ThemeSwatchTile": dict(fill="surface-1", stroke="border-subtle", radius=12),
        "VoteRail": dict(fill=None, stroke=None, radius=0),
        "RichContent": dict(fill="surface-1", stroke="border-subtle", radius=8),
        "Tooltip": dict(fill=None, stroke=None, radius=0),
        "GradientMark": dict(fill=None, stroke=None, radius=0),
    }
    if comp_name in comp_style:
        style.update(comp_style[comp_name])
        if comp_name == "Comment":
            if vprops.get("State") == "Resolved": style["stroke"] = "success"
            if vprops.get("State") == "Author": style["fill"] = "surface-2"
            if vprops.get("State") == "Actions": style["fill"] = "accent-soft"; style["stroke"] = "accent-border"
        if comp_name == "ForumPostCard":
            if vprops.get("State") == "Resolved": style["stroke"] = "success"
            if vprops.get("State") == "Unread": style["stroke"] = "accent-border"
        if comp_name == "TaskCard":
            if vprops.get("State") == "Selected": style["stroke"] = "accent-border"; style["sw"] = 2
            if vprops.get("State") == "Dragging": style["dash"] = [5, 4]; style["fill"] = "accent-soft"
            if vprops.get("State") == "Done": style["fill"] = "surface-2"
        if comp_name == "ThemeSwatchTile":
            if vprops.get("Theme") == "NotebookLight": style["fill"] = "accent-soft"; style["stroke"] = "accent-border"
            if vprops.get("Theme") == "NotebookDark": style["fill"] = "surface-2"
        if comp_name == "RichContent":
            if vprops.get("Kind") == "CodeBlock": style["fill"] = "surface-2"
            if vprops.get("Kind") == "Quote": style["fill"] = "surface-2"
        if comp_name == "Tooltip":
            style["fill"] = None
        if comp_name == "GradientMark":
            style["fill"] = None
    return style


def wrap_variants(variants, max_w, gap=14, row_gap=10):
    """Return list of (variant, vx, vy) and (wrap_w, wrap_h)."""
    placed = []
    x = y = row_h = 0
    max_used = 0
    for v in variants:
        if x > 0 and x + v["w"] > max_w:
            x = 0
            y += row_h + row_gap
            row_h = 0
        placed.append((v, x, y))
        x += v["w"] + gap
        row_h = max(row_h, v["h"])
        max_used = max(max_used, x - gap)
    wrap_h = y + row_h
    return placed, (max_used, wrap_h)


# ---------------------------------------------------------------- catalog fallback
def catalog_from_repo():
    src = (REPO / "clients/rune/crates/chat-ui/src/kit/mod.rs").read_text()
    return [(n, m, var) for n, m, var in re.findall(
        r'CatalogEntry \{\s*name: "(.*?)",\s*module: "(.*?)",\s*variants: "(.*?)",', src, re.S)]


def load_manifest_catalog():
    man = REPO / "design/component-manifest.json"
    if man.exists():
        data = json.loads(man.read_text())
        comps = data.get("components") if isinstance(data, dict) else None
        if isinstance(comps, list):
            names = []
            for c in comps:
                nm = (c.get("id") or c.get("name")) if isinstance(c, dict) else str(c)
                if nm:
                    names.append(nm)
            return names, True
    return None, False


def build_script():
    tokens = json.loads((HERE / "tokens.json").read_text())
    em = Emitter()
    em.steps.append({"command": "file.new", "params": {"name": "Fast Chat · Notebook Native"}})
    for col in tokens["collections"]:
        col_name = col["key"]
        mode_names = [m["name"] for m in col["modes"]]
        em.steps.append({"command": "variable.createCollection",
                         "params": {"name": col_name, "modes": mode_names}})
        key_to_mode = {m["key"]: m["name"] for m in col["modes"]}
        for var in col["variables"]:
            values = {key_to_mode[k]: v for k, v in var["values"].items()}
            em.steps.append({"command": "variable.create", "params": {
                "collection": col_name, "name": var["name"], "type": var["type"], "values": values}})
    # page 1 becomes Foundations; page 2 gets the native component library
    em.steps.append({"command": "page.rename", "params": {"id": 1, "name": "01 · Foundations & Tokens"}})
    em.steps.append({"command": "page.add", "as": "page", "params": {"name": "02 · Component Library"}})
    em.steps.append({"command": "page.select", "params": {"id": {"$ref": "page"}}})
    return em, tokens


def main():
    catalog = catalog_from_repo()
    manifest_names, has_manifest = load_manifest_catalog()
    if has_manifest:
        order = manifest_names
        print("manifest present, canonical families:", len(manifest_names))
    else:
        order = [n for n, *_ in catalog] + ["Comment", "DocTreeRow", "ForumPostCard", "TaskCard",
                                           "ThemeSwatchTile", "VoteRail", "RichContent", "Tooltip", "GradientMark"]
        print("manifest absent; using kit CATALOG + 9 manifest composites:", len(order))
    comps = defs()
    have = {c["name"] for c in comps}
    missing = [n for n in order if n not in have]
    extra = [n for n in have if n not in order]
    if missing or extra:
        raise SystemExit(f"catalog mismatch missing={missing} extra={extra}")
    comps = sorted(comps, key=lambda c: order.index(c["name"]))
    MODULE_TITLES = [
        ("controls", "A · Controls"), ("surfaces", "B · Surfaces & feedback"),
        ("data", "C · Data display"), ("chat", "D · Chat"), ("layout", "E · Layout & settings"),
        ("composite", "F · Manifest composites & primitives (C4 / C7)"),
    ]
    board_w = 2560; margin = 72; col_gap = 56
    col_w = (board_w - 2 * margin - col_gap) // 2; inner_max = col_w - 40
    band_gap = 44; set_gap = 30
    layout = {}; module_bands = []; cursor = 70 + 156
    for mod, title in MODULE_TITLES:
        items = [c for c in comps if c["module"] == mod]
        band_title_y = cursor; bandY = cursor + 34; col_ys = [0, 0]
        for comp in items:
            placed, (wrap_w, wrap_h) = wrap_variants(comp["variants"], inner_max)
            c = 0 if col_ys[0] <= col_ys[1] else 1
            set_w = wrap_w + 40; set_h = wrap_h + 40
            setX = margin + c * (col_w + col_gap); setY = bandY + col_ys[c]
            layout[comp["name"]] = dict(col=c, setX=setX, setY=setY, placed=placed,
                                        wrap_w=wrap_w, wrap_h=wrap_h, set_w=set_w, set_h=set_h)
            col_ys[c] += set_h + set_gap
        band_end = bandY + max(col_ys) - set_gap
        module_bands.append((mod, title, band_title_y, band_end)); cursor = band_end + band_gap
    board_h = int(cursor + 40)
    em, tokens = build_script()
    nvars = sum(len(c["variables"]) for c in tokens["collections"])
    board = em.emit_frame("Notebook · Native Component Library (51 canonical families)", 0, 0, board_w, board_h,
                          parent=None, fill="surface-0", stroke=None, radius=0, clip=True, parent_is_page=True)
    def text_top(text, x, y, size, color, weight=500, font="Geist", name="Text", width=None, ls=None):
        ref = em.nid()
        props = {"fontFamily": font, "fontSize": size, "fontWeight": weight}
        if color in TOK:
            props["fill"] = TOK[color]; pend = color
        else:
            props["fill"] = color; pend = None
        if ls is not None: props["letterSpacing"] = ls
        params = {"parent": {"$ref": board}, "x": x, "y": y, "text": text, "name": name, "props": props, "select": False}
        if width: params["width"] = width
        em.steps.append({"command": "text.create", "as": ref, "params": params})
        if pend: em.bind(ref, "fill", pend)
    text_top("FAST CHAT · NOTEBOOK THEME · CANONICAL NATIVE COMPONENT FAMILIES", margin, 58, 11, "accent-text", 500, "Geist Mono", "Eyebrow", ls=1.6)
    text_top("Warm paper, real components.", margin - 4, 76, 64, "text-primary", 700, "Caveat", "Title")
    text_top("Built natively in FigCraft 0.21.0: 42 families matching the current clients/rune/crates/chat-ui/src/kit CATALOG, real variant sets, and paints bound to the Notebook light/dark variables.", margin, 158, 13.5, "text-secondary", 400, "Geist", "Subtitle", width=1500)
    text_top(f"v0.21.0 · .figcraft · {nvars} native variables · {len(comps)} sets", board_w - margin - 380, 62, 10, "text-tertiary", 500, "Geist Mono", "Version", width=380)
    em.bind(board, "fill", "surface-0")
    for mod, title, ty, end in module_bands:
        ref = em.nid()
        em.steps.append({"command": "text.create", "as": ref, "params": {"parent": {"$ref": board}, "x": margin, "y": ty, "text": title.upper(), "name": title, "props": {"fontFamily": "Geist Mono", "fontSize": 11, "fontWeight": 600, "letterSpacing": 1.4, "fill": TOK["accent-text"]}, "select": False}})
        em.bind(ref, "fill", "accent-text")
    comp_meta = []
    for comp in comps:
        name = comp["name"]; lay = layout[name]; variant_refs = []
        for v, vx, vy in lay["placed"]:
            label = ", ".join(f"{k}={val}" for k, val in v["props"].items())
            st = frame_style_for(name, v["props"])
            ref = em.emit_frame(label, lay["setX"] + 20 + vx, lay["setY"] + 20 + vy, v["w"], v["h"],
                                parent=board, fill=st.get("fill"), stroke=st.get("stroke"),
                                radius=st.get("radius", 8), dash=st.get("dash"), sw=st.get("sw", 1), clip=False)
            for i, it in enumerate(v["items"]): em.emit_item(ref, it, i)
            variant_refs.append(ref)
        set_ref = f"set_{name}"
        em.steps.append({"command": "component.createSet", "as": set_ref, "params": {"ids": [{"$ref": r} for r in variant_refs]}})
        em.steps.append({"command": "object.rename", "params": {"ids": [{"$ref": set_ref}], "name": name}})
        comp_meta.append({"name": name, "module": comp["module"], "variants": [
            {"props": v["props"], "width": v["w"], "height": v["h"]} for v in comp["variants"]]})
    (ROOT / "library-script.json").write_text(json.dumps(em.steps, ensure_ascii=False))
    (ROOT / "library-layout.json").write_text(json.dumps({"boardWidth": board_w, "boardHeight": board_h, "setCount": len(comps),
        "variantCount": sum(len(c["variants"]) for c in comps), "steps": len(em.steps)}, indent=1))
    (OUT_DIR / "component-catalog.json").write_text(json.dumps({
        "generatedFor": "design/figcraft/FastChat-Notebook.figcraft",
        "source": "design/component-manifest.json + clients/rune/crates/chat-ui/src/kit/mod.rs CATALOG",
        "manifest": "design/component-manifest.json",
        "manifestPresent": has_manifest,
        "canonicalFamilyCount": len(order),
        "familyCount": len(comps), "variantCount": sum(len(c["variants"]) for c in comps),
        "note": "Native FigCraft component sets in FastChat-Notebook.figcraft: 51 canonical families (42 current rune-kit CATALOG entries + 9 manifest composites/primitives from C4/C7) with variable-bound paints.",
        "implemented": comp_meta}, indent=1, ensure_ascii=False))
    print(f"steps {len(em.steps)}; board {board_w}x{board_h}; sets {len(comps)} variants {sum(len(c['variants']) for c in comps)}")


if __name__ == "__main__":
    main()
