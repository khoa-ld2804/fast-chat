"""Native FigCraft screens (pages 03-09): web, PC desktop and mobile.

Inputs : design/figcraft/tokens.json, design/figcraft/.work/component-set-ids.json,
         plus prior stage file when run (the emitted script only adds pages).
Outputs: .work/screens-<group>.json; apply with `figcraft-cli run ... --in/--out`.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
WORK = HERE / ".work"
TOKENS = json.loads((HERE / "tokens.json").read_text())
NB = next(c for c in TOKENS["collections"] if c["name"] == "Notebook")
NB_LIGHT: dict[str, str] = {}
NB_DARK: dict[str, str] = {}
for _v in NB["variables"]:
    _name = _v["name"].split(".", 1)
    _short = "color." + _name[1] if _v["type"] == "color" else _v["name"]
    NB_LIGHT[_short] = _v["values"].get("notebook-light")
    NB_DARK[_short] = _v["values"].get("notebook-dark")
for _k in list(NB_LIGHT):
    if _k.startswith("color."):
        NB_LIGHT[_k[6:]] = NB_LIGHT[_k]
        NB_DARK[_k[6:]] = NB_DARK[_k]
IDS = json.loads((WORK / "component-set-ids.json").read_text())

INK = "#2a2722"
WHITE = "#fffdf8"


class B:
    def __init__(self):
        self.steps: list[dict] = []
        self._n = 0
        self._pending: dict[str, list[tuple[str, str]]] = {}

    def uid(self):
        self._n += 1
        return f"r{self._n}"

    def flush(self, ref=None):
        refs = [ref] if ref is not None else list(self._pending.keys())
        for r in refs:
            for field, alias in self._pending.pop(r, []):
                self.steps.append({"command": "variable.bind", "params": {
                    "ids": [{"$ref": r}], "field": field, "variable": f"Notebook/color.{alias}"}})

    def add(self, cmd, params, ref=None):
        keep = self._pending.pop(ref, None) if ref else None
        self.flush()  # pending binds for earlier steps go before this command
        if keep:
            self._pending[ref] = keep
        s = {"command": cmd, "params": params}
        if ref:
            s["as"] = ref
        self.steps.append(s)
        if ref:
            self.flush(ref)  # paint bindings queued while creating this node
        return ref

    def bind(self, ref, field, alias):
        if alias in NB_LIGHT:
            self._pending.setdefault(ref, []).append((field, alias))

    def _paint(self, props, key, value, ref, field):
        if value is None:
            return
        if value in NB_LIGHT:
            props[key] = NB_LIGHT[value]
            self.bind(ref, field, value)
        else:
            props[key] = value

    def frame(self, parent, name, x, y, w, h, fill="surface-1", stroke=None, radius=12,
              dash=None, sw=1, clip=False):
        ref = self.uid()
        props = {"clip": clip}
        if fill is None:
            props["fill"] = "none"
        else:
            self._paint(props, "fill", fill, ref, "fill")
        if stroke is not None:
            self._paint(props, "stroke", stroke, ref, "stroke")
            props["strokeWeight"] = sw
            if dash:
                props["dashes"] = dash
        if radius is not None:
            props["cornerRadius"] = radius
        params = {"name": name, "x": x, "y": y, "width": w, "height": h, "props": props, "select": False}
        if parent:
            params["parent"] = {"$ref": parent}
        self.add("frame.create", params, ref)
        return ref

    def rect(self, parent, x, y, w, h, fill, stroke=None, radius=0, dash=None, sw=1, name="Rule"):
        ref = self.uid()
        props = {}
        if fill is None:
            props["fill"] = "none"
        else:
            self._paint(props, "fill", fill, ref, "fill")
        if stroke is not None:
            self._paint(props, "stroke", stroke, ref, "stroke")
            props["strokeWeight"] = sw
            if dash:
                props["dashes"] = dash
        if radius is not None:
            props["cornerRadius"] = radius
        self.add("node.create", {"type": "rectangle", "parent": {"$ref": parent}, "x": x, "y": y,
                                 "width": w, "height": h, "name": name, "props": props, "select": False}, ref)
        return ref

    def dot(self, parent, x, y, d, fill, stroke=None, sw=1, name="Dot"):
        ref = self.uid()
        props = {}
        if fill is None:
            props["fill"] = "none"
        else:
            self._paint(props, "fill", fill, ref, "fill")
        if stroke is not None:
            self._paint(props, "stroke", stroke, ref, "stroke")
            props["strokeWeight"] = sw
        self.add("node.create", {"type": "ellipse", "parent": {"$ref": parent}, "x": x, "y": y,
                                 "width": d, "height": d, "name": name, "props": props, "select": False}, ref)
        return ref

    def text(self, parent, x, y, s, size=12, color="text-primary", weight=400, font="Geist",
             width=None, align=None, ls=None, case=None, italic=False, name=None, line_height=None):
        ref = self.uid()
        props = {"fontFamily": font, "fontSize": size, "fontWeight": weight}
        if color in NB_LIGHT:
            props["fill"] = NB_LIGHT[color]
        else:
            props["fill"] = color
        if align:
            props["textAlign"] = align
        if ls:
            props["letterSpacing"] = ls
        if case:
            props["textCase"] = case
        if italic:
            props["fontStyle"] = "Italic"
        if line_height:
            props["lineHeight"] = line_height
        params = {"parent": {"$ref": parent}, "x": x, "y": y, "text": s,
                  "name": name or (s[:28] if s else "Text"), "props": props, "select": False}
        if width is not None:
            params["width"] = width
        self.add("text.create", params, ref)
        self.bind(ref, "fill", color)
        return ref

    def inst(self, parent, comp, x, y, props=None):
        ref = self.uid()
        self.add("instance.create", {"component": IDS[comp], "x": x, "y": y, "parent": {"$ref": parent}}, ref)
        if props:
            self.add("instance.setProperties", {"ids": [{"$ref": ref}], "properties": props})
        return ref

    def page(self, name):
        ref = self.uid()
        self.add("page.add", {"name": name}, ref)
        self.add("page.select", {"id": {"$ref": ref}})
        return ref

    def board(self, name, w, h, x=0, y=0, fill="surface-0", dark=False, clip=True, radius=0):
        ref = self.uid()
        params = {"name": name, "x": x, "y": y, "width": w, "height": h,
                  "props": {"fill": NB_LIGHT.get(fill, fill), "clip": clip, "cornerRadius": radius}, "select": False}
        self.add("frame.create", params, ref)
        self.bind(ref, "fill", fill)
        if dark:
            self.add("variable.setMode", {"ids": [{"$ref": ref}], "collection": "Notebook", "mode": "Dark"})
        return ref


# ------------------------------------------------------------------ app shells
def desktop_shell(b: B, board, w, h, active_room="design", dark=False, title=None, subtitle=None,
                  back=False, right=False):
    # rail
    b.rect(board, 0, 0, 56, h, "surface-1")
    b.rect(board, 55, 0, 1, h, "border-subtle")
    logo = b.frame(board, "Rail mark", 10, 14, 36, 36, fill="accent", radius=11)
    b.text(logo, 0, 8, "FC", 13, "text-on-accent", 700, "Bricolage Grotesque", align="center", width=36)
    b.inst(board, "RailItem", 6, 76, {"State": "Active"})
    b.inst(board, "RailItem", 6, 128, {"State": "Inactive"})
    b.inst(board, "RailItem", 6, 180, {"State": "Inactive"})
    b.dot(board, 18, 250, 20, "surface-2", "border-subtle", name="Rail rule")
    b.inst(board, "IconButton", 10, h - 54, {"Variant": "Ghost"})
    # sidebar
    b.rect(board, 56, 0, 280, h, "surface-1")
    b.rect(board, 335, 0, 1, h, "border-subtle")
    b.text(board, 74, 20, "Fast Chat", 27, "text-primary", 700, "Caveat")
    b.text(board, 74, 54, "Studio · 6 members online", 10, "text-tertiary", 500, "Geist Mono")
    b.inst(board, "SearchField", 56, 82, {"Variant": "Default"})
    b.text(board, 74, 134, "CHANNELS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1.1)
    for i, (room, state, count) in enumerate([("design", "Active", "3"), ("general", "Unread", "5"), ("releases", "Muted", None), ("engineering", "Muted", None)]):
        b.inst(board, "RoomRow", 56, 156 + i * 44, {"State": state})
    b.text(board, 74, 350, "DIRECT MESSAGES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1.1)
    b.inst(board, "UserRow", 66, 372, {"State": "Online"})
    b.inst(board, "UserRow", 66, 430, {"State": "Away"})
    b.inst(board, "UserRow", 66, 488, {"State": "Offline"})
    b.rect(board, 74, 556, 244, 1, "border-subtle")
    b.text(board, 74, 572, "PINNED", 9.5, "text-tertiary", 600, "Geist Mono", ls=1.1)
    for i, (lbl, sub) in enumerate([("Design critique notes", "12 unread"), ("Notebook pass", "Updated today")]):
        cy = 596 + i * 56
        b.rect(board, 74, cy, 244, 46, "surface-2" if i == 0 else None, "border-subtle" if i == 0 else None, 10)
        b.text(board, 86, cy + 8, lbl, 11.5, "text-primary", 600)
        b.text(board, 86, cy + 25, sub, 9.5, "text-tertiary", 400, "Geist Mono")
    # sidebar footer
    b.rect(board, 56, h - 64, 280, 64, "surface-2")
    b.inst(board, "Avatar", 72, h - 52, {"Size": "Medium"})
    b.text(board, 118, h - 48, "Alex Kim", 12.5, "text-primary", 600)
    b.text(board, 118, h - 30, "Online · Studio", 9.5, "text-tertiary", 400, "Geist Mono")
    b.inst(board, "PresenceDot", 300, h - 38, {"State": "Online"})
    # main header
    hx = 336
    mw = w - hx
    b.rect(board, hx, 0, mw, 68, "surface-1")
    b.rect(board, hx, 67, mw, 1, "border-subtle")
    b.text(board, hx + 24, 14, title or "# design", 20, "text-primary", 700, "Bricolage Grotesque")
    b.text(board, hx + 24, 42, subtitle or "Design critique & hand-cut UI notes · 6 members", 10.5, "text-tertiary", 400)
    b.inst(board, "Button", hx + mw - 250, 17, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(board, "IconButton", hx + mw - 112, 16, {"Variant": "Ghost"})
    b.inst(board, "Avatar", hx + mw - 64, 20, {"Size": "Small"})
    return dict(hx=hx, mw=mw, content_y=68)


def mobile_status(b: B, board, dark=False):
    if not dark:
        pass
    b.text(board, 20, 10, "9:41", 11, "text-primary", 600, "Geist Mono")
    b.text(board, 300, 10, "▮▮▮  ⌁  ▰", 10, "text-primary", 500, "Geist Mono")


def mobile_header(b: B, board, title, sub=None, right_text="⋯", back=False):
    x = 16
    if back:
        b.text(board, 16, 42, "‹", 26, "text-primary", 400, "Geist")
        x = 44
    b.text(board, x, 38, title, 22, "text-primary", 700, "Bricolage Grotesque", width=280)
    if sub:
        b.text(board, x, 66, sub, 10, "text-tertiary", 500, "Geist Mono")
    if right_text:
        b.inst(board, "IconButton", 338, 38, {"Variant": "Ghost"})
        b.text(board, 344, 42, right_text, 16, "text-secondary", 500, "Geist Mono")
    b.rect(board, 0, 90, 390, 1, "border-subtle")


def mobile_tabs(b: B, board, active="Chat", y=None, dark=False):
    h = 64
    y = y if y is not None else (b._h - h) if hasattr(b, "_h") else 780
    b.rect(board, 0, y, 390, h, "surface-1")
    b.rect(board, 0, y, 390, 1, "border-subtle")
    items = [("Home", "◇"), ("Chat", "✦"), ("Forum", "☰"), ("Docs", "▤"), ("More", "⋯")]
    for i, (label, glyph) in enumerate(items):
        cx = i * 78
        col = "accent-text" if label == active else "text-tertiary"
        b.text(board, cx, y + 12, glyph, 16, col, 600, "Geist Mono", align="center", width=78)
        b.text(board, cx, y + 36, label, 9.5, col, 600 if label == active else 500, "Geist Mono", align="center", width=78)


# ------------------------------------------------------------------ group: states
def group_states(b: B):
    b.page("03 · Native States & Feedback")
    # ---------- Desktop
    W, H = 1600, 1390
    br = b.board("States · Feedback, forms & overlays (desktop)", W, H)
    b.text(br, 48, 34, "FAST CHAT · NOTEBOOK · 03 NATIVE STATES", 10.5, "accent-text", 600, "Geist Mono", ls=1.4)
    b.text(br, 44, 52, "Every state, same paper.", 56, "text-primary", 700, "Caveat")
    b.text(br, 48, 132, "Native component instances: Callout · Toast · Field · DialogPanel · OverlayPanel · Button · Badge · ProgressBar · Spinner · Skeleton · EmptyState.", 12.5, "text-secondary", 400, width=1300)
    # Callouts
    b.text(br, 48, 178, "A · CALLOUTS", 10, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, tone in enumerate(["Neutral", "Warning", "Danger", "Success"]):
        b.inst(br, "Callout", 48 + i * 336, 202, {"Tone": tone})
    # Toasts
    b.text(br, 48, 300, "B · TOASTS", 10, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, tone in enumerate(["Notice", "Error", "Success"]):
        b.inst(br, "Toast", 48 + i * 360, 324, {"Tone": tone})
    # Fields & controls
    b.text(br, 48, 400, "C · FORM FIELDS & CONTROLS", 10, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, st in enumerate(["Default", "Focused", "Error", "Disabled"]):
        b.inst(br, "Field", 48 + i * 312, 424, {"State": st})
    b.text(br, 48, 530, "BUTTONS — TONE × SIZE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, tone in enumerate(["Primary", "Secondary", "Subtle", "Ghost", "Danger"]):
        b.inst(br, "Button", 48 + i * 150, 552, {"Tone": tone, "Size": "Medium"})
    for i, (tone, size) in enumerate([("Primary", "Small"), ("Primary", "Large"), ("Primary", "Medium")]):
        b.inst(br, "Button", 48 + i * 148, 602, {"Tone": tone, "Size": size})
    b.inst(br, "Spinner", 800, 558, {"Size": "Medium"})
    b.inst(br, "Spinner", 846, 558, {"Size": "Small"})
    b.inst(br, "ProgressBar", 900, 566, {"Tone": "Accent", "Value": "TwoThirds"})
    b.inst(br, "ProgressBar", 1120, 566, {"Tone": "Warning", "Value": "Quarter"})
    b.text(br, 800, 600, "Password strength", 10, "text-tertiary", 400, "Geist Mono")
    b.text(br, 1120, 600, "Upload 64%", 10, "text-tertiary", 400, "Geist Mono")
    b.text(br, 48, 646, "SWITCH · CHECKBOX · INPUTS · BADGES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(br, "Switch", 48, 672, {"State": "On"})
    b.inst(br, "Switch", 100, 672, {"State": "Off"})
    b.inst(br, "Switch", 152, 672, {"State": "Disabled"})
    b.inst(br, "Checkbox", 220, 674, {"State": "Checked"})
    b.inst(br, "Checkbox", 248, 674, {"State": "Unchecked"})
    b.inst(br, "Checkbox", 276, 674, {"State": "Indeterminate"})
    b.inst(br, "SearchField", 330, 664, {"Variant": "Default"})
    b.inst(br, "RoomRow", 630, 660, {"State": "Active"})
    for i, (tone, style) in enumerate([("Neutral", "Soft"), ("Accent", "Soft"), ("Success", "Soft"), ("Warning", "Soft"), ("Danger", "Soft"), ("Accent", "Solid")]):
        b.inst(br, "Badge", 930 + (i % 3) * 82, 660 + (i // 3) * 30, {"Tone": tone, "Style": style})
    b.inst(br, "Tabs", 930, 730, {"State": "Active"})
    b.inst(br, "Tabs", 1060, 730, {"State": "Inactive"})
    # Skeleton & spinner-primitive loaders
    b.text(br, 48, 724, "D · LOADING STATES", 10, "text-tertiary", 600, "Geist Mono", ls=1)
    sk = b.frame(br, "Skeleton list card", 48, 748, 360, 148, fill="surface-1", stroke="border-subtle")
    b.inst(sk, "Skeleton", 16, 14, {"Variant": "Circle"})
    b.inst(sk, "Skeleton", 64, 18, {"Variant": "Row"})
    b.inst(sk, "Skeleton", 64, 42, {"Variant": "Row"})
    b.inst(sk, "Skeleton", 16, 78, {"Variant": "Block"})
    b.text(sk, 18, 136, "Loading messages…", 9.5, "text-tertiary", 500, "Geist Mono")
    b.inst(br, "EmptyState", 444, 748, {"Size": "Small"})
    b.inst(br, "EmptyState", 780, 748, {"Size": "Medium"})
    b.inst(br, "CardHeader", 1180, 764, {"Variant": "WithAction"})
    b.inst(br, "CardHeader", 1180, 846, {"Variant": "Default"})
    b.inst(br, "ProgressBar", 1180, 916, {"Tone": "Success", "Value": "Full"})
    # overlays
    b.text(br, 48, 984, "E · OVERLAYS & PANELS", 10, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(br, "DialogPanel", 48, 1010, {"Size": "Large"})
    b.inst(br, "DialogPanel", 720, 1010, {"Size": "Medium"})
    b.inst(br, "OverlayPanel", 1230, 1010, {"Size": "Small"})
    b.text(br, 48, 1310, "All colours and text resolve from the Notebook collection: Light page by default; switch page mode to Dark to re-render every state.", 10.5, "text-tertiary", 400, "Geist Mono")
    # ---------- Mobile
    MW, MH = 390, 1660
    mb = b.board("States · Mobile alerts, fields & overlays", MW, MH, x=1540, y=0)
    mobile_status(b, mb)
    mobile_header(b, mb, "States", "mobile · 390 × 844 system")
    b.inst(mb, "Callout", 16, 110, {"Tone": "Warning"})
    b.inst(mb, "Callout", 16, 196, {"Tone": "Danger"})
    b.inst(mb, "Callout", 16, 282, {"Tone": "Success"})
    b.inst(mb, "Callout", 16, 368, {"Tone": "Neutral"})
    b.inst(mb, "Toast", 16, 460, {"Tone": "Notice"})
    b.inst(mb, "Toast", 16, 514, {"Tone": "Error"})
    b.text(mb, 16, 592, "FORM FIELDS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    # mobile fields are 300 wide master; centre them
    for i, st in enumerate(["Default", "Focused", "Error", "Disabled"]):
        b.inst(mb, "Field", 45, 616 + i * 94, {"State": st})
    b.inst(mb, "Button", 16, 1016, {"Tone": "Primary", "Size": "Large"})
    b.inst(mb, "Button", 172, 1018, {"Tone": "Ghost", "Size": "Medium"})
    b.inst(mb, "Button", 16, 1074, {"Tone": "Danger", "Size": "Medium"})
    b.inst(mb, "Button", 144, 1074, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(mb, "EmptyState", 45, 1148, {"Size": "Small"})
    b.inst(mb, "OverlayPanel", 15, 1300, {"Size": "Small"})
    b.text(mb, 16, 1504, "DIALOG (480 master shown at 390 width)", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(mb, "DialogPanel", 8, 1530, {"Size": "Medium"})
    return b


# ------------------------------------------------------------------ group: auth & search
def auth_hero(b: B, board, x, y, w, h):
    panel = b.frame(board, "Auth hero", x, y, w, h, fill="surface-2", stroke="border-subtle", radius=16)
    b.text(panel, 28, 28, "FAST CHAT · STUDIO", 10, "text-accent-text" if False else "accent-text", 600, "Geist Mono", ls=1.4)
    b.text(panel, 24, 82, "Calm team chat,", 50, "text-primary", 700, "Caveat")
    b.text(panel, 24, 138, "written by hand.", 50, "text-primary", 700, "Caveat")
    b.text(panel, 28, 218, "Channels, threads, forum posts, docs and projects in one warm notebook. No noise, just the work.", 13, "text-secondary", 400, width=w - 56)
    b.inst(panel, "Card", 28, 286, {"Elevation": "Outlined", "Padding": "Medium"})
    b.inst(panel, "MessageBubble", 24, 442, {"Kind": "Mine"})
    b.inst(panel, "Callout", 28, 566, {"Tone": "Success"})
    return panel


def auth_form(b: B, board, x, y, title, subtitle, mode="signin"):
    card = b.frame(board, "Auth panel", x, y, 480, 610, fill="surface-1", stroke="border-subtle", radius=18)
    b.text(card, 36, 30, title, 30, "text-primary", 700, "Bricolage Grotesque")
    b.text(card, 36, 74, subtitle, 12.5, "text-secondary", 400, width=408)
    b.inst(card, "Field", 36, 128, {"State": "Focused" if mode == "signin" else "Default"})
    b.inst(card, "Field", 36, 234, {"State": "Default"})
    if mode == "signup":
        b.inst(card, "ProgressBar", 36, 332, {"Tone": "Warning", "Value": "Quarter"})
        b.text(card, 250, 328, "Password strength · fair", 9.5, "warning", 600, "Geist Mono")
    else:
        b.inst(card, "Checkbox", 36, 334, {"State": "Checked"})
        b.text(card, 62, 332, "Keep me signed in on this device", 11.5, "text-secondary", 400)
        b.text(card, 334, 332, "Forgot?", 11, "accent-text", 600)
    b.inst(card, "Button", 36, 376, {"Tone": "Primary", "Size": "Large"})
    b.rect(card, 36, 452, 408, 1, "border-subtle")
    b.text(card, 36, 470, "Continue with", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(card, "Button", 36, 492, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(card, "Button", 172, 492, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(card, "Kbd", 384, 496, {"Variant": "Combo"})
    b.text(card, 36, 560, "By continuing you agree to the Studio terms and privacy note.", 9.5, "text-tertiary", 400, width=408)
    return card


def group_auth(b: B):
    b.page("04 · Web & PC · Auth & Search")
    # Sign in web
    br = b.board("Auth · Sign in (web 1440)", 1440, 900)
    auth_hero(b, br, 48, 48, 640, 804)
    auth_form(b, br, 760, 112, "Welcome back", "Sign in to Studio · fast.chat. Your teams, channels and docs are waiting.", "signin")
    b.text(br, 760, 756, "No account yet?  Create one →", 11.5, "accent-text", 600)
    b.text(br, 760, 782, "SSO / passkeys are available for workspace owners.", 10, "text-tertiary", 400, "Geist Mono")
    # Create account web
    br2 = b.board("Auth · Create account (web 1440)", 1440, 900, x=1560, y=0)
    auth_hero(b, br2, 48, 48, 640, 804)
    auth_form(b, br2, 760, 112, "Create your account", "One workspace, six people, hand-cut clarity. Invite the rest after you arrive.", "signup")
    b.inst(br2, "Toast", 760, 760, {"Tone": "Notice"})
    # Mobile sign-in
    MW, MH = 390, 844
    m = b.board("Auth · Sign in (mobile)", MW, MH, x=0, y=1000)
    mobile_status(b, m)
    b.text(m, 24, 62, "Fast Chat", 40, "text-primary", 700, "Caveat")
    b.text(m, 24, 114, "Sign in to Studio", 22, "text-primary", 700, "Bricolage Grotesque")
    b.text(m, 24, 144, "Warm paper, sage ink. Pick up where you left off.", 11.5, "text-secondary", 400, width=342)
    b.inst(m, "Field", 24, 186, {"State": "Focused"})
    b.inst(m, "Field", 24, 286, {"State": "Default"})
    b.inst(m, "Checkbox", 24, 386, {"State": "Checked"})
    b.text(m, 50, 384, "Keep me signed in", 11.5, "text-secondary", 400)
    b.inst(m, "Button", 24, 428, {"Tone": "Primary", "Size": "Large"})
    b.rect(m, 24, 502, 342, 1, "border-subtle")
    b.inst(m, "Button", 24, 522, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(m, "Button", 166, 522, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(m, "Callout", 24, 584, {"Tone": "Neutral"})
    b.text(m, 24, 680, "Create an account →", 11.5, "accent-text", 600)
    # Mobile verify code
    m2 = b.board("Auth · Verify code (mobile)", MW, MH, x=440, y=1000)
    mobile_status(b, m2)
    tr = b.frame(m2, "Code header", 24, 94, 60, 60, fill="accent-soft", stroke="accent-border", radius=16)
    b.text(tr, 0, 12, "✉", 26, "accent-text", 500, align="center", width=60)
    b.text(m2, 24, 174, "Check your inbox", 26, "text-primary", 700, "Bricolage Grotesque")
    b.text(m2, 24, 212, "We sent a six-digit code to sofia@fast.chat. It expires in 10 minutes.", 12, "text-secondary", 400, width=342)
    for i in range(6):
        b.rect(m2, 24 + i * 58, 286, 48, 58, "surface-1", "accent-border" if i == 2 else "border-subtle", 10, sw=1.5 if i == 2 else 1)
        b.text(m2, 24 + i * 58, 302, ["4", "7", "", "", "", ""][i], 22, "text-primary", 600, "Geist Mono", align="center", width=48)
    b.inst(m2, "Button", 24, 380, {"Tone": "Primary", "Size": "Large"})
    b.text(m2, 24, 446, "Resend code in 0:42 · Use a different email", 11, "accent-text", 500, "Geist Mono")
    b.inst(m2, "Callout", 24, 490, {"Tone": "Warning"})
    b.inst(m2, "Toast", 24, 600, {"Tone": "Success"})
    # Search overlay desktop
    brs = b.board("Search · Global overlay (web 1440)", 1440, 900, x=1560, y=1000)
    # darkened workspace backdrop
    desk = b.frame(brs, "Backdrop workspace", 0, 0, 1440, 900, fill="surface-1", radius=0)
    b.rect(desk, 0, 0, 56, 900, "surface-2")
    b.rect(desk, 56, 0, 280, 900, "surface-2")
    b.rect(desk, 336, 0, 1104, 900, "surface-0")
    b.inst(brs, "Card", 440, 150, {"Elevation": "Outlined", "Padding": "Medium"})
    b.inst(brs, "Card", 800, 150, {"Elevation": "Outlined", "Padding": "Medium"})
    ov = b.frame(brs, "Search overlay panel", 450, 128, 540, 660, fill="surface-0", stroke="border-strong", radius=18)
    b.text(ov, 24, 22, "Search", 24, "text-primary", 700, "Bricolage Grotesque")
    b.rect(ov, 24, 64, 492, 40, "surface-1", "accent-border", 9, sw=1.5)
    b.text(ov, 38, 76, "⌕  design review", 12.5, "text-primary", 500)
    b.inst(ov, "Kbd", 458, 74, {"Variant": "Combo"})
    for i, (lbl, active) in enumerate([("All", "Selected"), ("Messages", "Unselected"), ("Channels", "Unselected"), ("Docs", "Unselected"), ("People", "Unselected")]):
        b.inst(ov, "SegmentedControl", 24 + i * 92, 122, {"State": active})
    b.text(ov, 24, 170, "CHANNELS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(ov, "SearchResultRow", 24, 190, {"State": "Active"})
    b.inst(ov, "SearchResultRow", 24, 254, {"State": "Inactive"})
    b.text(ov, 24, 330, "MESSAGES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    msg = b.frame(ov, "Result message", 24, 350, 492, 78, fill="surface-1", stroke="border-subtle", radius=10)
    b.inst(msg, "Avatar", 12, 14, {"Size": "Small"})
    b.text(msg, 50, 12, "Sofia Almeida · #design", 10.5, "accent-text", 600, "Geist Mono")
    b.text(msg, 50, 32, "Bringing the Notebook light pass — sage ink and dotted paper.", 12, "text-primary", 400, width=420)
    msg2 = b.frame(ov, "Result doc", 24, 438, 492, 76, fill="surface-1", stroke="border-subtle", radius=10)
    b.text(msg2, 14, 12, "DOCS · Notebook pass.pdf", 10.5, "accent-text", 600, "Geist Mono")
    b.text(msg2, 14, 32, "Design review notes, hand-cut radii and component parity list.", 12, "text-primary", 400, width=450)
    b.inst(ov, "EmptyState", 90, 534, {"Size": "Small"})
    # Mobile search results
    ms = b.board("Search · Results (mobile)", MW, MH, x=880, y=1000)
    mobile_status(b, ms)
    b.rect(ms, 16, 44, 358, 40, "surface-1", "accent-border", 10, sw=1.5)
    b.text(ms, 30, 56, "⌕  design review", 13, "text-primary", 500)
    b.text(ms, 320, 58, "Cancel", 11.5, "accent-text", 600)
    b.inst(ms, "SegmentedControl", 16, 100, {"State": "Selected"})
    b.inst(ms, "SegmentedControl", 108, 100, {"State": "Unselected"})
    b.inst(ms, "SegmentedControl", 200, 100, {"State": "Unselected"})
    b.text(ms, 16, 150, "CHANNELS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(ms, "RoomRow", 16, 172, {"State": "Active"})
    b.inst(ms, "RoomRow", 16, 216, {"State": "Unread"})
    b.text(ms, 16, 274, "MESSAGES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    mc = b.frame(ms, "Mobile result message", 16, 294, 358, 96, fill="surface-1", stroke="border-subtle", radius=10)
    b.inst(mc, "Avatar", 12, 12, {"Size": "Small"})
    b.text(mc, 50, 10, "Sofia · #design", 10, "accent-text", 600, "Geist Mono")
    b.text(mc, 50, 28, "Bringing the Notebook light pass — sage ink and dotted paper.", 12, "text-primary", 400, width=290)
    b.text(mc, 50, 66, "22:14 · reply in thread", 9, "text-tertiary", 400, "Geist Mono")
    mc2 = b.frame(ms, "Mobile result doc", 16, 402, 358, 82, fill="surface-1", stroke="border-subtle", radius=10)
    b.text(mc2, 12, 12, "DOCS · Notebook pass.pdf", 10, "accent-text", 600, "Geist Mono")
    b.text(mc2, 12, 32, "Design review notes, hand-cut radii and component parity list.", 12, "text-primary", 400, width=330)
    b.inst(ms, "EmptyState", 45, 512, {"Size": "Small"})
    return b


# ------------------------------------------------------------------ group: chat
def message_list(b: B, parent, x, y, width=680, mine_x=356):
    # day divider centred inside width
    b.inst(parent, "DayDivider", x + (width - 320) // 2, y, {"Variant": "Line"})
    b.inst(parent, "AvatarStack", x, y + 32, {"Count": "Three"})
    b.inst(parent, "TypingIndicator", x + 140, y + 38, {"Variant": "Default"})
    b.inst(parent, "MessageBubble", x, y + 80, {"Kind": "Other"})
    b.inst(parent, "MessageBubble", x + mine_x, y + 196, {"Kind": "Mine"})
    b.inst(parent, "MessageBubble", x, y + 312, {"Kind": "Compact"})
    b.inst(parent, "MessageBubble", x + mine_x, y + 392, {"Kind": "Mine"})
    b.inst(parent, "MessageBubble", x, y + 512, {"Kind": "Deleted"})
    b.inst(parent, "Avatar", x, y + 574, {"Size": "Large"})
    b.text(parent, x + 60, y + 576, "Sofia Almeida", 13, "text-primary", 600)
    b.text(parent, x + 60, y + 596, "Online · replies in ~2m", 10, "text-tertiary", 400, "Geist Mono")
    b.inst(parent, "LabelChip", x + mine_x + 80, y + 578, {"Variant": "Selected"})
    b.inst(parent, "LabelChip", x + mine_x, y + 578, {"Variant": "Default"})


def chat_desktop(b: B, name, dark=False, x=0, y=0, kind="default"):
    W, H = 1440, 900
    br = b.board(name, W, H, x=x, y=y, dark=dark)
    sh = desktop_shell(b, br, W, H, title="# design", subtitle="Design critique & hand-cut UI notes · 6 members", dark=dark)
    hx = sh["hx"]
    if kind == "default":
        # right context pane
        b.rect(br, hx + 704, 68, 1, H - 68, "border-subtle")
        b.inst(br, "ChatHeader", hx + 16, 88, {"Variant": "Channel"})
        message_list(b, br, hx + 24, 164, width=660, mine_x=340)
        b.inst(br, "Composer", hx + 80, 744, {"Variant": "Default"})
        # right pane
        rx = hx + 720
        b.text(br, rx + 16, 88, "DETAILS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        b.inst(br, "CardHeader", rx + 8, 106, {"Variant": "WithAction"})
        b.inst(br, "Card", rx + 12, 176, {"Elevation": "Outlined", "Padding": "Medium"})
        b.text(br, rx + 16, 326, "MEMBERS · 6", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        b.inst(br, "UserRow", rx + 16, 346, {"State": "Online"})
        b.inst(br, "UserRow", rx + 16, 402, {"State": "Away"})
        b.inst(br, "UserRow", rx + 16, 458, {"State": "Offline"})
        b.inst(br, "LabelChip", rx + 16, 536, {"Variant": "Selected"})
        b.inst(br, "LabelChip", rx + 108, 536, {"Variant": "Default"})
        b.inst(br, "Callout", rx + 16, 580, {"Tone": "Neutral"}) if False else None
    elif kind == "thread":
        b.inst(br, "ChatHeader", hx + 16, 88, {"Variant": "Channel"})
        # left chat column narrower
        b.inst(br, "MessageBubble", hx + 24, 176, {"Kind": "Other"})
        b.inst(br, "MessageBubble", hx + 280, 292, {"Kind": "Mine"})
        b.inst(br, "MessageBubble", hx + 24, 408, {"Kind": "Compact"})
        b.inst(br, "MessageBubble", hx + 24, 520, {"Kind": "Deleted"})
        b.inst(br, "Composer", hx + 70, 744, {"Variant": "Default"})
        # thread panel
        tx = hx + 560
        b.rect(br, tx, 68, 1, H - 68, "border-subtle")
        b.text(br, tx + 20, 88, "THREAD · 4 REPLIES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        b.inst(br, "MessageBubble", tx + 16, 108, {"Kind": "Other"})
        b.inst(br, "Avatar", tx + 20, 230, {"Size": "Medium"})
        b.text(br, tx + 66, 232, "Maya Chen", 12, "text-primary", 600)
        b.text(br, tx + 66, 250, "Friday works — I'll bring the dotted paper mockups.", 11.5, "text-secondary", 400, width=380)
        b.inst(br, "Avatar", tx + 20, 300, {"Size": "Medium"})
        b.text(br, tx + 66, 302, "Jonas Park", 12, "text-primary", 600)
        b.text(br, tx + 66, 320, "Added the parity labels to the overview.", 11.5, "text-secondary", 400, width=380)
        b.inst(br, "Reaction", tx + 20, 372, {}) if "Reaction" in IDS else None
        b.inst(br, "LabelChip", tx + 20, 408, {"Variant": "Selected"})
        b.inst(br, "LabelChip", tx + 116, 408, {"Variant": "Default"})
        b.inst(br, "Callout", tx + 20, 456, {"Tone": "Neutral"})
        b.inst(br, "Composer", tx + 28, 744, {"Variant": "Reply"})
    elif kind == "empty":
        b.inst(br, "ChatHeader", hx + 16, 88, {"Variant": "Channel"})
        b.inst(br, "EmptyState", hx + 220, 244, {"Size": "Medium"})
        b.inst(br, "Button", hx + 470, 478, {"Tone": "Primary", "Size": "Large"})
        b.inst(br, "Composer", hx + 80, 744, {"Variant": "Default"})
        b.inst(br, "Callout", hx + 630, 760, {"Tone": "Neutral"}) if False else None
    return br



def mobile_composer(b: B, board, reply=False):
    box = b.frame(board, "Mobile composer dock", 0, 700, 390, 144, fill="surface-1", radius=0, clip=True)
    b.rect(box, 0, 0, 390, 1, "border-subtle")
    card = b.frame(box, "Mobile composer", 12, 14, 366, 106, fill="surface-1", stroke="border-subtle", radius=14)
    if reply:
        b.text(card, 14, 10, "↩ Replying to Sofia Almeida", 10.5, "accent-text", 600, "Geist Mono")
        b.text(card, 14, 34, "Bringing the Notebook light pass — sage ink and dotted paper.", 11.5, "text-primary", 400, width=328)
    else:
        b.text(card, 14, 16, "Message #design", 12, "text-tertiary", 400)
        b.text(card, 14, 38, "Enter to send · Shift+Enter newline", 9, "text-tertiary", 400, "Geist Mono")
    b.inst(card, "IconButton", 8, 68, {"Variant": "Ghost"})
    b.inst(card, "IconButton", 48, 68, {"Variant": "Ghost"})
    b.inst(card, "Button", 270, 68, {"Tone": "Primary", "Size": "Small"})
    b.inst(card, "Kbd", 226, 70, {"Variant": "Keycap"})
    return box


def mobile_chat(b: B, name, x=0, y=0, kind="chat", dark=False):
    MW, MH = 390, 844
    br = b.board(name, MW, MH, x=x, y=y, dark=dark)
    mobile_status(b, br, dark)
    if kind == "chat":
        # compact channel header
        b.rect(br, 16, 42, 34, 34, "accent-soft", "accent-border", 10)
        b.text(br, 16, 50, "#", 18, "accent-text", 600, "Bricolage Grotesque", align="center", width=34)
        b.text(br, 60, 38, "design", 19, "text-primary", 700, "Bricolage Grotesque")
        b.text(br, 60, 62, "3 online · Design critique", 9.5, "text-tertiary", 400, "Geist Mono")
        b.inst(br, "IconButton", 286, 38, {"Variant": "Ghost"})
        b.text(br, 292, 42, "⋯", 16, "text-secondary", 500, "Geist Mono")
        b.inst(br, "AvatarStack", 322, 42, {"Count": "Three"}) if False else None
        b.rect(br, 0, 88, 390, 1, "border-subtle")
        b.inst(br, "DayDivider", 35, 100, {"Variant": "Line"})
        b.inst(br, "MessageBubble", 12, 142, {"Kind": "Other"})
        b.inst(br, "MessageBubble", 78, 262, {"Kind": "Mine"})
        b.inst(br, "MessageBubble", 12, 374, {"Kind": "Compact"})
        b.inst(br, "MessageBubble", 78, 444, {"Kind": "Mine"})
        b.inst(br, "TypingIndicator", 16, 580, {"Variant": "Default"})
        mobile_composer(b, br)
    elif kind == "thread":
        mobile_status(b, br, dark)
        mobile_header(b, br, "Thread", "#design · 4 replies", right_text="⋯", back=True)
        b.inst(br, "MessageBubble", 16, 104, {"Kind": "Other"})
        b.inst(br, "Avatar", 20, 224, {"Size": "Medium"})
        b.text(br, 66, 226, "Maya Chen", 12, "text-primary", 600)
        b.text(br, 66, 246, "Friday works — I'll bring the dotted paper mockups.", 11.5, "text-secondary", 400, width=290)
        b.inst(br, "Avatar", 20, 296, {"Size": "Medium"})
        b.text(br, 66, 298, "Jonas Park", 12, "text-primary", 600)
        b.text(br, 66, 318, "Added the parity labels to the overview.", 11.5, "text-secondary", 400, width=290)
        b.inst(br, "LabelChip", 20, 372, {"Variant": "Selected"})
        b.inst(br, "LabelChip", 118, 372, {"Variant": "Default"})
        b.inst(br, "Callout", 12, 424, {"Tone": "Neutral"})
        mobile_composer(b, br, reply=True)
    elif kind == "empty":
        mobile_status(b, br, dark)
        mobile_header(b, br, "design", "Channel · 6 members", right_text="⋯")
        b.inst(br, "EmptyState", 15, 224, {"Size": "Medium"})
        mobile_composer(b, br)
    elif kind == "list":
        mobile_status(b, br, dark)
        mobile_header(b, br, "Chat", "Studio · 6 online", right_text="＋")
        b.inst(br, "SearchField", 16, 104, {"Variant": "Default"})
        b.text(br, 16, 158, "CHANNELS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        for i, st in enumerate(["Active", "Unread", "Muted", "Muted"]):
            b.inst(br, "RoomRow", 16, 180 + i * 46, {"State": st})
        b.text(br, 16, 380, "DIRECT MESSAGES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        for i, st in enumerate(["Online", "Away", "Offline"]):
            b.inst(br, "UserRow", 16, 404 + i * 58, {"State": st})
        b.inst(br, "Callout", 16, 604, {"Tone": "Warning"})
        mobile_tabs(b, br, "Chat", 780, dark)
    return br


def group_chat(b: B):
    b.page("05 · Chat")
    chat_desktop(b, "Chat · #general (desktop, light)", dark=False, x=0, kind="default")
    chat_desktop(b, "Chat · #general (desktop, Notebook dark)", dark=True, x=1560, kind="default")
    chat_desktop(b, "Chat · Thread & replies (desktop)", x=0, y=1000, kind="thread")
    chat_desktop(b, "Chat · Empty channel (desktop)", x=1560, y=1000, kind="empty")
    mobile_chat(b, "Chat · #general (mobile)", x=0, y=2000, kind="chat")
    mobile_chat(b, "Chat · Thread & replies (mobile)", x=470, y=2000, kind="thread")
    mobile_chat(b, "Chat · Empty channel (mobile)", x=940, y=2000, kind="empty")
    mobile_chat(b, "Chat · Channel list (mobile)", x=1410, y=2000, kind="list")
    return b


# ------------------------------------------------------------------ group: forum
def forum_shell(b: B, board, title, sub):
    return desktop_shell(b, board, 1440, 900, title=title, subtitle=sub)


def post_card(b: B, parent, x, y, w, title, body, author="Sofia Almeida", tag="design", votes="24", answers="6", meta="Design · 2h ago", pinned=False, solved=False):
    card = b.frame(parent, f"Post · {title[:24]}", x, y, w, 152, fill="surface-1", stroke="border-subtle", radius=12)
    b.inst(card, "Avatar", 16, 16, {"Size": "Medium"})
    b.text(card, 60, 14, author, 11.5, "text-primary", 600)
    b.text(card, 60, 32, meta, 9.5, "text-tertiary", 400, "Geist Mono")
    if pinned:
        b.inst(card, "Badge", w - 80, 14, {"Tone": "Accent", "Style": "Soft"})
    b.text(card, 16, 62, title, 16, "text-primary", 700, "Bricolage Grotesque", width=w - 32)
    b.text(card, 16, 88, body, 11.5, "text-secondary", 400, width=w - 150)
    b.inst(card, "LabelChip", 16, 118, {"Variant": "Selected"})
    if solved:
        b.inst(card, "LabelChip", 112, 118, {"Variant": "Default"})
    b.text(card, w - 112, 58, f"{votes}", 18, "text-primary", 700, "Bricolage Grotesque", align="center", width=44)
    b.text(card, w - 112, 82, "VOTES", 8, "text-tertiary", 600, "Geist Mono", align="center", width=44)
    b.text(card, w - 56, 58, f"{answers}", 18, "accent-text", 700, "Bricolage Grotesque", align="center", width=44)
    b.text(card, w - 56, 82, "REPLIES", 8, "text-tertiary", 600, "Geist Mono", align="center", width=44)
    return card



def cta(b: B, parent, x, y, w, label):
    b.rect(parent, x, y, w, 34, "accent", None, 9)
    b.text(parent, x, y + 9, label, 12, "text-on-accent", 600, "Geist", align="center", width=w)


def custom_page_header(b: B, parent, x, y, title, sub, action=None, action_w=132):
    b.text(parent, x, y, title, 28, "text-primary", 700, "Bricolage Grotesque")
    b.text(parent, x, y + 40, sub, 12.5, "text-secondary", 400, width=560)
    if action:
        cta(b, parent, x + 600 - action_w, y + 4, action_w, action)


def group_forum(b: B):
    b.page("06 · Forum")
    # feed desktop
    br = b.board("Forum · All posts (web 1440)", 1440, 900)
    sh = desktop_shell(b, br, 1440, 900, title="Forum", subtitle="Questions, decisions and field notes from Studio")
    hx = sh["hx"]
    custom_page_header(b, br, hx + 24, 88, "Forum", "Questions, decisions and field notes from Studio", "New post", 108)
    b.rect(br, hx + 24, 174, 680, 40, "surface-1", "border-subtle", 9)
    b.text(br, hx + 38, 186, "⌕  Search discussions, tags, people", 12, "text-tertiary", 400)
    b.inst(br, "Tabs", hx + 24, 230, {"State": "Active"})
    b.inst(br, "Tabs", hx + 152, 230, {"State": "Inactive"})
    b.inst(br, "Tabs", hx + 280, 230, {"State": "WithCount"})
    b.inst(br, "SegmentedControl", hx + 540, 234, {"State": "Selected"})
    b.inst(br, "SegmentedControl", hx + 626, 234, {"State": "Unselected"})
    post_card(b, br, hx + 24, 286, 680, "How should Notebook handle hand-cut radii in dense lists?", "Spacing gets noisy when every card keeps its asymmetric corner. Are we flattening radii at row level?", "Maya Chen", "design", "32", "9", "Design · 12m ago", pinned=True)
    post_card(b, br, hx + 24, 450, 680, "Show & tell: Notebook dashboard with dotted paper grid", "Sharing the first pass of the workspace overview. Tokens are mapped to the new Notebook collection.", "Sofia Almeida", "show", "48", "14", "Show & tell · 1h ago", solved=True)
    post_card(b, br, hx + 24, 614, 680, "Bug: voting rail wraps under the title on 390px", "Repro on mobile Safari when a post title is longer than two lines. The rail pins to the right instead of stacking.", "Jonas Park", "bug", "19", "3", "Bugs · 3h ago")
    # right rail
    rx = hx + 740
    b.text(br, rx, 94, "COMMUNITIES", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(br, "RoomRow", rx, 116, {"State": "Active"})
    b.inst(br, "RoomRow", rx, 160, {"State": "Muted"})
    b.inst(br, "RoomRow", rx, 204, {"State": "Unread"})
    b.inst(br, "LabelChip", rx, 268, {"Variant": "Default"})
    b.inst(br, "LabelChip", rx + 96, 268, {"Variant": "Selected"})
    b.inst(br, "LabelChip", rx + 192, 268, {"Variant": "Warning"})
    b.inst(br, "Callout", rx, 322, {"Tone": "Neutral"})
    b.inst(br, "CardHeader", rx, 424, {"Variant": "Default"})
    b.inst(br, "Card", rx, 488, {"Elevation": "Outlined", "Padding": "Medium"})
    # post detail desktop
    br2 = b.board("Forum · Post detail & replies (web 1440)", 1440, 900, x=1560, y=0)
    sh = desktop_shell(b, br2, 1440, 900, title="Forum", subtitle="Design · question · 9 replies")
    hx = sh["hx"]
    post = b.frame(br2, "Post body", hx + 24, 88, 820, 268, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(post, 24, 20, "HOW SHOULD NOTEBOOK HANDLE HAND-CUT RADII IN DENSE LISTS?", 9.5, "accent-text", 600, "Geist Mono", ls=1)
    b.text(post, 24, 44, "How should Notebook handle hand-cut radii in dense lists?", 24, "text-primary", 700, "Bricolage Grotesque", width=770)
    b.text(post, 24, 106, "Spacing gets noisy when every card keeps its asymmetric corner. We keep hand-cut on primary surfaces, but rows at 32–40px use tight uniform radii so the list stays scannable.", 12.5, "text-secondary", 400, width=770)
    b.inst(post, "LabelChip", 24, 176, {"Variant": "Selected"})
    b.inst(post, "LabelChip", 122, 176, {"Variant": "Default"})
    b.inst(post, "PriorityBadge", 220, 178, {"Priority": "High"})
    b.inst(post, "AvatarStack", 24, 218, {"Count": "Four"})
    b.inst(post, "Badge", 190, 224, {"Tone": "Success", "Style": "Dot"})
    b.text(post, 270, 226, "Sofia marked this as answered", 10.5, "text-tertiary", 400, "Geist Mono")
    # votes rail card
    vr = b.frame(br2, "Vote rail", hx + 860, 88, 64, 120, fill="surface-1", stroke="border-subtle", radius=12)
    b.text(vr, 0, 10, "▲", 16, "text-tertiary", 600, align="center", width=64)
    b.text(vr, 0, 36, "32", 22, "text-primary", 700, "Bricolage Grotesque", align="center", width=64)
    b.text(vr, 0, 72, "▼", 16, "text-tertiary", 600, align="center", width=64)
    b.inst(br2, "SearchField", hx + 936, 88, {"Variant": "Default"}) if False else None
    # replies
    b.text(br2, hx + 24, 382, "9 REPLIES · SORTED BY BEST", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    replies = [("Maya Chen", "Keep hand-cut radii on surfaces over 96px; flatten rows to 7px smooth. That is the pattern in the Notebook library.", "Best answer", True),
               ("Jonas Park", "Agree. Sidebar rows already use tight corners and the dense task list reads much faster.", None, False),
               ("Alex Kim", "Could we cap smoothing at 0 for anything with two adjacent borders? Looks cleaner on the dark board.", None, False)]
    for i, (who, msg, badge, best) in enumerate(replies):
        cy = 404 + i * 112
        card = b.frame(br2, f"Comment · {who}", hx + 24, cy, 680, 98, fill="surface-1", stroke="accent-border" if best else "border-subtle", radius=12, sw=1.5 if best else 1)
        b.inst(card, "Avatar", 14, 14, {"Size": "Medium"})
        b.text(card, 58, 12, who, 12, "text-primary", 600)
        b.text(card, 58, 30, "2h ago" if i == 0 else "1h ago", 9, "text-tertiary", 400, "Geist Mono")
        b.text(card, 58, 52, msg, 11.5, "text-secondary", 400, width=590)
        if best:
            b.inst(card, "Badge", 590, 12, {"Tone": "Success", "Style": "Soft"})
    b.inst(br2, "Composer", hx + 104, 748, {"Variant": "Reply"})
    # right rail
    rx = hx + 740
    b.text(br2, rx, 94, "TOP CONTRIBUTORS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(br2, "UserRow", rx, 116, {"State": "Online"})
    b.inst(br2, "UserRow", rx, 174, {"State": "Away"})
    b.inst(br2, "UserRow", rx, 232, {"State": "Offline"})
    b.inst(br2, "Callout", rx, 304, {"Tone": "Success"})
    b.inst(br2, "Button", rx + 110, 396, {"Tone": "Primary", "Size": "Medium"})
    # New post desktop
    br3 = b.board("Forum · New post (web 1440)", 1440, 900, x=0, y=1000)
    bg = b.frame(br3, "New post backdrop", 0, 0, 1440, 900, fill="surface-2", radius=0)
    dialog = b.frame(br3, "New post dialog", 380, 82, 680, 736, fill="surface-1", stroke="border-border" if False else "border-strong", radius=18)
    b.text(dialog, 28, 24, "Start a discussion", 26, "text-primary", 700, "Bricolage Grotesque")
    b.text(dialog, 28, 62, "Ask a question or share what you built. Markdown and code blocks are supported.", 12, "text-secondary", 400, width=620)
    b.text(dialog, 28, 112, "TITLE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(dialog, "Field", 28, 132, {"State": "Focused"})
    b.text(dialog, 360, 132, "DISCUSSION TYPE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(dialog, "SegmentedControl", 360, 154, {"State": "Selected"})
    b.inst(dialog, "SegmentedControl", 446, 154, {"State": "Unselected"})
    b.inst(dialog, "SegmentedControl", 532, 154, {"State": "Unselected"})
    b.text(dialog, 28, 230, "BODY", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    body = b.frame(dialog, "Body editor", 28, 250, 624, 208, fill="surface-1", stroke="border-subtle", radius=10)
    b.text(body, 16, 14, "What should we know? Add context, screenshots or steps to reproduce…", 12, "text-tertiary", 400, width=590)
    b.text(body, 16, 184, "Write  ·  Preview", 10.5, "text-tertiary", 500, "Geist Mono")
    b.text(dialog, 28, 482, "TAGS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (chip, var) in enumerate([("design", "Selected"), ("notebook", "Default"), ("show & tell", "Default"), ("bug", "Warning")]):
        b.inst(dialog, "LabelChip" if i != 3 else "LabelChip", 28 + i * 98, 504, {"Variant": var})
    b.inst(dialog, "Callout", 28, 552, {"Tone": "Neutral"})
    b.inst(dialog, "Button", 434, 664, {"Tone": "Ghost", "Size": "Medium"})
    b.inst(dialog, "Button", 542, 664, {"Tone": "Primary", "Size": "Large"})
    # mobile feed
    MW, MH = 390, 844
    m = b.board("Forum · All posts (mobile)", MW, MH, x=1560, y=1000)
    mobile_status(b, m)
    mobile_header(b, m, "Forum", "Studio · design", right_text="＋")
    b.inst(m, "SearchField", 16, 102, {"Variant": "Default"})
    b.inst(m, "SegmentedControl", 16, 152, {"State": "Selected"})
    b.inst(m, "SegmentedControl", 110, 152, {"State": "Unselected"})
    b.inst(m, "SegmentedControl", 204, 152, {"State": "Unselected"})
    b.inst(m, "LabelChip", 16, 196, {"Variant": "Selected"})
    b.inst(m, "LabelChip", 114, 196, {"Variant": "Default"})
    b.inst(m, "LabelChip", 212, 196, {"Variant": "Warning"})
    posts = [("How should Notebook handle hand-cut radii in dense lists?", "Maya Chen", "32", "9", True),
             ("Show & tell: Notebook dashboard with dotted paper grid", "Sofia Almeida", "48", "14", False),
             ("Bug: voting rail wraps under the title on 390px", "Jonas Park", "19", "3", False)]
    for i, (title, who, v, r, solved) in enumerate(posts):
        cy = 240 + i * 164
        c = b.frame(m, f"Mobile post · {who}", 16, cy, 358, 146, fill="surface-1", stroke="border-subtle", radius=12)
        b.inst(c, "Avatar", 12, 12, {"Size": "Small"})
        b.text(c, 48, 10, who, 11, "text-primary", 600)
        b.text(c, 48, 26, "Design · 2h", 9, "text-tertiary", 400, "Geist Mono")
        b.text(c, 12, 52, title, 14, "text-primary", 700, "Bricolage Grotesque", width=330)
        b.text(c, 12, 98, "▲ " + v + "   ✦ " + r + " replies", 10, "accent-text", 600, "Geist Mono")
        b.inst(c, "Badge", 264, 92, {"Tone": "Success" if solved else "Neutral", "Style": "Soft"}) if False else None
        b.inst(c, "LabelChip", 240, 108, {"Variant": "Selected" if solved else "Default"})
    mobile_tabs(b, m, "Forum", 780)
    # mobile thread
    mt = b.board("Forum · Thread & replies (mobile)", MW, MH, x=2010, y=1000)
    mobile_status(b, mt)
    mobile_header(b, mt, "Thread", "Design · 9 replies", right_text="⋯", back=True)
    b.text(mt, 16, 106, "How should Notebook handle hand-cut radii in dense lists?", 18, "text-primary", 700, "Bricolage Grotesque", width=358)
    b.text(mt, 16, 170, "Keep hand-cut radii on primary surfaces; flatten rows to tight uniform corners.", 12, "text-secondary", 400, width=358)
    b.inst(mt, "Avatar", 16, 236, {"Size": "Medium"})
    b.text(mt, 60, 238, "Maya Chen · Best answer", 11, "accent-text", 600, "Geist Mono")
    c = b.frame(mt, "Mobile answer", 16, 276, 358, 94, fill="accent-soft", stroke="accent-border", radius=12)
    b.text(c, 14, 14, "Keep hand-cut radii on surfaces over 96px; flatten rows to 7px smooth. That is the pattern in the Notebook library.", 11.5, "text-secondary", 400, width=330)
    b.inst(mt, "Avatar", 16, 392, {"Size": "Medium"})
    b.text(mt, 60, 394, "Jonas Park · 1h ago", 11, "text-tertiary", 500, "Geist Mono")
    c2 = b.frame(mt, "Mobile reply", 16, 430, 358, 78, fill="surface-1", stroke="border-subtle", radius=12)
    b.text(c2, 14, 14, "Agree. Sidebar rows already use tight corners and the dense task list reads much faster.", 11.5, "text-secondary", 400, width=330)
    b.inst(mt, "LabelChip", 16, 528, {"Variant": "Selected"})
    b.inst(mt, "LabelChip", 114, 528, {"Variant": "Default"})
    b.inst(mt, "Callout", 16, 574, {"Tone": "Neutral"})
    box = b.frame(mt, "Reply dock", 0, 700, 390, 144, fill="surface-1", radius=0)
    b.rect(box, 0, 0, 390, 1, "border-subtle")
    b.inst(box, "Composer", 8, 14, {"Variant": "Reply"})
    return b


# ------------------------------------------------------------------ group: docs
def docs_sidebar(b: B, board, x, y, w, h, active="Notebook pass"):
    side = b.frame(board, "Docs sidebar", x, y, w, h, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(side, 18, 16, "Fast Chat Docs", 22, "text-primary", 700, "Caveat")
    b.inst(side, "SearchField", 0, 56, {"Variant": "Default"}) if False else None
    b.rect(side, 18, 56, w - 36, 34, "surface-2", "border-subtle", 8)
    b.text(side, 30, 66, "⌕  Search docs", 11, "text-tertiary", 400)
    b.text(side, 18, 112, "STUDIO SPACE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    items = [("Studio handbook", "Folder · 12 pages"), ("Notebook pass", "Edited 2m ago"), ("Design critique notes", "Edited today"), ("Onboarding checklist", "Edited Mon"), ("Release notes", "Edited last week")]
    for i, (title, sub) in enumerate(items):
        cy = 136 + i * 54
        col = "accent-text" if title == active else "text-primary"
        b.rect(side, 12, cy, w - 24, 46, "accent-soft" if title == active else None, "accent-border" if title == active else None, 9)
        b.text(side, 24, cy + 7, ("▤  " if i == 0 else "　") + title, 12, col, 600 if title == active else 500, width=w - 44)
        b.text(side, 42 if i else 24, cy + 25, sub, 9.5, "text-tertiary", 400, "Geist Mono")
    b.inst(side, "Callout", 8, h - 92, {"Tone": "Neutral"}) if False else None
    return side


def docs_toolbar(b: B, parent, x, y, w):
    tb = b.frame(parent, "Editor toolbar", x, y, w, 42, fill="surface-1", stroke="border-subtle", radius=10)
    b.text(tb, 14, 13, "B   I   U   S   “ ”   ‹›   ≡   ▦   ƒx", 12, "text-secondary", 500, "Geist Mono")
    b.inst(tb, "Badge", w - 150, 10, {"Tone": "Success", "Style": "Dot"})
    b.text(tb, w - 70, 14, "Saved", 10, "text-tertiary", 500, "Geist Mono")
    return tb


def docs_editor_body(b: B, parent, x, y, w, h):
    page = b.frame(parent, "Editor page", x, y, w, h, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(page, 36, 24, "STUDIO HANDBOOK / DESIGN / NOTEBOOK PASS", 9.5, "accent-text", 600, "Geist Mono", ls=1)
    b.text(page, 36, 46, "Notebook pass", 34, "text-primary", 700, "Bricolage Grotesque")
    b.text(page, 36, 96, "Tokens, component parity and hand-cut surfaces for the Notebook theme. Edited by Sofia Almeida · 2m ago", 11, "text-tertiary", 400, "Geist Mono")
    b.rect(page, 36, 124, w - 72, 1, "border-subtle")
    b.text(page, 36, 144, "Warm paper, sage ink.", 30, "text-primary", 700, "Caveat")
    b.text(page, 36, 190, "Notebook is a hand-cut design system built for long conversations and calm collaboration. Every surface sits on dotted paper; radii are intentionally asymmetric and focus rings use dashed borders.", 12.5, "text-secondary", 400, width=w - 72)
    b.text(page, 36, 268, "1 · Colour", 18, "text-primary", 700, "Bricolage Grotesque")
    for i, (bg, label) in enumerate([("accent-soft", "accent-soft"), ("surface-2", "surface-2"), ("warning-soft", "warning-soft"), ("danger-soft", "danger-soft")]):
        bx = 36 + i * 126
        b.rect(page, bx, 300, 116, 46, bg, "border-subtle", 8)
        b.text(page, bx + 8, 354, label, 9, "text-tertiary", 500, "Geist Mono")
    b.inst(page, "Callout", 36, 386, {"Tone": "Neutral"})
    b.text(page, 36, 480, "2 · Components", 18, "text-primary", 700, "Bricolage Grotesque")
    b.inst(page, "Table", 36, 516, {}) if "Table" in IDS else None
    rows = [("Button", "Tone × Size", "Primary / Secondary / Subtle / Ghost / Danger"), ("MessageBubble", "Kind", "Mine / Other / Compact / Deleted"), ("Field", "State", "Default / Focused / Error / Disabled")]
    for i, (name, axes, vals) in enumerate(rows):
        ry = 514 + i * 42
        b.rect(page, 36, ry, w - 72, 36, "surface-0" if i % 2 == 0 else None, "border-subtle", 7)
        b.text(page, 48, ry + 10, name, 11, "text-primary", 600, "Geist Mono")
        b.text(page, 190, ry + 10, axes, 10.5, "text-tertiary", 500, "Geist Mono")
        b.text(page, 300, ry + 10, vals, 11, "text-secondary", 400)
    b.inst(page, "AttachmentCard", 36, 666, {"State": "Ready"})
    b.inst(page, "LabelChip", 350, 672, {"Variant": "Selected"})
    b.text(page, 36, h - 36, "Write in Markdown · slash commands · drag blocks", 9.5, "text-tertiary", 400, "Geist Mono")
    return page


def docs_outline(b: B, parent, x, y, w, h):
    out = b.frame(parent, "Outline & comments", x, y, w, h, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(out, 18, 18, "ON THIS PAGE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    toc = [("Warm paper, sage ink.", 0), ("1 · Colour", 0), ("2 · Components", 0), ("3 · Motion", 0), ("4 · Accessibility", 0)]
    for i, (txt, lvl) in enumerate(toc):
        b.text(out, 18 + lvl, 46 + i * 30, txt, 11.5, "accent-text" if i == 2 else "text-secondary", 600 if i == 2 else 500)
    b.rect(out, 18, 216, w - 36, 1, "border-subtle")
    b.text(out, 18, 232, "COMMENTS · 2", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (who, msg) in enumerate([("Maya Chen", "Can we add the focus ring spec here?"), ("Jonas Park", "Link to the parity manifest.")]):
        cy = 256 + i * 86
        c = b.frame(out, "Doc comment", 12, cy, w - 24, 74, fill="surface-0", stroke="border-subtle", radius=10)
        b.inst(c, "Avatar", 10, 10, {"Size": "Small"})
        b.text(c, 46, 8, who, 10.5, "text-primary", 600)
        b.text(c, 10, 34, msg, 11, "text-secondary", 400, width=w - 50)
    b.inst(out, "Callout", 8, h - 100, {"Tone": "Warning"}) if False else None
    b.inst(out, "EmptyState", 8, 462, {"Size": "Small"}) if False else None
    return out


def group_docs(b: B):
    b.page("07 · Docs")
    # Home
    br = b.board("Docs · Home & recent (web 1440)", 1440, 900)
    sh = desktop_shell(b, br, 1440, 900, title="Docs", subtitle="Studio handbook · 12 pages · 3 editors")
    hx = sh["hx"]
    custom_page_header(b, br, hx + 24, 88, "Docs", "Studio handbook · 12 pages · 3 editors", "New doc", 100)
    docs_sidebar(b, br, hx + 24, 178, 300, 670, active="Notebook pass")
    b.text(br, hx + 352, 184, "RECENTLY EDITED", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    cards = [("Notebook pass", "Tokens, component parity and hand-cut surfaces for the Notebook theme.", "Sofia · 2m ago", "accent-soft", "accent-text"),
             ("Design critique notes", "Friday review agenda, open questions and decisions.", "Maya · 1h ago", "surface-2", "text-primary"),
             ("Onboarding checklist", "First week for new Studio teammates.", "Jonas · Mon", "warning-soft", "warning"),
             ("Release notes", "Notebook 0.21 · component library and docs pass.", "Alex · last week", "success-soft", "success")]
    for i, (title, desc, meta, bg, fg) in enumerate(cards):
        cx = hx + 352 + (i % 2) * 354
        cy = 206 + (i // 2) * 174
        c = b.frame(br, f"Doc card · {title}", cx, cy, 338, 156, fill="surface-1", stroke="border-subtle", radius=12)
        b.rect(c, 16, 16, 42, 42, bg, None, 10)
        b.text(c, 16, 28, "▤", 17, fg, 600, "Geist Mono", align="center", width=42)
        b.text(c, 70, 16, title, 15, "text-primary", 700, "Bricolage Grotesque")
        b.text(c, 70, 38, meta, 9.5, "text-tertiary", 500, "Geist Mono")
        b.text(c, 16, 72, desc, 11.5, "text-secondary", 400, width=306)
        b.inst(c, "LabelChip", 16, 118, {"Variant": "Default"})
    b.inst(br, "Callout", hx + 352, 572, {"Tone": "Neutral"})
    b.inst(br, "EmptyState", hx + 740, 530, {"Size": "Small"})
    b.inst(br, "CardHeader", hx + 352, 668, {"Variant": "WithAction"})
    b.inst(br, "Button", hx + 1050, 712, {"Tone": "Primary", "Size": "Medium"})
    # Editor
    e = b.board("Docs · Rich-text editor (web 1440)", 1440, 900, x=1560, y=0)
    sh = desktop_shell(b, e, 1440, 900, title="Docs", subtitle="Studio handbook / Design / Notebook pass")
    hx = sh["hx"]
    docs_sidebar(b, e, hx + 24, 84, 280, 790, active="Notebook pass")
    docs_toolbar(b, e, hx + 320, 84, 760)
    docs_editor_body(b, e, hx + 320, 140, 760, 736)
    docs_outline(b, e, hx + 24, 84, 280, 0) if False else None
    # Preview & outline
    p = b.board("Docs · Preview & outline (web 1440)", 1440, 900, x=0, y=1000)
    sh = desktop_shell(b, p, 1440, 900, title="Docs", subtitle="Preview · Notebook pass")
    hx = sh["hx"]
    docs_sidebar(b, p, hx + 16, 84, 230, 790, active="Notebook pass")
    prev = b.frame(p, "Rendered preview page", hx + 262, 84, 500, 790, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(prev, 24, 20, "PREVIEW · NOTEBOOK PASS", 9.5, "accent-text", 600, "Geist Mono", ls=1)
    b.text(prev, 24, 44, "Notebook pass", 30, "text-primary", 700, "Bricolage Grotesque")
    b.text(prev, 24, 88, "Tokens, component parity and hand-cut surfaces for the Notebook theme.", 11, "text-tertiary", 400, "Geist Mono", width=452)
    b.rect(prev, 24, 122, 452, 1, "border-subtle")
    b.text(prev, 24, 140, "Warm paper, sage ink.", 34, "text-primary", 700, "Caveat")
    b.text(prev, 24, 190, "Notebook is a hand-cut design system built for long conversations and calm collaboration. Every surface sits on dotted paper; radii are intentionally asymmetric and focus rings use dashed borders.", 12.5, "text-secondary", 400, width=452)
    b.text(prev, 24, 282, "1 · Colour", 18, "text-primary", 700, "Bricolage Grotesque")
    for i2, (bg, label) in enumerate([("accent-soft", "accent-soft"), ("surface-2", "surface-2"), ("warning-soft", "warning-soft"), ("danger-soft", "danger-soft")]):
        bx = 24 + i2 * 116
        b.rect(prev, bx, 314, 104, 42, bg, "border-subtle", 8)
        b.text(prev, bx + 8, 364, label, 8.5, "text-tertiary", 500, "Geist Mono")
    b.inst(prev, "Callout", 24, 396, {"Tone": "Neutral"})
    b.text(prev, 24, 494, "2 · Components", 18, "text-primary", 700, "Bricolage Grotesque")
    for i2, (nm, axes, vals) in enumerate([("Button", "Tone × Size", "Primary / Secondary / Subtle / Ghost / Danger"), ("MessageBubble", "Kind", "Mine / Other / Compact / Deleted"), ("Field", "State", "Default / Focused / Error / Disabled")]):
        ry = 528 + i2 * 40
        b.rect(prev, 24, ry, 452, 34, "surface-0" if i2 % 2 == 0 else None, "border-subtle", 7)
        b.text(prev, 34, ry + 10, f"{nm}  ·  {axes}", 10, "text-secondary", 500, "Geist Mono")
    b.inst(prev, "LabelChip", 24, 668, {"Variant": "Selected"})
    b.inst(prev, "LabelChip", 122, 668, {"Variant": "Default"})
    b.inst(prev, "RichContent", 54, 626, {"Kind": "Quote"}) if False else None
    b.inst(prev, "Button", 360, 728, {"Tone": "Primary", "Size": "Medium"})
    out = b.frame(p, "Outline & comments", hx + 778, 84, 300, 790, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(out, 18, 18, "ON THIS PAGE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i2, (txt, lvl) in enumerate([("Warm paper, sage ink.", 0), ("1 · Colour", 0), ("2 · Components", 0), ("3 · Motion", 0), ("4 · Accessibility", 0)]):
        b.text(out, 18 + lvl, 46 + i2 * 30, txt, 11.5, "accent-text" if i2 == 2 else "text-secondary", 600 if i2 == 2 else 500)
    b.rect(out, 18, 214, 264, 1, "border-subtle")
    b.text(out, 18, 230, "COMMENTS · 2", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i2, (who, msg) in enumerate([("Maya Chen", "Can we add the focus ring spec here?"), ("Jonas Park", "Link to the parity manifest.")]):
        cy = 254 + i2 * 86
        c = b.frame(out, "Doc comment", 12, cy, 276, 74, fill="surface-0", stroke="border-subtle", radius=10)
        b.inst(c, "Avatar", 10, 10, {"Size": "Small"})
        b.text(c, 46, 8, who, 10.5, "text-primary", 600)
        b.text(c, 10, 34, msg, 11, "text-secondary", 400, width=252)
    b.inst(out, "Callout", 10, 444, {"Tone": "Warning"})
    b.inst(out, "Button", 12, 552, {"Tone": "Secondary", "Size": "Medium"})
    b.text(out, 18, 624, "saved 2m ago · autosave on", 9, "text-tertiary", 400, "Geist Mono")
    # History & conflict
    h = b.board("Docs · History & conflict (web 1440)", 1440, 900, x=1560, y=1000)
    sh = desktop_shell(b, h, 1440, 900, title="Docs", subtitle="History · Notebook pass")
    hx = sh["hx"]
    b.text(h, hx + 24, 92, "VERSION HISTORY", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(h, "Tabs", hx + 24, 114, {"State": "Active"})
    b.inst(h, "Tabs", hx + 152, 114, {"State": "Inactive"})
    vers = [("v12 · Current", "Sofia Almeida", "2m ago", "Added component parity table", True),
            ("v11", "Maya Chen", "1h ago", "Reworded callout section", False),
            ("v10", "Jonas Park", "Yesterday", "Fixed motion token list", False),
            ("v9", "Sofia Almeida", "Mon", "First Notebook pass draft", False)]
    for i, (v, who, when, desc, cur) in enumerate(vers):
        cy = 166 + i * 88
        c = b.frame(h, f"Version · {v}", hx + 24, cy, 440, 74, fill="accent-soft" if cur else "surface-1", stroke="accent-border" if cur else "border-subtle", radius=10)
        b.text(c, 14, 12, v, 12, "text-primary", 600, "Geist Mono")
        b.text(c, 14, 34, desc, 11.5, "text-secondary", 400)
        b.text(c, 14, 54, f"{who} · {when}", 9.5, "text-tertiary", 400, "Geist Mono")
        if cur:
            b.inst(c, "Badge", 358, 12, {"Tone": "Success", "Style": "Soft"})
    b.inst(h, "Callout", hx + 24, 542, {"Tone": "Warning"})
    b.text(h, hx + 24, 636, "MERGE CONFLICT · 2 BLOCKS", 9.5, "danger", 600, "Geist Mono", ls=1)
    conf = b.frame(h, "Conflict block", hx + 24, 658, 700, 170, fill="surface-1", stroke="danger", radius=12, sw=1.5)
    b.text(conf, 18, 14, "Both you and Maya edited the Components section.", 12.5, "text-primary", 600)
    b.rect(conf, 18, 44, 664, 1, "border-subtle")
    b.text(conf, 18, 58, "YOURS  ·  Primary / Secondary / Subtle / Ghost / Danger", 10, "success", 600, "Geist Mono")
    b.text(conf, 18, 84, "NEWEST ·  Button: 42 families · 123 variants · 88 variables", 10.5, "text-secondary", 400, "Geist Mono")
    b.rect(conf, 18, 112, 664, 1, "border-subtle")
    b.text(conf, 18, 122, "THEIRS · Button tones include loading and leading icon variants", 10, "danger", 600, "Geist Mono")
    b.inst(conf, "Button", 400, 124, {"Tone": "Secondary", "Size": "Small"})
    b.inst(conf, "Button", 500, 124, {"Tone": "Primary", "Size": "Small"})
    # preview collision: reuse preview board by adding outline card into preview page (replace placeholder skipped) -> add docs preview panel at right using hx+850 invalid. Instead add to Preview board now:
    ov = b.frame(p, "Outline & comments overlay", 430, 560, 0) if False else None
    # Mobile docs home
    MW, MH = 390, 844
    m = b.board("Docs · Home (mobile)", MW, MH, x=0, y=2000)
    mobile_status(b, m)
    mobile_header(b, m, "Docs", "Studio handbook", right_text="＋")
    b.rect(m, 16, 102, 358, 36, "surface-1", "border-subtle", 9)
    b.text(m, 30, 113, "⌕  Search docs", 11, "text-tertiary", 400)
    for i, (title, desc, meta) in enumerate([("Notebook pass", "Tokens, parity and hand-cut surfaces.", "Sofia · 2m ago"), ("Design critique notes", "Friday review agenda and open questions.", "Maya · 1h ago"), ("Onboarding checklist", "First week for new teammates.", "Jonas · Mon"), ("Release notes", "Notebook 0.21 release summary.", "Alex · last week")]):
        cy = 154 + i * 118
        c = b.frame(m, f"Mobile doc · {title}", 16, cy, 358, 104, fill="surface-1", stroke="border-subtle", radius=12)
        b.rect(c, 12, 14, 36, 36, "accent-soft", None, 9)
        b.text(c, 12, 23, "▤", 16, "accent-text", 600, "Geist Mono", align="center", width=36)
        b.text(c, 58, 12, title, 14, "text-primary", 700, "Bricolage Grotesque")
        b.text(c, 58, 33, meta, 9, "text-tertiary", 400, "Geist Mono")
        b.text(c, 12, 62, desc, 11.5, "text-secondary", 400, width=330)
        b.text(c, 12, 86, "Read →", 10, "accent-text", 600, "Geist Mono")
    b.inst(m, "Callout", 16, 640, {"Tone": "Neutral"}) if False else None
    mobile_tabs(b, m, "Docs", 780)
    # Mobile editor
    me = b.board("Docs · Editor & outline (mobile)", MW, MH, x=470, y=2000)
    mobile_status(b, me)
    mobile_header(b, me, "Notebook pass", "Edited 2m ago · Saved", right_text="⋯", back=True)
    b.rect(me, 16, 102, 358, 38, "surface-1", "border-subtle", 9)
    b.text(me, 28, 114, "B   I   U   “ ”   ≡   ☰", 12, "text-secondary", 500, "Geist Mono")
    b.text(me, 16, 160, "Warm paper, sage ink.", 30, "text-primary", 700, "Caveat")
    b.text(me, 16, 206, "Notebook is a hand-cut design system for calm collaboration. Every surface sits on dotted paper; radii are asymmetric and focus rings use dashed borders.", 12, "text-secondary", 400, width=358)
    b.text(me, 16, 296, "1 · Colour", 17, "text-primary", 700, "Bricolage Grotesque")
    for i, (bg, label) in enumerate([("accent-soft", "accent-soft"), ("surface-2", "surface-2"), ("warning-soft", "warning"), ("danger-soft", "danger")]):
        bx = 16 + i * 92
        b.rect(me, bx, 326, 84, 40, bg, "border-subtle", 8)
        b.text(me, bx + 6, 372, label, 8.5, "text-tertiary", 500, "Geist Mono")
    b.inst(me, "Callout", 16, 402, {"Tone": "Neutral"})
    b.text(me, 16, 496, "2 · Components", 17, "text-primary", 700, "Bricolage Grotesque")
    for i, (nm, axes) in enumerate([("Button", "Tone × Size"), ("MessageBubble", "Kind"), ("Field", "State")]):
        cy = 528 + i * 42
        b.rect(me, 16, cy, 358, 34, "surface-1", "border-subtle", 8)
        b.text(me, 28, cy + 10, nm, 11, "text-primary", 600, "Geist Mono")
        b.text(me, 180, cy + 10, axes, 10.5, "text-tertiary", 400, "Geist Mono")
    b.inst(me, "LabelChip", 16, 668, {"Variant": "Selected"})
    b.inst(me, "LabelChip", 114, 668, {"Variant": "Default"})
    b.inst(me, "CardHeader", 16, 706, {"Variant": "Default"}) if False else None
    b.inst(me, "Toast", 16, 744, {"Tone": "Success"}) if False else None
    b.rect(me, 0, 780, 390, 64, "surface-1")
    b.rect(me, 0, 780, 390, 1, "border-subtle")
    b.text(me, 16, 798, "▤  Outline · 4 sections", 11, "accent-text", 600, "Geist Mono")
    b.text(me, 280, 798, "Comments · 2", 11, "text-tertiary", 500, "Geist Mono")
    return b


# ------------------------------------------------------------------ group: projects
def project_shell(b: B, board, title="Projects", subtitle="Studio · 3 active projects"):
    return desktop_shell(b, board, 1440, 900, title=title, subtitle=subtitle)


def group_projects(b: B):
    b.page("08 · Projects")
    # Overview
    br = b.board("Projects · Overview & My Tasks (web 1440)", 1440, 900)
    sh = project_shell(b, br)
    hx = sh["hx"]
    custom_page_header(b, br, hx + 24, 88, "Projects", "Studio · 3 active projects · sprint 14", "New project", 120)
    b.inst(br, "Tabs", hx + 24, 174, {"State": "Active"})
    b.inst(br, "Tabs", hx + 152, 174, {"State": "Inactive"})
    b.inst(br, "Tabs", hx + 280, 174, {"State": "WithCount"})
    b.inst(br, "SegmentedControl", hx + 24, 226, {"State": "Selected"})
    b.inst(br, "SegmentedControl", hx + 110, 226, {"State": "Unselected"})
    b.inst(br, "SegmentedControl", hx + 196, 226, {"State": "Unselected"})
    b.inst(br, "SearchField", hx + 700, 222, {"Variant": "Default"})
    # project cards
    projs = [("Notebook UI refresh", "Design system parity across web, desktop and mobile.", "Notebook pass · 42 components", "accent-soft", "accent-text", "On track"),
             ("Forum improvements", "New post flow, votes rail and threaded replies.", "Forum · 5 screens", "surface-2", "text-primary", "In review"),
             ("Onboarding docs", "Handbook, quick-start checklist and release notes.", "Docs · 12 pages", "warning-soft", "warning", "Planning")]
    for i, (name, desc, meta, bg, fg, status) in enumerate(projs):
        cx = hx + 24 + (i % 2) * 354
        cy = 280 + (i // 2) * 196
        c = b.frame(br, f"Project · {name}", cx, cy, 338, 178, fill="surface-1", stroke="border-subtle", radius=12)
        b.rect(c, 16, 16, 40, 40, bg, None, 10)
        b.text(c, 16, 26, "▦", 17, fg, 600, "Geist Mono", align="center", width=40)
        b.text(c, 68, 14, name, 15, "text-primary", 700, "Bricolage Grotesque")
        b.text(c, 68, 36, meta, 9.5, "text-tertiary", 500, "Geist Mono")
        b.text(c, 16, 72, desc, 11.5, "text-secondary", 400, width=306)
        b.inst(c, "Badge", 16, 120, {"Tone": "Success" if status == "On track" else ("Warning" if status == "In review" else "Neutral"), "Style": "Soft"})
        b.inst(c, "ProgressBar", 16, 156, {"Tone": "Accent", "Value": "TwoThirds" if i == 0 else ("Quarter" if i == 2 else "Full")})
    # My Tasks panel
    tx = hx + 24
    b.text(br, tx, 684, "MY TASKS · DUE THIS WEEK", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    tasks = [("Wire Notebook variables into library", "High", "Notebook UI refresh", "Today"),
             ("Fix mobile voting rail wrap", "Urgent", "Forum improvements", "Today"),
             ("Publish component parity manifest", "Medium", "Notebook UI refresh", "Wed"),
             ("Review onboarding checklist copy", "Low", "Onboarding docs", "Fri")]
    for i, (task, prio, proj, due) in enumerate(tasks):
        cy = 706 + i * 42
        row = b.frame(br, f"Task row · {task[:22]}", tx, cy, 900, 36, fill="surface-1", stroke="border-subtle", radius=8)
        b.inst(row, "Checkbox", 12, 10, {"State": "Unchecked"})
        b.text(row, 40, 10, task, 11.5, "text-primary", 500)
        b.inst(row, "PriorityBadge", 610, 8, {"Priority": prio})
        b.text(row, 720, 11, proj, 10, "text-tertiary", 500, "Geist Mono")
        b.text(row, 836, 11, due, 10, "text-secondary", 600, "Geist Mono")
    # Kanban board
    kb = b.board("Projects · Kanban board (web 1440)", 1440, 900, x=1560, y=0)
    sh = project_shell(b, kb, title="Notebook UI refresh", subtitle="Board · sprint 14 · 8 tasks")
    hx = sh["hx"]
    b.text(kb, hx + 24, 88, "Notebook UI refresh", 24, "text-primary", 700, "Bricolage Grotesque")
    b.inst(kb, "SegmentedControl", hx + 24, 130, {"State": "Selected"})
    b.inst(kb, "SegmentedControl", hx + 110, 130, {"State": "Unselected"})
    b.inst(kb, "SegmentedControl", hx + 196, 130, {"State": "Unselected"})
    b.inst(kb, "Button", hx + 780, 130, {"Tone": "Primary", "Size": "Medium"})
    cols = [("To do", 4, [("Tokenise foundations", "Design", "Medium"), ("Audit component catalog", "Design", "High"), ("Document parity gaps", "Docs", "Low"), ("Map Discord variables", "Design", "Medium")]),
            ("In progress", 3, [("Wire library instances", "Rune", "High"), ("Hand-cut card states", "Design", "Medium"), ("Check mobile density", "Rune", "Medium")]),
            ("Review", 2, [("Notebook dark contrast", "Design", "High"), ("Forum vote rail fix", "Web", "Urgent")]),
            ("Done", 2, [("Foundations tokens", "Design", "Low"), ("Component manifest draft", "Docs", "Medium")])]
    for ci, (col_name, count, cards) in enumerate(cols):
        cx = hx + 24 + ci * 248
        col = b.frame(kb, f"Board column · {col_name}", cx, 192, 232, 672, fill="surface-2", stroke="border-subtle", radius=12)
        b.text(col, 12, 12, col_name.upper(), 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        b.inst(col, "CountBadge", 190, 8, {"Variant": "Muted"})
        for j, (title, area, prio) in enumerate(cards):
            cy = 44 + j * 112
            c = b.frame(col, f"Task · {title}", 10, cy, 212, 98, fill="surface-1", stroke="border-subtle", radius=10)
            b.text(c, 10, 10, title, 12, "text-primary", 600, width=190)
            b.inst(c, "LabelChip", 10, 38, {"Variant": "Selected" if area == "Design" else "Default"})
            b.inst(c, "PriorityBadge", 144, 40, {"Priority": prio})
            b.text(c, 10, 72, f"Notebook UI · {area}", 9, "text-tertiary", 400, "Geist Mono")
            b.inst(c, "Avatar", 180, 68, {"Size": "Small"})
        if col_name == "To do":
            b.inst(col, "Button", 10, 500, {"Tone": "Secondary", "Size": "Medium"}) if False else None
            b.text(col, 12, 640, "＋ Add task", 11, "accent-text", 600, "Geist Mono")
    # Task detail full screen desktop
    td = b.board("Projects · Task detail (web 1440)", 1440, 900, x=0, y=1000)
    sh = project_shell(b, td, title="Task · DESIGN-421", subtitle="Notebook UI refresh / Board")
    hx = sh["hx"]
    c = b.frame(td, "Task detail card", hx + 24, 84, 760, 792, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(c, 28, 24, "DESIGN-421 · NOTEBOOK UI REFRESH", 9.5, "accent-text", 600, "Geist Mono", ls=1)
    b.text(c, 28, 48, "Wire Notebook variables into the native component library", 22, "text-primary", 700, "Bricolage Grotesque", width=700)
    b.inst(c, "SegmentedControl", 28, 112, {"State": "Selected"})
    b.inst(c, "SegmentedControl", 114, 112, {"State": "Unselected"})
    b.inst(c, "SegmentedControl", 200, 112, {"State": "Unselected"})
    b.text(c, 28, 160, "DESCRIPTION", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.text(c, 28, 180, "All 42 kit families must resolve paints from the Notebook collection. Button, Badge, Card, Field and MessageBubble already have bound fills; the remaining TODO(native) families are marked in the parity manifest.", 12, "text-secondary", 400, width=700)
    b.text(c, 28, 236, "CHECKLIST", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (lbl, done) in enumerate([("Bind frames to Notebook/color.*", True), ("Validate light + dark modes", True), ("Cross-check variant names with CATALOG", False), ("Promote artifact to design/figcraft", False)]):
        cy = 258 + i * 30
        b.inst(c, "Checkbox", 28, cy, {"State": "Checked" if done else "Unchecked"})
        b.text(c, 52, cy - 2, lbl, 11.5, "text-primary" if done else "text-secondary", 500)
    b.text(c, 28, 392, "ACTIVITY", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (who, msg, when) in enumerate([("Sofia Almeida", "Moved to In progress and bound the library specimens.", "2m ago"), ("Maya Chen", "Added dark-mode acceptance criteria.", "1h ago")]):
        cy = 414 + i * 50
        b.inst(c, "Avatar", 28, cy, {"Size": "Small"})
        b.text(c, 66, cy, who, 11.5, "text-primary", 600)
        b.text(c, 66, cy + 18, msg, 11, "text-secondary", 400, width=560)
    b.inst(c, "AttachmentCard", 28, 548, {"State": "Ready"})
    b.inst(c, "Callout", 28, 628, {"Tone": "Neutral"})
    # properties pane
    pr = b.frame(td, "Task properties", hx + 804, 84, 276, 792, fill="surface-1", stroke="border-subtle", radius=14)
    for i, (lbl, val) in enumerate([("STATUS", "In progress"), ("PRIORITY", "High"), ("ASSIGNEE", "Alex Kim"), ("PROJECT", "Notebook UI refresh"), ("DUE DATE", "Fri, Dec 26")]):
        cy = 20 + i * 70
        b.text(pr, 18, cy, lbl, 9, "text-tertiary", 600, "Geist Mono", ls=1)
        b.text(pr, 18, cy + 20, val, 12, "text-primary", 600)
        b.rect(pr, 18, cy + 48, 240, 1, "border-subtle")
    b.inst(pr, "Field", 0, 400, {"State": "Default"}) if False else None
    b.text(pr, 18, 388, "LABELS", 9, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(pr, "LabelChip", 18, 410, {"Variant": "Selected"})
    b.inst(pr, "LabelChip", 112, 410, {"Variant": "Default"})
    b.inst(pr, "ProgressBar", 18, 462, {"Tone": "Accent", "Value": "TwoThirds"})
    b.text(pr, 18, 478, "Sub-tasks · 4 of 6", 9.5, "text-tertiary", 500, "Geist Mono")
    b.inst(pr, "Button", 18, 712, {"Tone": "Secondary", "Size": "Medium"})
    b.inst(pr, "Button", 148, 712, {"Tone": "Danger", "Size": "Medium"}) if False else None
    # Mobile overview
    MW, MH = 390, 844
    m = b.board("Projects · Home & My Tasks (mobile)", MW, MH, x=1560, y=1000)
    mobile_status(b, m)
    mobile_header(b, m, "Projects", "Studio · 3 active", right_text="＋")
    b.inst(m, "SegmentedControl", 16, 104, {"State": "Selected"})
    b.inst(m, "SegmentedControl", 110, 104, {"State": "Unselected"})
    c = b.frame(m, "Mobile project featured", 16, 148, 358, 156, fill="surface-1", stroke="border-subtle", radius=12)
    b.rect(c, 14, 14, 38, 38, "accent-soft", None, 10)
    b.text(c, 14, 24, "▦", 17, "accent-text", 600, "Geist Mono", align="center", width=38)
    b.text(c, 62, 12, "Notebook UI refresh", 16, "text-primary", 700, "Bricolage Grotesque")
    b.text(c, 62, 36, "42 components · 123 variants", 9, "text-tertiary", 400, "Geist Mono")
    b.text(c, 14, 68, "Design system parity across web, desktop and mobile.", 11.5, "text-secondary", 400, width=330)
    b.inst(c, "ProgressBar", 14, 112, {"Tone": "Accent", "Value": "TwoThirds"})
    b.inst(c, "Badge", 262, 120, {"Tone": "Success", "Style": "Soft"})
    b.text(m, 16, 324, "MY TASKS · DUE THIS WEEK", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (task, prio, due) in enumerate([("Wire Notebook variables into library", "High", "Today"), ("Fix mobile voting rail wrap", "Urgent", "Today"), ("Publish parity manifest", "Medium", "Wed"), ("Review onboarding checklist", "Low", "Fri")]):
        cy = 346 + i * 70
        row = b.frame(m, "Mobile task", 16, cy, 358, 60, fill="surface-1", stroke="border-subtle", radius=10)
        b.inst(row, "Checkbox", 12, 20, {"State": "Unchecked"})
        b.text(row, 40, 10, task, 11.5, "text-primary", 600, width=210)
        b.text(row, 40, 34, f"{due} · Notebook UI", 9, "text-tertiary", 400, "Geist Mono")
        b.inst(row, "PriorityBadge", 290, 16, {"Priority": prio})
    b.inst(m, "Callout", 16, 642, {"Tone": "Neutral"}) if False else None
    mobile_tabs(b, m, "Home", 780)
    # Mobile board
    mb = b.board("Projects · Board (mobile, all columns)", MW, 1010, x=2010, y=1000)
    mobile_status(b, mb)
    mobile_header(b, mb, "Board", "Notebook UI refresh", right_text="⋯", back=True)
    b.inst(mb, "SegmentedControl", 16, 104, {"State": "Selected"})
    b.inst(mb, "SegmentedControl", 110, 104, {"State": "Unselected"})
    b.inst(mb, "SegmentedControl", 204, 104, {"State": "Unselected"})
    mcols = [("To do", [("Tokenise foundations", "Medium"), ("Audit component catalog", "High")]),
             ("In progress", [("Wire library instances", "High"), ("Hand-cut card states", "Medium")]),
             ("Review", [("Notebook dark contrast", "High")]),
             ("Done", [("Foundations tokens", "Low"), ("Manifest draft", "Medium")])]
    y = 150
    for col, cards in mcols:
        b.text(mb, 16, y, col.upper(), 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
        y += 22
        for title, prio in cards:
            c = b.frame(mb, f"Mobile board task · {title}", 16, y, 358, 70, fill="surface-1", stroke="border-subtle", radius=10)
            b.text(c, 12, 10, title, 12, "text-primary", 600)
            b.inst(c, "PriorityBadge", 12, 38, {"Priority": prio})
            b.inst(c, "Avatar", 318, 26, {"Size": "Small"})
            y += 80
        y += 16
    # Mobile task sheet
    ms = b.board("Projects · Task sheet (mobile bottom sheet)", MW, MH, x=2460, y=1000)
    mobile_status(b, ms)
    b.rect(ms, 0, 0, MW, MH, "surface-2")
    b.inst(ms, "PageHeader", 0, 68, {"Variant": "Simple"}) if False else None
    sheet = b.frame(ms, "Task bottom sheet", 0, 168, 390, 676, fill="surface-1", stroke="border-subtle", radius=20)
    b.rect(sheet, 171, 12, 48, 4, "border-strong", None, 999)
    b.text(sheet, 20, 30, "DESIGN-421 · NOTEBOOK UI REFRESH", 9, "accent-text", 600, "Geist Mono", ls=1)
    b.text(sheet, 20, 52, "Wire Notebook variables into native library", 18, "text-primary", 700, "Bricolage Grotesque", width=350)
    b.inst(sheet, "LabelChip", 20, 118, {"Variant": "Selected"})
    b.inst(sheet, "PriorityBadge", 118, 120, {"Priority": "High"})
    b.inst(sheet, "Avatar", 20, 162, {"Size": "Small"})
    b.text(sheet, 56, 166, "Alex Kim · Due Friday", 11, "text-secondary", 400, "Geist Mono")
    b.rect(sheet, 20, 206, 350, 1, "border-subtle")
    b.text(sheet, 20, 222, "All 42 kit families resolve paints from the Notebook collection.", 12, "text-secondary", 400, width=350)
    for i, (lbl, done) in enumerate([("Bind frames to tokens", True), ("Validate light + dark modes", True), ("Cross-check variant names", False)]):
        cy = 276 + i * 30
        b.inst(sheet, "Checkbox", 20, cy, {"State": "Checked" if done else "Unchecked"})
        b.text(sheet, 44, cy - 2, lbl, 11.5, "text-primary", 500)
    b.inst(sheet, "ProgressBar", 20, 382, {"Tone": "Accent", "Value": "TwoThirds"})
    b.text(sheet, 20, 398, "Sub-tasks 4 of 6", 9, "text-tertiary", 500, "Geist Mono")
    b.inst(sheet, "AttachmentCard", 20, 430, {"State": "Pending"})
    b.inst(sheet, "Callout", 20, 506, {"Tone": "Neutral"}) if False else None
    b.inst(sheet, "Button", 20, 610, {"Tone": "Primary", "Size": "Large"})
    b.inst(sheet, "Button", 170, 616, {"Tone": "Ghost", "Size": "Medium"})
    return b


# ------------------------------------------------------------------ group: workspace & settings
def settings_sidebar(b: B, board, x, y, w, h, active="Appearance"):
    side = b.frame(board, "Settings sidebar", x, y, w, h, fill="surface-1", stroke="border-subtle", radius=14)
    b.text(side, 18, 18, "SETTINGS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1.2)
    items = [("Workspace", "Company & members"), ("Appearance", "Theme, density, motion"), ("Notifications", "Mentions, email, digest"), ("Security", "Sessions, SSO, passkeys"), ("Integrations", "Bots & webhooks")]
    for i, (name, desc) in enumerate(items):
        cy = 44 + i * 62
        sel = name == active
        b.rect(side, 10, cy, w - 20, 54, "accent-soft" if sel else None, "accent-border" if sel else None, 10)
        b.text(side, 24, cy + 10, name, 12.5, "accent-text" if sel else "text-primary", 600)
        b.text(side, 24, cy + 30, desc, 9.5, "text-tertiary", 400, "Geist Mono")
    b.rect(side, 18, h - 120, w - 36, 1, "border-subtle")
    b.inst(side, "Card", 8, h - 104, {"Elevation": "Inset", "Padding": "Small"}) if False else None
    b.text(side, 22, h - 96, "STUDIO PLAN", 9, "text-tertiary", 600, "Geist Mono", ls=1)
    b.text(side, 22, h - 72, "6 of 10 members", 11.5, "text-primary", 600)
    b.inst(side, "ProgressBar", 22, h - 46, {"Tone": "Accent", "Value": "TwoThirds"})
    return side


def group_workspace(b: B):
    b.page("09 · Workspace & Settings")
    # Workspace desktop
    br = b.board("Workspace · Company & members (web 1440)", 1440, 900)
    sh = desktop_shell(b, br, 1440, 900, title="Workspace", subtitle="Studio · 6 members · Admin")
    hx = sh["hx"]
    custom_page_header(b, br, hx + 24, 88, "Workspace", "Studio · 6 members · Admin", "Invite member", 132)
    settings_sidebar(b, br, hx + 24, 178, 250, 670, "Workspace")
    b.text(br, hx + 302, 186, "COMPANY PROFILE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    c = b.frame(br, "Company card", hx + 302, 208, 430, 224, fill="surface-1", stroke="border-subtle", radius=12)
    tr = b.frame(c, "Workspace avatar", 18, 18, 54, 54, fill="accent-soft", stroke="accent-border", radius=14)
    b.text(tr, 0, 14, "ST", 18, "accent-text", 700, "Bricolage Grotesque", align="center", width=54)
    b.text(c, 86, 18, "Studio", 18, "text-primary", 700, "Bricolage Grotesque")
    b.text(c, 86, 42, "studio.fast.chat · Created Oct 2026", 10, "text-tertiary", 400, "Geist Mono")
    b.text(c, 18, 92, "WORKSPACE SLUG", 9, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(c, "Field", 18, 112, {"State": "Default"}) if False else None
    b.rect(c, 18, 112, 396, 38, "surface-2", "border-subtle", 9)
    b.text(c, 30, 123, "fast-chat-studio", 12, "text-primary", 500, "Geist Mono")
    b.inst(c, "Button", 18, 170, {"Tone": "Primary", "Size": "Medium"})
    b.inst(c, "Button", 146, 170, {"Tone": "Secondary", "Size": "Medium"})
    # members
    b.text(br, hx + 302, 456, "MEMBERS · 6", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    members = [("Sofia Almeida", "Owner · sofia@fast.chat", "Online", "Owner"), ("Alex Kim", "Admin · alex@fast.chat", "Online", "Admin"), ("Maya Chen", "Member · maya@fast.chat", "Away", "Member"), ("Jonas Park", "Member · jonas@fast.chat", "Offline", "Member")]
    for i, (name, meta, pres, role) in enumerate(members):
        cy = 480 + i * 64
        row = b.frame(br, f"Member · {name}", hx + 302, cy, 680, 54, fill="surface-1", stroke="border-subtle", radius=10)
        b.inst(row, "Avatar", 10, 9, {"Size": "Medium"})
        b.text(row, 56, 8, name, 12.5, "text-primary", 600)
        b.text(row, 56, 26, meta, 9.5, "text-tertiary", 400, "Geist Mono")
        b.inst(row, "Badge", 500, 16, {"Tone": "Accent" if role == "Owner" else "Neutral", "Style": "Soft"})
        b.inst(row, "PresenceDot", 632, 22, {"State": pres})
    # Workspace right rail
    rx = hx + 782
    b.inst(br, "Callout", rx, 208, {"Tone": "Neutral"})
    b.inst(br, "CardHeader", rx, 312, {"Variant": "Default"})
    b.inst(br, "Card", rx, 376, {"Elevation": "Outlined", "Padding": "Medium"})
    # Settings appearance desktop
    sa = b.board("Settings · Appearance (web 1440)", 1440, 900, x=1560, y=0)
    sh = desktop_shell(b, sa, 1440, 900, title="Settings", subtitle="Appearance · theme, density & motion")
    hx = sh["hx"]
    settings_sidebar(b, sa, hx + 24, 84, 250, 790, "Appearance")
    b.text(sa, hx + 302, 90, "Appearance", 28, "text-primary", 700, "Bricolage Grotesque")
    b.text(sa, hx + 302, 130, "Choose how Fast Chat looks on this device. Theme defaults follow your system; workspace admins can pin a default.", 12, "text-secondary", 400, width=680)
    b.text(sa, hx + 302, 180, "THEME", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    themes = [("Notebook", "Warm paper, sage ink", "Selected"), ("Graphite", "Chalk ink, sage light", "Unselected"), ("System", "Follow device setting", "Unselected")]
    for i, (title, sub, st) in enumerate(themes):
        cx = hx + 302 + i * 244
        c = b.frame(sa, f"Theme tile · {title}", cx, 204, 228, 154, fill="accent-soft" if st == "Selected" else "surface-1", stroke="accent-border" if st == "Selected" else "border-subtle", radius=12, sw=2 if st == "Selected" else 1)
        b.rect(c, 14, 14, 200, 54, "surface-0" if title != "Graphite" else "text-primary", "border-subtle", 8)
        b.text(c, 24, 28, "Aa", 22, "accent-text" if title != "Graphite" else "surface-0", 700, "Caveat")
        b.text(c, 14, 82, title, 13, "accent-text" if st == "Selected" else "text-primary", 600)
        b.text(c, 14, 102, sub, 10.5, "text-tertiary", 400)
        if st == "Selected":
            b.inst(c, "Badge", 144, 84, {"Tone": "Success", "Style": "Dot"}) if False else None
            b.dot(c, 204, 88, 10, "success")
    b.inst(sa, "SettingsSection", hx + 302, 392, {"Rows": "Two"})
    b.inst(sa, "SettingsRow", hx + 302, 564, {"State": "Default"})
    b.inst(sa, "SettingsRow", hx + 302, 632, {"State": "Danger"})
    b.inst(sa, "Callout", hx + 302, 716, {"Tone": "Neutral"})
    # Settings security desktop
    ss = b.board("Settings · Security (web 1440)", 1440, 900, x=0, y=1000)
    sh = desktop_shell(b, ss, 1440, 900, title="Settings", subtitle="Security · sessions, SSO & passkeys")
    hx = sh["hx"]
    settings_sidebar(b, ss, hx + 24, 84, 250, 790, "Security")
    b.text(ss, hx + 302, 90, "Security", 28, "text-primary", 700, "Bricolage Grotesque")
    b.text(ss, hx + 302, 130, "Sessions, sign-in methods and workspace access rules.", 12, "text-secondary", 400, width=680)
    b.text(ss, hx + 302, 180, "ACTIVE SESSIONS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    sess = [("This device · Firefox on Linux", "Bangkok, TH · Active now", "Current"), ("MacBook Pro · Desktop app", "Bangkok, TH · 2h ago", "Revoke"), ("iPhone 15 · Mobile", "Chiang Mai, TH · Yesterday", "Revoke")]
    for i, (dev, meta, act) in enumerate(sess):
        cy = 204 + i * 72
        c = b.frame(ss, f"Session · {dev}", hx + 302, cy, 680, 60, fill="surface-1", stroke="border-subtle", radius=10)
        b.text(c, 16, 10, dev, 12.5, "text-primary", 600)
        b.text(c, 16, 30, meta, 9.5, "text-tertiary", 400, "Geist Mono")
        if act == "Current":
            b.inst(c, "Badge", 554, 18, {"Tone": "Success", "Style": "Soft"})
        else:
            b.inst(c, "Button", 520, 14, {"Tone": "Secondary", "Size": "Small"})
    b.text(ss, hx + 302, 438, "SIGN-IN METHODS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(ss, "SettingsRow", hx + 302, 462, {"State": "Default"})
    b.inst(ss, "SettingsRow", hx + 302, 530, {"State": "Default"})
    b.inst(ss, "SettingsRow", hx + 302, 598, {"State": "Danger"})
    b.inst(ss, "Callout", hx + 302, 678, {"Tone": "Warning"})
    b.inst(ss, "Button", hx + 884, 686, {"Tone": "Danger", "Size": "Medium"})
    # Settings notifications desktop
    sn = b.board("Settings · Notifications (web 1440)", 1440, 900, x=1560, y=1000)
    sh = desktop_shell(b, sn, 1440, 900, title="Settings", subtitle="Notifications · mentions, email & digest")
    hx = sh["hx"]
    settings_sidebar(b, sn, hx + 24, 84, 250, 790, "Notifications")
    b.text(sn, hx + 302, 90, "Notifications", 28, "text-primary", 700, "Bricolage Grotesque")
    b.text(sn, hx + 302, 130, "Pick what reaches you and when. Mentions always stay on for direct messages.", 12, "text-secondary", 400, width=680)
    b.inst(sn, "SettingsSection", hx + 302, 180, {"Rows": "Two"})
    for i, (name, desc, on) in enumerate([("Mentions in channels", "Notify when someone writes @alex", True), ("Replies to my threads", "Notify when someone answers you", True), ("Forum activity", "New answers on followed discussions", False)]):
        cy = 360 + i * 68
        c = b.frame(sn, f"Notification row · {name}", hx + 302, cy, 680, 58, fill="surface-1", stroke="border-subtle", radius=10)
        b.text(c, 16, 10, name, 12.5, "text-primary", 600)
        b.text(c, 16, 30, desc, 10, "text-tertiary", 400)
        b.inst(c, "Switch", 624, 18, {"State": "On" if on else "Off"})
    b.text(sn, hx + 302, 574, "EMAIL & DIGEST", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(sn, "Field", hx + 302, 598, {"State": "Default"})
    b.inst(sn, "Callout", hx + 302, 700, {"Tone": "Success"})
    b.inst(sn, "Button", hx + 302, 804, {"Tone": "Primary", "Size": "Medium"})
    # Mobile workspace
    MW, MH = 390, 844
    mw = b.board("Workspace · Company (mobile)", MW, MH, x=0, y=2000)
    mobile_status(b, mw)
    mobile_header(b, mw, "Workspace", "Studio · 6 members", right_text="⋯", back=True)
    c = b.frame(mw, "Mobile workspace card", 16, 106, 358, 214, fill="surface-1", stroke="border-subtle", radius=12)
    tr = b.frame(c, "Workspace avatar", 16, 16, 52, 52, fill="accent-soft", stroke="accent-border", radius=14)
    b.text(tr, 0, 13, "ST", 17, "accent-text", 700, "Bricolage Grotesque", align="center", width=52)
    b.text(c, 82, 16, "Studio", 18, "text-primary", 700, "Bricolage Grotesque")
    b.text(c, 82, 40, "studio.fast.chat", 10, "text-tertiary", 400, "Geist Mono")
    b.rect(c, 16, 88, 326, 38, "surface-2", "border-subtle", 9)
    b.text(c, 28, 99, "fast-chat-studio", 12, "text-primary", 500, "Geist Mono")
    b.inst(c, "Button", 16, 146, {"Tone": "Primary", "Size": "Medium"})
    b.inst(c, "Button", 144, 146, {"Tone": "Secondary", "Size": "Medium"})
    b.text(mw, 16, 346, "MEMBERS · 6", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (name, meta, role) in enumerate([("Sofia Almeida", "Owner", "Owner"), ("Alex Kim", "Admin", "Admin"), ("Maya Chen", "Member", "Member"), ("Jonas Park", "Member", "Member")]):
        cy = 370 + i * 70
        row = b.frame(mw, f"Mobile member · {name}", 16, cy, 358, 60, fill="surface-1", stroke="border-subtle", radius=10)
        b.inst(row, "Avatar", 10, 12, {"Size": "Medium"})
        b.text(row, 56, 10, name, 12.5, "text-primary", 600)
        b.text(row, 56, 30, meta, 9.5, "text-tertiary", 400, "Geist Mono")
        b.inst(row, "Badge", 280, 18, {"Tone": "Accent" if role == "Owner" else "Neutral", "Style": "Soft"})
    b.inst(mw, "Callout", 16, 668, {"Tone": "Neutral"})
    mobile_tabs(b, mw, "More", 780)
    # Mobile settings index
    mi = b.board("Settings · Index (mobile full list)", MW, MH, x=470, y=2000)
    mobile_status(b, mi)
    mobile_header(b, mi, "Settings", "Alex Kim · Studio", right_text="")
    b.inst(mi, "UserRow", 65, 108, {"State": "Online"})
    for i, (name, desc, icon) in enumerate([("Appearance", "Theme, density, motion", "Aa"), ("Notifications", "Mentions, email, digest", "◔"), ("Security", "Sessions, SSO, passkeys", "⌁"), ("Workspace", "Company & members", "▦"), ("Integrations", "Bots & webhooks", "◇"), ("Keyboard", "Shortcuts & quick switcher", "⌘")]):
        cy = 180 + i * 66
        row = b.frame(mi, f"Settings item · {name}", 16, cy, 358, 56, fill="surface-1", stroke="border-subtle", radius=10)
        b.rect(row, 10, 11, 34, 34, "accent-soft", None, 9)
        b.text(row, 10, 20, icon, 13, "accent-text", 600, "Geist Mono", align="center", width=34)
        b.text(row, 56, 9, name, 12.5, "text-primary", 600)
        b.text(row, 56, 28, desc, 9.5, "text-tertiary", 400, "Geist Mono")
        b.text(row, 326, 18, "›", 16, "text-tertiary", 500, "Geist Mono")
    mobile_tabs(b, mi, "More", 780)
    # Mobile appearance
    ma = b.board("Settings · Appearance (mobile)", MW, 1180, x=940, y=2000)
    mobile_status(b, ma)
    mobile_header(b, ma, "Appearance", "Theme, density & motion", right_text="", back=True)
    themes = [("Notebook", "Warm paper, sage ink", True), ("Graphite", "Chalk ink, sage light", False), ("System", "Follow device", False)]
    for i, (title, sub, sel) in enumerate(themes):
        cy = 106 + i * 92
        c = b.frame(ma, f"Mobile theme · {title}", 16, cy, 358, 78, fill="accent-soft" if sel else "surface-1", stroke="accent-border" if sel else "border-subtle", radius=12, sw=2 if sel else 1)
        b.rect(c, 12, 12, 54, 54, "surface-0" if title != "Graphite" else "text-primary", "border-subtle", 8)
        b.text(c, 12, 24, "Aa", 22, "accent-text" if title != "Graphite" else "surface-0", 700, "Caveat", align="center", width=54)
        b.text(c, 80, 16, title, 13, "accent-text" if sel else "text-primary", 600)
        b.text(c, 80, 38, sub, 10.5, "text-tertiary", 400)
        if sel:
            b.dot(c, 328, 36, 10, "success")
    b.inst(ma, "SettingsSection", 16, 402, {"Rows": "One"})
    b.inst(ma, "SettingsRow", 16, 526, {"State": "Default"})
    b.inst(ma, "SettingsRow", 16, 594, {"State": "Default"})
    b.inst(ma, "Callout", 16, 678, {"Tone": "Neutral"})
    b.inst(ma, "Button", 16, 782, {"Tone": "Primary", "Size": "Large"})
    b.inst(ma, "Button", 172, 788, {"Tone": "Ghost", "Size": "Medium"})
    # Mobile security
    msec = b.board("Settings · Security (mobile full)", MW, MH, x=1410, y=2000)
    mobile_status(b, msec)
    mobile_header(b, msec, "Security", "Sessions & sign-in", right_text="", back=True)
    b.text(msec, 16, 106, "ACTIVE SESSIONS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, (dev, meta, cur) in enumerate([("This device · Firefox", "Bangkok · Active now", True), ("MacBook Pro · Desktop", "Bangkok · 2h ago", False), ("iPhone 15 · Mobile", "Chiang Mai · Yesterday", False)]):
        cy = 132 + i * 76
        c = b.frame(msec, f"Mobile session · {dev}", 16, cy, 358, 64, fill="surface-1", stroke="border-subtle", radius=10)
        b.text(c, 12, 10, dev, 12, "text-primary", 600)
        b.text(c, 12, 30, meta, 9.5, "text-tertiary", 400, "Geist Mono")
        if cur:
            b.inst(c, "Badge", 262, 20, {"Tone": "Success", "Style": "Soft"})
        else:
            b.inst(c, "Button", 224, 16, {"Tone": "Secondary", "Size": "Small"})
    b.text(msec, 16, 376, "SIGN-IN METHODS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(msec, "SettingsRow", 16, 400, {"State": "Default"})
    b.inst(msec, "SettingsRow", 16, 466, {"State": "Default"})
    b.inst(msec, "Callout", 16, 550, {"Tone": "Warning"})
    b.inst(msec, "Button", 16, 652, {"Tone": "Danger", "Size": "Medium"})
    b.inst(msec, "Toast", 25, 724, {"Tone": "Notice"})
    # Mobile notifications
    mn = b.board("Settings · Notifications (mobile)", MW, MH, x=1880, y=2000)
    mobile_status(b, mn)
    mobile_header(b, mn, "Notifications", "Mentions, email & digest", right_text="", back=True)
    b.inst(mn, "SettingsSection", 16, 108, {"Rows": "Two"})
    for i, (name, desc, on) in enumerate([("Mentions in channels", "Notify when @alex is used", True), ("Replies to my threads", "When someone answers you", True), ("Forum activity", "Answers on followed posts", False)]):
        cy = 282 + i * 66
        c = b.frame(mn, f"Mobile notif · {name}", 16, cy, 358, 56, fill="surface-1", stroke="border-subtle", radius=10)
        b.text(c, 12, 10, name, 12, "text-primary", 600)
        b.text(c, 12, 28, desc, 9.5, "text-tertiary", 400)
        b.inst(c, "Switch", 304, 17, {"State": "On" if on else "Off"})
    b.text(mn, 16, 494, "EMAIL DIGEST", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(mn, "Field", 45, 518, {"State": "Default"})
    b.inst(mn, "Callout", 16, 622, {"Tone": "Success"})
    b.inst(mn, "Button", 16, 720, {"Tone": "Primary", "Size": "Large"})
    return b


GROUPS = {"states": group_states, "auth": group_auth, "chat": group_chat, "forum": group_forum,
          "docs": group_docs, "projects": group_projects, "workspace": group_workspace}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("group", choices=GROUPS.keys())
    args = ap.parse_args()
    b = B()
    GROUPS[args.group](b)
    b.flush()
    path = WORK / f"screens-{args.group}.json"
    path.write_text(json.dumps(b.steps, ensure_ascii=False))
    print(args.group, "steps", len(b.steps), "->", path)


if __name__ == "__main__":
    main()
