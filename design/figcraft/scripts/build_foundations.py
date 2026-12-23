"""Page 01 — native variable-bound Notebook Foundations & Tokens board.

Input : .work/stage1.figcraft (blank page 1 + native variables)
Output: .work/foundations-script.json  (apply with figcraft-cli run --in ... --out stage2)
"""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
WORK = HERE / ".work"
TOKENS = json.loads((HERE / "tokens.json").read_text())
NB = next(c for c in TOKENS["collections"] if c["name"] == "Notebook")
NB_LIGHT = {v["name"]: v["values"].get("notebook-light") for v in NB["variables"]}
NB_DARK = {v["name"]: v["values"].get("notebook-dark") for v in NB["variables"]}
for _k in list(NB_LIGHT):
    if _k.startswith("color."):
        NB_LIGHT[_k[6:]] = NB_LIGHT[_k]
        NB_DARK[_k[6:]] = NB_DARK[_k]


def full(color: str) -> str:
    return color if color.startswith("color.") else f"color.{color}"
COLORS = [v for v in NB["variables"] if v["type"] == "color"]
OTHERS = [v for v in NB["variables"] if v["type"] != "color"]
DISCORD = next(c for c in TOKENS["collections"] if c["name"] == "Discord")

steps: list[dict] = []
_n = 0


def uid():
    global _n
    _n += 1
    return f"f{_n}"


def add(cmd, params, ref=None):
    s = {"command": cmd, "params": params}
    if ref:
        s["as"] = ref
    steps.append(s)
    return ref


def bind_fill_text(ref, color):
    if full(color) in NB_LIGHT:
        add("variable.bind", {"ids": [{"$ref": ref}], "field": "fill", "variable": f"Notebook/{full(color)}"})


def frame(name, x, y, w, h, parent, fill="surface-1", stroke="border-subtle", radius=12, dash=None, sw=1, clip=False):
    ref = uid()
    props = {"clip": clip}
    if fill is None:
        props["fill"] = "none"
    elif fill in NB_LIGHT:
        props["fill"] = NB_LIGHT[fill]
    else:
        props["fill"] = fill
    if stroke and stroke in NB_LIGHT:
        props["stroke"] = NB_LIGHT[stroke]
        props["strokeWeight"] = sw
        if dash:
            props["dashes"] = dash
    if radius is not None:
        props["cornerRadius"] = radius
    params = {"name": name, "x": x, "y": y, "width": w, "height": h, "props": props, "select": False}
    if parent:
        params["parent"] = {"$ref": parent}
    add("frame.create", params, ref)
    if fill in NB_LIGHT:
        add("variable.bind", {"ids": [{"$ref": ref}], "field": "fill", "variable": f"Notebook/{full(fill)}"})
    if stroke in NB_LIGHT:
        add("variable.bind", {"ids": [{"$ref": ref}], "field": "stroke", "variable": f"Notebook/{full(stroke)}"})
    return ref


def rect(parent, name, x, y, w, h, fill, stroke=None, radius=0, dash=None, sw=1):
    ref = uid()
    props = {"fill": NB_LIGHT.get(fill, fill) if fill != "none" else "none"}
    if fill in NB_LIGHT:
        props.pop("fill")
    if stroke:
        props["stroke"] = NB_LIGHT.get(stroke, stroke)
        props["strokeWeight"] = sw
        if dash:
            props["dashes"] = dash
    if radius is not None:
        props["cornerRadius"] = radius
    add("node.create", {"type": "rectangle", "parent": {"$ref": parent}, "x": x, "y": y, "width": w, "height": h,
                        "name": name, "props": props, "select": False}, ref)
    if fill in NB_LIGHT:
        add("variable.bind", {"ids": [{"$ref": ref}], "field": "fill", "variable": f"Notebook/{full(fill)}"})
    if stroke in NB_LIGHT:
        add("variable.bind", {"ids": [{"$ref": ref}], "field": "stroke", "variable": f"Notebook/{full(stroke)}"})
    return ref


def text(parent, name, x, y, s, size, color="text-primary", weight=400, font="Geist",
         width=None, align=None, ls=None, case=None, line_height=None):
    ref = uid()
    props = {"fontFamily": font, "fontSize": size, "fontWeight": weight}
    if color in NB_LIGHT:
        props["fill"] = NB_LIGHT[color]
    else:
        props["fill"] = color if color.startswith("#") else (NB_LIGHT.get("text-primary", "#2a2722") if color == "text-primary" else color)
    if align:
        props["textAlign"] = align
    if ls:
        props["letterSpacing"] = ls
    if case:
        props["textCase"] = case
    if line_height:
        props["lineHeight"] = line_height
    params = {"parent": {"$ref": parent}, "x": x, "y": y, "text": s, "name": name, "props": props, "select": False}
    if width is not None:
        params["width"] = width
    add("text.create", params, ref)
    bind_fill_text(ref, color)
    return ref


