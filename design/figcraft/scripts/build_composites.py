"""Page 10 — manifest composites & primitives (9 sets added for C4/C7).

Uses build_screens.B helpers; reads .work/component-set-ids.json (51 sets).
Apply: figcraft-cli run .work/composites-script.json --in ...stage10 --out ...final
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "scripts"))
from build_screens import B, WORK  # noqa: E402

VARIANTS = {
    "Comment": ([{"State": "Open"}, {"State": "Resolved"}, {"State": "Author"}, {"State": "Actions"}], [380, 380, 380, 380], 40, 130),
    "DocTreeRow": ([{"State": "Active", "Depth": "Root"}, {"State": "Active", "Depth": "Nested"}, {"State": "Inactive", "Depth": "Root"}, {"State": "Inactive", "Depth": "Nested"}], [280, 280, 280, 280], 40, 60),
    "ForumPostCard": ([{"State": "Open"}, {"State": "Pinned"}, {"State": "Resolved"}, {"State": "Unread"}], [440, 440, 440, 440], 40, 160),
    "TaskCard": ([{"State": "Default"}, {"State": "Selected"}, {"State": "Dragging"}, {"State": "Done"}], [262, 262, 262, 262], 40, 128),
    "ThemeSwatchTile": ([{"Theme": "NotebookLight"}, {"Theme": "NotebookDark"}, {"Theme": "GraphiteLight"}, {"Theme": "GraphiteDark"}], [204, 204, 204, 204], 40, 136),
    "VoteRail": ([{"State": "Upvoted"}, {"State": "Neutral"}, {"State": "Downvoted"}], [60, 60, 60, 0], 40, 132),
    "RichContent": ([{"Kind": "Markdown"}, {"Kind": "CodeBlock"}, {"Kind": "LinkMention"}, {"Kind": "Attachments"}, {"Kind": "InlineMedia"}, {"Kind": "Quote"}], [396, 396, 396, 396, 396, 396], 40, 118),
    "Tooltip": ([{"Side": "Top"}, {"Side": "Bottom"}, {"Side": "Left"}, {"Side": "Right"}], [184, 184, 184, 184], 40, 64),
    "GradientMark": ([{"Variant": "Inline"}, {"Variant": "WithRule"}], [280, 280], 40, 54),
}


def main():
    b = B()
    b.page("10 · Manifest Composites & Primitives")
    # ---------------- matrix
    W = 1600
    # estimate each row block: 2 cols of 4 / 6 items => compute simple two-column flow per family
    y = 176
    rows = []
    for fam, (vars_, widths, gx, step) in VARIANTS.items():
        # wrap at width 760 in two columns
        col_x = [56, 824]
        cy = 0
        placements = []
        for col, cx in enumerate(col_x):
            yy = 44
            items = [v for v in vars_ if (vars_.index(v) % 2) == col]
            for v, w in zip(items, [widths[vars_.index(v)] for v in items]):
                placements.append((v, cx, yy, w))
                yy += step
            cy = max(cy, yy)
        rows.append((fam, y, cy, placements))
        y += cy + 28
    H = y + 60
    br = b.board("Composites · Variant matrix (51 canonical sets)", W, H, x=1800, y=0)
    b.text(br, 48, 34, "FAST CHAT · NOTEBOOK · 10 MANIFEST COMPOSITES", 10.5, "accent-text", 600, "Geist Mono", ls=1.4)
    b.text(br, 44, 52, "Nine more families, all native.", 54, "text-primary", 700, "Caveat")
    b.text(br, 48, 128, "Added from design/component-manifest.json C4/C7: Comment, DocTreeRow, ForumPostCard, TaskCard, ThemeSwatchTile, VoteRail, RichContent, Tooltip, GradientMark. Every variant below is a real FigCraft component in a set; colours are variable-bound to Notebook/color.*.", 12.5, "text-secondary", 400, width=1460)
    for fam, fy, fh, placements in rows:
        b.rect(br, 48, fy, W - 96, fh + 34, "surface-1", "border-subtle", 12)
        b.text(br, 68, fy + 12, f"{fam}  ·  {len(VARIANTS[fam][0])} variants", 11, "accent-text", 600, "Geist Mono", ls=1)
        for v, px, py, w in placements:
            b.inst(br, fam, px, fy + py, v)
    # ---------------- applied examples
    AW, AH = 1740, 1040
    br2 = b.board("Composites · Applied in screens (light)", AW, AH, x=0, y=0)
    b.text(br2, 48, 34, "FAST CHAT · NOTEBOOK · 10 COMPOSITES APPLIED", 10.5, "accent-text", 600, "Geist Mono", ls=1.4)
    b.text(br2, 44, 52, "Composites doing real work.", 54, "text-primary", 700, "Caveat")
    b.text(br2, 48, 128, "Forum feed + vote rails, task board column, thread comments, docs tree + rich content blocks, tooltips, theme swatches and brand mark — all instances.", 12.5, "text-secondary", 400, width=1460)
    # forum column
    b.text(br2, 56, 172, "FORUM FEED", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    b.inst(br2, "ForumPostCard", 116, 194, {"State": "Pinned"})
    b.inst(br2, "ForumPostCard", 116, 348, {"State": "Resolved"})
    b.inst(br2, "ForumPostCard", 116, 502, {"State": "Unread"})
    b.inst(br2, "VoteRail", 56, 200, {"State": "Upvoted"})
    b.inst(br2, "VoteRail", 56, 354, {"State": "Neutral"})
    b.inst(br2, "VoteRail", 56, 508, {"State": "Downvoted"})
    # task column
    tx = 580
    b.text(br2, tx, 172, "BOARD COLUMN · TO DO", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    col = b.frame(br2, "Task column", tx, 194, 260, 656, fill="surface-2", stroke="border-subtle", radius=12)
    b.text(col, 12, 12, "In progress · 4", 10, "text-tertiary", 600, "Geist Mono")
    for i, st in enumerate(["Selected", "Default", "Dragging", "Done"]):
        b.inst(col, "TaskCard", 6, 40 + i * 122, {"State": st})
    b.inst(col, "Button", 6, 546, {"Tone": "Secondary", "Size": "Medium"})
    b.text(col, 12, 614, "+ Add task · ⌘⏎", 9.5, "accent-text", 500, "Geist Mono")
    # comments
    cx = 876
    b.text(br2, cx, 172, "THREAD · COMMENTS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, st in enumerate(["Author", "Open", "Resolved", "Actions"]):
        b.inst(br2, "Comment", cx, 194 + i * 122, {"State": st})
    b.inst(br2, "Tooltip", cx + 20, 680, {"Side": "Right"})
    b.inst(br2, "Reaction", cx + 250, 680) if False else None
    # docs
    dx = 1310
    b.text(br2, dx, 172, "DOCS · TREE & BLOCKS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    tree = b.frame(br2, "Docs tree card", dx, 194, 270, 190, fill="surface-1", stroke="border-subtle", radius=12)
    b.inst(tree, "DocTreeRow", 0, 8, {"State": "Active", "Depth": "Root"})
    b.inst(tree, "DocTreeRow", 0, 44, {"State": "Active", "Depth": "Nested"})
    b.inst(tree, "DocTreeRow", 0, 84, {"State": "Inactive", "Depth": "Root"})
    b.inst(tree, "DocTreeRow", 0, 120, {"State": "Inactive", "Depth": "Nested"})
    b.inst(br2, "RichContent", dx - 20, 406, {"Kind": "CodeBlock"})
    b.inst(br2, "RichContent", dx - 20, 518, {"Kind": "LinkMention"})
    b.inst(br2, "RichContent", dx - 20, 630, {"Kind": "Attachments"})
    # right column overlap check: dx 1290 + 420 = 1710 > 1600. Shift docs to dx=1150? comments 876..1236 collide. Move docs blocks into second line below? Make board 1700 wide or adjust.
    # theme + marks footer row
    fy = 730
    b.text(br2, 56, fy, "THEME SWATCHES · BRAND MARKS · TOOLTIPS", 9.5, "text-tertiary", 600, "Geist Mono", ls=1)
    for i, th in enumerate(["NotebookLight", "NotebookDark", "GraphiteLight", "GraphiteDark"]):
        b.inst(br2, "ThemeSwatchTile", 56 + i * 212, fy + 22, {"Theme": th})
    b.inst(br2, "GradientMark", 920, fy + 26, {"Variant": "Inline"})
    b.inst(br2, "GradientMark", 920, fy + 72, {"Variant": "WithRule"})
    b.inst(br2, "RichContent", 920, fy + 118, {"Kind": "Quote"})
    b.inst(br2, "Tooltip", 920, fy + 228, {"Side": "Top"})
    b.inst(br2, "Tooltip", 1110, fy + 228, {"Side": "Bottom"})
    b.inst(br2, "Tooltip", 1300, fy + 228, {"Side": "Left"})
    b.inst(br2, "Tooltip", 1480, fy + 228, {"Side": "Right"}) if False else None
    b.inst(br2, "Button", 1320, fy + 24, {"Tone": "Primary", "Size": "Large"})
    b.inst(br2, "Callout", 1320, fy + 78, {"Tone": "Neutral"})
    b.inst(br2, "Toast", 1320, fy + 160, {"Tone": "Success"})
    b.flush()
    (WORK / "composites-script.json").write_text(json.dumps(b.steps, ensure_ascii=False))
    print("composites steps", len(b.steps))


if __name__ == "__main__":
    main()
