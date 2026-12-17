---
name: chat-design
description: Design conventions for the chat app preview (clients/web Qwik workspace, design lab, templates, cursor studio) — tokens, typography, radii, borders/shadows, layout, shared primitives, motion, and Settings IA. Use before any visual or UI work, component or CSS/token edits, new screens, or design review in the chat repo.
---

# Chat design conventions

Opinionated single source of truth for the chat preview app. `skills/frontend-design/SKILL.md` covers general craft; this skill pins the project's concrete choices. Long-form spec: `docs/04-clients-and-design.md` §3.

## Identity
- Bold, high-contrast product editorial; PC-first chat workspace, compact and snappy.
- No serif/italic clichés, no AI-template look. Spend boldness on the product itself (typography, accent moments); keep chrome quiet.

## Typography
- Bricolage Grotesque (`--font-display`) for display/headings: weights 600–800, tight tracking.
- Geist (`--font-sans`) for UI/body.
- Geist Mono (`--font-mono`) only for data, shortcuts, timestamps, status metadata.
- Sentence case for UI copy. Mono uppercase only for real metadata (keycaps, status), never a decorative ALL-CAPS eyebrow above every heading.
- Avoid frontend-design AI tells: single-word italic/color accent in a headline, `→` appended to links/buttons, `A · B · C` meta strings, `WORD — fragment` labels, monospace small-data labels as decoration.

## Color & tokens
- `clients/web/src/styles/palettes.css` is the sole raw color source. Components use semantic vars only (`--surface-*`, `--border-*`, `--text-*`, `--accent`, `--accent-text`, `--accent-hover`, `--accent-soft`, `--accent-border`, `--accent-2`, status, bubble, `--danger-solid`/`--danger-fg`). No raw hex/rgb/hsl in components.
- 8 themes: Discord, Slack, Linear, Mono × light/dark. Light themes use a toned soft-paper canvas (Discord `#F1F3F8`, Slack `#F3F3F3`, Linear `#F3F4F7`, Mono `#F2F2F2`) with elevated `--surface-1` cards and stepped `--surface-2/3`/`--surface-inset`; Slack light keeps its authentic aubergine chrome. Dark themes lift bases off near-black (Discord `#141821`, Slack `#202428`, Linear `#121317`, Mono `#151515`). No pure `#FFFFFF` canvas or `#000000` base anywhere.
- Contrast targets across all 8 themes: text primary/secondary/tertiary ≥ 4.5:1 on every surface (primary ≥ 7:1 on `surface-0/1`), accent/status pairs ≥ 4.5:1, `--focus-ring` and `--border-strong` ≥ 3:1 against adjacent surfaces, `--border-subtle` visible (≥ 1.3:1 on `surface-0/1`). Verify with a script before merging palette edits; report lives under `/tmp/opencode/palette-contrast/`.
- Light themes stay light (no dark chrome leaking in) and dark themes stay rich dark, never crushed; palette picker swatches (`lib/theme.ts`) are mode-aware.
- `--accent` = fills; `--accent-text` = readable accent foreground; `--accent-2` = decorative secondary.
- Gradient accent (purple→cyan) only for actual brand fill moments (rail mark, own-message bubble fill) and a **gradient pixel mark**: a small inline square (e.g. 10×10px, tight `--radius-sm`, purple→cyan gradient) placed in normal flow beside brand/title/header text (e.g. before the SettingsDialog title or a dialog header, section brand moments), optionally paired with a 16–24px hairline rule. Inline/flow-positioned so it can never be overlapped or clipped by `overflow-hidden`/rounded corners. One per surface max; never on every card/row; Toast stays clean (no edge bar). Still forbidden: full-width 3px top/left strips, colored edge/side bars, and container gradient chrome on any container, dialog, toast, or card.

## Corners — mixed extremes: square chrome, big-round surfaces, pill controls
- Deliberate mixed-radius system: tight/square chrome, big iPhone-like round for conversation/feature surfaces, pills for controls/identity.
- Scale: Soft `sm 3 / md 5 / lg 7 / xl 10 / 2xl 18` (default); Sharp `1/2/3/5/12`; Round `7/11/16/22/26`. Add `--radius-2xl` (soft 18 / sharp 12 / round 26) for big-round surfaces.
- **Square chrome** (`--radius-sm`/`--radius-md`, never pill): app shells, rail/sidebar tiles, header, menus/popovers, settings dialog/sections/rows, inputs/textareas/selects, tables, code blocks, toasts, lab chrome.
- **Big round (iPhone-like)** (`--radius-2xl` or explicit formula): message bubbles (outer `calc(var(--radius-md) + 13px)` ≈ 18px soft, tail `calc(var(--radius-md) + 1px)` ≈ 6px, scaling with presets), composer/editor shell, feature/template cards, primary CTA buttons (or pill), prominent empty-state panels.
- **Pills** (`rounded-full`): buttons, chips/tags/badges/counts, reactions, icon-only buttons; circular avatars, presence/status dots, switch tracks/knobs, scrollbar thumbs, typing dots, color swatches.
- Full-round containers/cards/inputs/dialogs remain forbidden — cards use `--radius-2xl`/`--radius-lg`, not pill. No ad-hoc `rounded-[Npx]`; use tokens or the documented bubble formula.