def instance(component, x, y, parent, props=None, name=None):
    ref = uid()
    params = {"component": {"$set": component}, "x": x, "y": y, "parent": {"$ref": parent}}
    add("instance.create", params, ref)
    if props:
        add("instance.setProperties", {"ids": [{"$ref": ref}], "properties": props})
    return ref


def section(board, y, kicker, title):
    text(board, f"{kicker} kicker", 56, y, kicker.upper(), 10.5, "accent-text", 600, "Geist Mono", ls=1.4)
    text(board, f"{kicker} title", 56, y + 18, title, 28, "text-primary", 700, "Bricolage Grotesque")


def main():
    add("page.select", {"index": 0})
    W = 1440
    # layout heights
    H = 3020
    board = frame("Notebook Foundations · Tokens & Type", 0, 0, W, H, None, fill="surface-0", stroke=None, radius=0, clip=True)
    # paper dots
    for gy in range(48, H, 34):
        for gx in range(48, W, 34):
            if (gx // 34 + gy // 34) % 3 == 0:
                continue
            # sparse dot grid: a small bound-border ellipse is too many nodes; use light alpha surface-3 dots
    text(board, "Eyebrow", 56, 44, "FAST CHAT · NOTEBOOK THEME · 01 FOUNDATIONS", 10.5, "accent-text", 600, "Geist Mono", ls=1.4)
    text(board, "Title", 52, 62, "Warm paper, sage ink.", 64, "text-primary", 700, "Caveat")
    text(board, "Subtitle", 56, 148, "Hand-cut surfaces on dotted paper. Native FigCraft variables (Notebook collection, 60 tokens: 32 colour, 17 string, 11 number) bound to every paint on this board; switch the page mode to Dark to re-render.", 13.5, "text-secondary", 400, width=1200)
    text(board, "CollectionMeta", 1060, 52, "NOTEBOOK COLLECTION\nmodes: Light (default) · Dark\nsibling: Discord · 28 compatibility variables", 10, "text-tertiary", 500, "Geist Mono", width=320)

    # ---------- A Palette
    y = 198
    section(board, y, "A · Palette", "Colour tokens")
    y += 62
    cols = 8
    sw = 156
    gap = 13
    for i, var in enumerate(COLORS):
        cx = 56 + (i % cols) * (sw + gap)
        cy = y + (i // cols) * 98
        name = var["name"]
        card = frame(f"Swatch · {name}", cx, cy, sw, 88, board, fill="surface-1", stroke="border-subtle", radius=10)
        rect(card, name, 8, 8, sw - 16, 38, name, radius=7)
        text(card, "Token", 10, 52, name, 9.5, "text-primary", 600, "Geist Mono", width=sw - 20)
        text(card, "Values", 10, 68, f"{NB_LIGHT[name]} / {NB_DARK[name]}", 8.5, "text-tertiary", 400, "Geist Mono", width=sw - 20)
    y += 4 * 98 + 8
    # Discord compatibility strip
    text(board, "DiscordMeta", 56, y, "DISCORD COMPATIBILITY COLLECTION · 28 variables retained on import; every Discord accent/surface maps beside its Notebook semantic twin. Compact swatches:", 10, "text-tertiary", 500, "Geist Mono", width=1320)

    # ---------- B Typography
    y += 42
    section(board, y, "B · Typography", "Six faces, four families")
    y += 66
    rows = [
        ("Caveat", 700, "Design review, Friday 15:00", 44, 64, "Display / handwritten — editorial moments, empty-state headlines"),
        ("Bricolage Grotesque", 700, "Fast Chat · Studio workspace", 32, 50, "Display headings — page titles, room names, hero cards"),
        ("Geist", 600, "Bringing the Notebook light pass — sage ink and dotted paper.", 20, 36, "Semibold UI — buttons, labels, message author"),
        ("Geist", 400, "Remember: design review on Friday at 15:00. Tokens are mapped in chat-ui-theme with AA contrast checks.", 14.5, 28, "Body / editorial — message copy, settings descriptions"),
        ("Geist Mono", 500, "22:18 · 7F3A-K9Q2 · 0 / 16384 bytes", 12, 24, "Metadata — timestamps, counters, keyboard hints, tags"),
        ("Patrick Hand", 400, "Browse channels · Create workspace · Save changes · Invite link", 18, 32, "Body fallback / annotations — hand-written notes and tags"),
    ]
    for font, weight, sample, size, rowh, note in rows:
        card = frame(f"Type · {font} {weight}", 56, y, 1328, rowh + 34, board, fill="surface-1", stroke="border-subtle", radius=12)
        text(card, "Sample", 20, 12, sample, size, "text-primary", weight, font, width=1288)
        text(card, "Spec", 20, rowh + 12, f"{font} {weight} · {size}px — {note}", 9.5, "text-tertiary", 500, "Geist Mono", width=1288)
        y += rowh + 46

    # ---------- C Shape & motion tokens
    y += 8
    section(board, y, "C · Shape & system", "Radii, spacing, type & motion tokens")
    y += 62
    # radius samples
    radii = [("radius.sm", 3), ("radius.md", 5), ("radius.lg", 7), ("radius.xl", 10)]
    chip_x = 56
    for nm, r in radii:
        rect(board, nm, chip_x, y, 132, 72, "accent-soft", "accent-border", r, sw=1)
        text(board, f"{nm} label", chip_x + 10, y + 46, f"{nm} · {r}px", 9.5, "accent-text", 600, "Geist Mono", width=112)
        chip_x += 148
    # dashed focus ring sample
    rect(board, "dashed ring", chip_x, y, 132, 72, "surface-1", "accent-border", 12, dash=[5, 4], sw=1.5)
    text(board, "dashed ring label", chip_x + 10, y + 46, "dashed · 5/4", 9.5, "accent-text", 600, "Geist Mono", width=112)
    chip_x += 148
    # radius presets as strings
    for nm in ("radius-preset.soft", "radius-preset.round", "radius-preset.sharp"):
        card = frame(nm, chip_x, y, 210, 72, board, fill="surface-1", stroke="border-subtle", radius=10)
        text(card, "Name", 10, 10, nm, 9.5, "accent-text", 600, "Geist Mono", width=190)
        text(card, "Val", 10, 30, f"{NB_LIGHT[nm]} / {NB_DARK[nm]}", 9, "text-secondary", 500, "Geist Mono", width=190)
        chip_x += 222
        if chip_x > 1200:
            # wrap
            chip_x = 56
            y += 82
    y += 84

    # non-colour token cards grid: 28 tokens -> 4 columns x 7 rows
    tcols = 4
    tw = (1328 - (tcols - 1) * 12) // tcols
    th = 58
    for i, var in enumerate(OTHERS):
        cx = 56 + (i % tcols) * (tw + 12)
        cy = y + (i // tcols) * (th + 10)
        card = frame(f"Token · {var['name']}", cx, cy, tw, th, board, fill="surface-1", stroke="border-subtle", radius=10)
        text(card, "Name", 12, 8, f"{var['name']}  [{var['type']}]", 9.5, "accent-text", 600, "Geist Mono", width=tw - 24)
        text(card, "Values", 12, 26, f"L: {var['values'].get('notebook-light')}  ·  D: {var['values'].get('notebook-dark')}", 8.5, "text-secondary", 400, "Geist Mono", width=tw - 24)
    y += ((len(OTHERS) + tcols - 1) // tcols) * (th + 10) + 14

    # ---------- D controls specimen from native component sets
    section(board, y, "D · Components", "Tokens in use — native instances")
    y += 70
    card = frame("Specimen · Controls", 56, y, 1328, 250, board, fill="surface-1", stroke="border-subtle", radius=16)
    # buttons row
    bx = 24
    for tone in ("Primary", "Secondary", "Subtle", "Ghost", "Danger"):
        # placeholders replaced below by CLI-instance command (uses names)
        bx += 150
    text(card, "ButtonsLabel", 24, 18, "BUTTON · TONE × SIZE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    text(card, "FieldsLabel", 760, 18, "FIELD · STATE", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    text(card, "BadgesLabel", 24, 132, "BADGE / CHIP / KBD / SWITCH / CHECKBOX", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    text(card, "AvatarsLabel", 760, 132, "AVATAR / PRESENCE / COUNTERS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)

    # instances get patched in after set ids exist (markers)
    placements = [
        ("Button", 24, 44, {"Tone": "Primary", "Size": "Medium"}),
        ("Button", 170, 44, {"Tone": "Secondary", "Size": "Medium"}),
        ("Button", 306, 44, {"Tone": "Subtle", "Size": "Medium"}),
        ("Button", 442, 44, {"Tone": "Ghost", "Size": "Medium"}),
        ("Button", 562, 44, {"Tone": "Danger", "Size": "Medium"}),
        ("Button", 24, 90, {"Tone": "Primary", "Size": "Small"}),
        ("Button", 122, 90, {"Tone": "Primary", "Size": "Large"}),
        ("Field", 760, 44, {"State": "Default"}),
        ("Field", 1068, 44, {"State": "Error"}),
        ("Field", 760, 132, {"State": "Focused"}),
        ("Field", 1068, 132, {"State": "Disabled"}),
        ("Badge", 24, 156, {"Tone": "Neutral", "Style": "Soft"}),
        ("Badge", 98, 156, {"Tone": "Accent", "Style": "Soft"}),
        ("Badge", 174, 156, {"Tone": "Success", "Style": "Soft"}),
        ("Badge", 264, 156, {"Tone": "Warning", "Style": "Soft"}),
        ("Badge", 348, 156, {"Tone": "Danger", "Style": "Soft"}),
        ("Badge", 428, 156, {"Tone": "Accent", "Style": "Solid"}),
        ("Badge", 512, 156, {"Tone": "Success", "Style": "Dot"}),
        ("LabelChip", 24, 192, {"Variant": "Default"}),
        ("LabelChip", 118, 192, {"Variant": "Selected"}),
        ("LabelChip", 212, 192, {"Variant": "Warning"}),
        ("Kbd", 312, 194, {"Variant": "Combo"}),
        ("Switch", 384, 192, {"State": "On"}),
        ("Switch", 432, 192, {"State": "Off"}),
        ("Switch", 480, 192, {"State": "Disabled"}),
        ("Checkbox", 536, 194, {"State": "Checked"}),
        ("Checkbox", 562, 194, {"State": "Unchecked"}),
        ("Checkbox", 588, 194, {"State": "Indeterminate"}),
        ("Avatar", 760, 156, {"Size": "Small"}),
        ("Avatar", 796, 156, {"Size": "Medium"}),
        ("Avatar", 840, 156, {"Size": "Large"}),
        ("Avatar", 896, 156, {"Size": "XLarge"}),
        ("AvatarStack", 976, 166, {"Count": "Three"}),
        ("PresenceDot", 1104, 170, {"State": "Online"}),
        ("PresenceDot", 1130, 170, {"State": "Away"}),
        ("PresenceDot", 1156, 170, {"State": "Busy"}),
        ("PresenceDot", 1182, 170, {"State": "Offline"}),
        ("CountBadge", 1224, 164, {"Variant": "Accent"}),
        ("PriorityBadge", 1110, 192, {"Priority": "Urgent"}),
        ("ProgressBar", 1190, 200, {"Tone": "Accent", "Value": "TwoThirds"}),
    ]
    # placeholder markers consumed by finalize step: instance.create cannot use {"$set":name}; use "component_name"?
    # We emit a separate fragment script after component.set lookup; store descriptors in file.
    (WORK / "foundations-specimens.json").write_text(json.dumps({"parent": card, "placements": placements}, indent=1))
    # note: all specimens share parent "specimen" ref; record card ref label in script meta
    (WORK / "foundations-meta.json").write_text(json.dumps({"board": board, "specimen": card, "height": H, "stepsBefore": len(steps)}, indent=1))
    y += 250 + 44

    # ---------- footer / Discord compatibility cards
    section(board, y, "E · Discord bridge", "Compatibility variables retained at import")
    y += 60
    text(board, "DiscordNote", 56, y, "28 Discord variables (26 colour + 2 shadow strings) are kept in a sibling collection so Discord-theme screens can bind without conversion. Swatches below are static light/dark specs; Notebook components bind Notebook/color.* only.", 11.5, "text-secondary", 400, width=1300)
    y += 36
    dcols = 32
    dw = (1328 - (dcols - 1) * 4) // dcols
    for i, var in enumerate(DISCORD["variables"]):
        cxp = 56 + i * (dw + 4)
        if var["type"] == "color":
            r = rect(board, f"Discord/{var['name']}", cxp, y, dw, 20, var["values"].get("discord-light", "#888888"), radius=5)
        else:
            rect(board, f"Discord/{var['name']}", cxp, y, dw, 20, "surface-3", "border-subtle", 5)
        text(board, f"d{i}", cxp, y + 24, var["name"][:12], 6.5, "text-tertiary", 400, "Geist Mono", width=dw + 10)
    y += 64

    text(board, "Footer", 56, H - 46, "FigCraft 0.21.0 · native .figcraft · variables: 88 (Notebook 60, Discord 28) · Notebook modes Light/Dark · fonts TTF via XDG_DATA_HOME", 9.5, "text-tertiary", 400, "Geist Mono", width=1328)
    add("variable.bind", {"ids": [{"$ref": board}], "field": "fill", "variable": "Notebook/color.surface-0"})
    # Patch board height if content overflows nominal: leave 40px margin; H estimated.
    (WORK / "foundations-script.json").write_text(json.dumps(steps, ensure_ascii=False))
    print("foundations steps", len(steps), "board height", H, "content ended y", y)


if __name__ == "__main__":
    main()