## Borders & shadows
- Crisp 1px `--border-subtle` default; `--border-strong` for interactive shells, popovers, dialogs.
- Flat editorial: no colored glow shadows, no heavy drop shadows. `--shadow-1` subtle or none; `--shadow-2` only for real overlays (menus/dialogs/toasts).
- No glassmorphism / backdrop-blur gimmicks.

## Layout
- Compact PC-first: 4px spacing grid; default rail 52 / sidebar 260 / header 50 / panel 340 / row 28 (compact/roomy presets via `data-density`).
- 30px top-aligned avatars; full-width messages and composer (column max ~900px).
- Chat bubbles: own messages right, meta hidden; others left. Flat stream: flat left-aligned column. Bubble corners use the rounder bubble formula above.
- Message actions appear on hover/focus only.
- Mobile (390px): full-screen sheets/drawers, no horizontal overflow.

## Primitives & components
- One canonical primitive per role. `components/ui/*`: Button, IconButton, Input, Switch, Dialog, Dropdown, Toast, Avatar, Badge, Kbd, Tabs, SegmentedControl, Tooltip, Card, EmptyState, Skeleton, Spinner, Divider, Attachment, MessageBubble. Chat primitives in `components/chat/primitives/` (barrel `index.tsx`).
- Reuse `SettingsControls` and shared settings sections; no one-off clones. Remove dead duplicates (e.g. unused `ThemeSwitcher`).
- Every icon-only control needs `aria-label` and `title`; keyboard focus uses `:focus-visible` with `--focus-ring`.
- New components compose existing primitives + semantic tokens; no extra icon/UI/state libraries (inline SVG `Icon.tsx`).

## Motion
- 140–200ms ease-out fades/entrances, interactive only (page 200ms, overlays 140ms, dialogs/menus 150ms pop, toasts 180ms, interactive transitions 140ms).
- Respect `prefers-reduced-motion` and `html[data-motion="reduced"]`.
- Custom cursor fast-flick growth stays independent of reduced motion.

## Settings IA (approved revamp)
- Gear opens full Settings two-pane modal. Personal: Account & Profile, Appearance, Composer & Messages, Notifications, Privacy & Safety, Advanced. Workspace: General, Members, Roles & Permissions, Audit, Danger zone.
- Profile click opens profile/account menu: presence/status, Edit profile, Account settings, Preferences, switch workspace/account, copy handle, sign out.
- Appearance applies instantly; profile/account fields use explicit Save.
- Plain-language labels + one-line helper text; role-gated admin with owner safeguards; preview role switcher clearly labeled.
- Brand moments may use one gradient pixel mark beside the title (see Color & tokens); never a full-width strip, and never clipped or overlapped.

## Anti-patterns (AI tells — do not ship)
- Full-width 3px edge strips, colored side bars, or gradient container chrome on containers, dialogs, toasts, cards; Toast edge bars; more than one gradient pixel mark per surface or pixel marks repeated on every card/row.
- Rounded card + heavy glow shadow combo; glassmorphism.
- Pill containers/cards/inputs/dialogs (only controls/chips/badges/buttons are pill; feature cards are big-round, not pill); inconsistent ad-hoc radii/borders; mixed button styles.
- Decorative ALL-CAPS eyebrows above headings; numbered markers not tied to a real sequence; emoji as icons; purple gradient text.
- Raw colors, hard-coded px radii, one-off button clones.

## Verification
- Screenshots at 1440 and 390 in light + dark.
- Check all presets/themes (Discord/Slack/Linear/Mono × light/dark; Sharp/Soft/Round; Compact/Comfortable/Roomy).
- Token-only check: no raw hex/rgb/hsl outside `palettes.css`.
- `pnpm typecheck` and `pnpm build` (types + client + lint; 0 errors).
- Reduced motion respected; focus-visible rings; text contrast ≥ 4.5:1; gradient pixel marks inline and unclipped.

## Penpot workflow (mandatory)
- Penpot design updates MUST go through the Penpot MCP on the live connected file: read `tools.penpot.high_level_overview` first, then use `tools.penpot.execute_code` / `export_shape` / `penpot_api_info`.
- Do NOT edit `design/penpot/build_penpot.py` or regenerate `chat-design-system.penpot` via script. The generator is legacy/bootstrap only when the user explicitly asks.
- If MCP returns `No userToken found in session context`, ask the user to connect/authenticate the Penpot MCP plugin; never fall back to the script.

## Design-first workflow (mandatory)
- Design is the source of truth: update `docs/` + `proto/` + Penpot before any implementation. Code follows design, never the reverse.
- Before building a feature (frontend, backend, auth, realtime): update spec flows/APIs/data/limits/errors/UI states/themes in docs + proto + Penpot, then review the design against requirements and user feedback before writing code.
- After implementation: review design ↔ implementation parity (docs 100% accurate, Penpot synced, 8 themes/responsive/variants covered); when requirements change, update design first and review again.
