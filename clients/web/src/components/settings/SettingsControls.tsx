import { $, component$, isBrowser, useSignal, useTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  CURSOR_SIZES,
  CURSOR_SETTINGS_EVENT,
  loadCursorSettings,
  saveCursorSettings,
  type CursorSizeId,
} from "~/lib/cursor";
import {
  BUBBLE_STYLE_OPTIONS,
  DENSITY_OPTIONS,
  DESIGN_SETTINGS_EVENT,
  LANGUAGE_OPTIONS,
  MESSAGE_LAYOUT_OPTIONS,
  RADIUS_OPTIONS,
  loadDesignSettings,
  normalizeDesignSettings,
  saveDesignSettings,
  type BubbleStyleId,
  type DesignSettings,
  type DensityId,
  type LanguageId,
  type MessageLayoutId,
  type RadiusId,
  type SendModeId,
} from "~/lib/design";
import {
  PALETTES,
  useThemeController,
  type PaletteSwatchSet,
  type ThemeMode,
} from "~/lib/theme";

const MODES: readonly {
  id: ThemeMode;
  label: string;
  icon: "sun" | "moon" | "monitor";
}[] = [
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
  { id: "system", label: "System", icon: "monitor" },
];

const SWATCH_KEYS: readonly (keyof PaletteSwatchSet)[] = [
  "background",
  "surface",
  "accent",
  "text",
];

const sectionLabel =
  "m-0 font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--text-secondary)]";

const segButton =
  "inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-[11px] font-semibold whitespace-nowrap transition-colors duration-150";

const segState = (active: boolean) =>
  cx(
    focusRing,
    active
      ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
      : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
  );

const DENSITY_BARS: Record<DensityId, { wrap: string; bar: string }> = {
  compact: { wrap: "gap-[2px]", bar: "h-[2px]" },
  comfortable: { wrap: "gap-[4px]", bar: "h-[2.5px]" },
  roomy: { wrap: "gap-[6px]", bar: "h-[3px]" },
};

const switchRow =
  "flex w-full items-start justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-2 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

const SwitchPill = ({ on }: { on: boolean }) => (
  <span
    aria-hidden="true"
    class={cx(
      "relative mt-0.5 inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150",
      on
        ? "border-[var(--accent)] bg-[var(--accent)]"
        : "border-[var(--border-strong)] bg-[var(--surface-3)]",
    )}
  >
    <span
      class={cx(
        "absolute top-1/2 block size-3 -translate-y-1/2 rounded-full transition-transform duration-150",
        on
          ? "translate-x-[16px] bg-[var(--text-on-accent)]"
          : "translate-x-[2px] bg-[var(--text-primary)]",
      )}
    />
  </span>
);

export type SettingsControlGroup =
  | "theme"
  | "layout"
  | "composer"
  | "bubbles"
  | "shape"
  | "cursor"
  | "language"
  | "timestamps"
  | "motion";

export const ALL_CONTROL_GROUPS: readonly SettingsControlGroup[] = [
  "theme",
  "layout",
  "composer",
  "bubbles",
  "shape",
  "cursor",
  "language",
  "timestamps",
  "motion",
];

export interface SettingsControlsProps {
  compact?: boolean;
  /** Render only a subset of control groups (defaults to everything). */
  groups?: readonly SettingsControlGroup[];
}

/** Inline theme + layout preference controls (shared by gear popover and dialog). */
export const SettingsControls = component$<SettingsControlsProps>((props) => {
  const { mode, palette, effectiveMode, setMode, setPalette } = useThemeController();
  const radius = useSignal<RadiusId>("soft");
  const density = useSignal<DensityId>("comfortable");
  const cursorSize = useSignal<CursorSizeId>("standard");
  const messageLayout = useSignal<MessageLayoutId>("bubbles");
  const bubbleStyle = useSignal<BubbleStyleId>("solid");
  const bubbleMine = useSignal(true);
  const language = useSignal<LanguageId>("en");
  const sendMode = useSignal<SendModeId>("enter");
  const reduceMotion = useSignal(false);
  const showTimestamps = useSignal(true);

  const groups = props.groups ?? ALL_CONTROL_GROUPS;
  const has = (group: SettingsControlGroup) => groups.includes(group);

  useTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      const saved = next ?? loadDesignSettings();
      radius.value = saved.radius;
      density.value = saved.density;
      messageLayout.value = saved.messageLayout;
      bubbleStyle.value = saved.bubbleStyle;
      bubbleMine.value = saved.bubbleMine;
      language.value = saved.language;
      sendMode.value = saved.sendMode;
      reduceMotion.value = saved.reduceMotion;
      showTimestamps.value = saved.showTimestamps;
    };
    const syncCursor = () => {
      cursorSize.value = loadCursorSettings().size;
    };
    sync();
    syncCursor();
    const onSettings = (event: Event) => {
      sync(normalizeDesignSettings((event as CustomEvent<unknown>).detail));
    };
    const onCursor = () => syncCursor();
    const onStorage = () => {
      sync();
      syncCursor();
    };
    window.addEventListener(DESIGN_SETTINGS_EVENT, onSettings);
    window.addEventListener(CURSOR_SETTINGS_EVENT, onCursor);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(DESIGN_SETTINGS_EVENT, onSettings);
      window.removeEventListener(CURSOR_SETTINGS_EVENT, onCursor);
      window.removeEventListener("storage", onStorage);
    });
  });

  const patchDesign = $((patch: Partial<DesignSettings>) => {
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      bubbleMine: bubbleMine.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
      ...patch,
    });
  });

  const chooseRadius = $((next: RadiusId) => {
    radius.value = next;
    patchDesign({ radius: next });
  });

  const chooseDensity = $((next: DensityId) => {
    density.value = next;
    patchDesign({ density: next });
  });

  const chooseMessageLayout = $((next: MessageLayoutId) => {
    messageLayout.value = next;
    patchDesign({ messageLayout: next });
  });

  const chooseBubbleStyle = $((next: BubbleStyleId) => {
    bubbleStyle.value = next;
    patchDesign({ bubbleStyle: next });
  });

  const toggleBubbleMine = $(() => {
    const next = !bubbleMine.value;
    bubbleMine.value = next;
    patchDesign({ bubbleMine: next });
  });

  const chooseLanguage = $((next: LanguageId) => {
    language.value = next;
    patchDesign({ language: next });
  });

  const chooseSendMode = $((next: SendModeId) => {
    sendMode.value = next;
    patchDesign({ sendMode: next });
  });

  const toggleTimestamps = $(() => {
    const next = !showTimestamps.value;
    showTimestamps.value = next;
    patchDesign({ showTimestamps: next });
  });

  const toggleMotion = $(() => {
    const next = !reduceMotion.value;
    reduceMotion.value = next;
    patchDesign({ reduceMotion: next });
  });

  const chooseCursorSize = $((next: CursorSizeId) => {
    cursorSize.value = next;
    saveCursorSettings({ ...loadCursorSettings(), size: next });
  });

  return (
    <div class={cx("flex flex-col", props.compact ? "gap-3.5" : "gap-4")}>
      {has("theme") && (
        <div class="flex flex-col gap-4">
          <div>
            <h4 class={sectionLabel}>Color theme</h4>
            <div role="group" aria-label="Color theme" class="mt-2 grid grid-cols-2 gap-1.5">
              {PALETTES.map((option) => {
                const active = palette.value === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    title={option.blurb}
                    onClick$={() => setPalette(option.id)}
                    class={cx(
                      "group flex w-full items-center gap-2 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-colors duration-150",
                      focusRing,
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      class="flex h-6 w-7 shrink-0 overflow-hidden rounded-[4px] ring-1 ring-[var(--border-subtle)]"
                    >
                      {SWATCH_KEYS.map((key) => (
                        <span
                          key={key}
                          class="flex-1"
                          style={{
                            backgroundColor: option.swatches[effectiveMode.value][key],
                          }}
                        />
                      ))}
                    </span>
                    <span class="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
                      {option.label}
                    </span>
                    {active && (
                      <Icon
                        name="check"
                        size={11}
                        strokeWidth={2.5}
                        class="shrink-0 text-[var(--accent-text)]"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <h4 class={sectionLabel}>Color mode</h4>
            <div
              role="group"
              aria-label="Color mode"
              class="mt-2 flex items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5"
            >
              {MODES.map((item) => {
                const active = mode.value === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick$={() => setMode(item.id)}
                    class={cx(segButton, segState(active))}
                  >
                    <Icon name={item.icon} size={12} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {has("layout") && (
        <div>
          <h4 class={sectionLabel}>Message layout</h4>
          <div role="group" aria-label="Message layout" class="mt-2 grid grid-cols-2 gap-1.5">
            {MESSAGE_LAYOUT_OPTIONS.map((option) => {
              const active = messageLayout.value === option.id;
              const isBubbles = option.id === "bubbles";
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  title={option.blurb}
                  onClick$={() => chooseMessageLayout(option.id)}
                  class={cx(
                    "flex items-center gap-2 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-colors duration-150",
                    focusRing,
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                  )}
                >
                  <span
                    aria-hidden="true"
                    class={cx(
                      "flex h-7 w-9 shrink-0 flex-col justify-center gap-[3px] rounded-[5px] border p-1",
                      active
                        ? "border-[var(--accent-border)] bg-[var(--surface-0)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-1)]",
                    )}
                  >
                    {isBubbles ? (
                      <>
                        <span class="block h-[5px] w-5 self-start rounded-[2px] bg-[var(--text-tertiary)] opacity-70" />
                        <span class="block h-[5px] w-5 self-end rounded-[2px] bg-[var(--accent)]" />
                        <span class="block h-[5px] w-4 self-start rounded-[2px] bg-[var(--text-tertiary)] opacity-70" />
                      </>
                    ) : (
                      <>
                        <span class="flex items-center gap-1">
                          <span class="block size-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                          <span class="block h-[3px] w-5 rounded-full bg-[var(--text-tertiary)] opacity-75" />
                        </span>
                        <span class="flex items-center gap-1">
                          <span class="block size-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)] opacity-60" />
                          <span class="block h-[3px] w-5 rounded-full bg-[var(--text-tertiary)] opacity-75" />
                        </span>
                      </>
                    )}
                  </span>
                  <span class="min-w-0">
                    <span class="block text-[11.5px] font-semibold leading-tight">{option.label}</span>
                    <span class="mt-0.5 block text-[9px] leading-tight">{option.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {has("composer") && (
        <div>
          <h4 class={sectionLabel}>Composer</h4>
          <button
            type="button"
            role="switch"
            aria-checked={sendMode.value === "enter"}
            onClick$={() => chooseSendMode(sendMode.value === "enter" ? "editor" : "enter")}
            class={cx("mt-2", switchRow)}
          >
            <span class="min-w-0">
              <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                Press Enter to send
              </span>
              <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
                {sendMode.value === "enter"
                  ? "Shift+Enter adds a new line."
                  : "Enter adds a new line — use the Send button or Ctrl/⌘+Enter."}
              </span>
            </span>
            <SwitchPill on={sendMode.value === "enter"} />
          </button>
        </div>
      )}

      {has("bubbles") && messageLayout.value === "bubbles" && (
        <div>
          <h4 class={sectionLabel}>Bubble style</h4>
          <div role="group" aria-label="Bubble style" class="mt-2 grid grid-cols-2 gap-1">
            {BUBBLE_STYLE_OPTIONS.map((option) => {
              const active = bubbleStyle.value === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  title={option.blurb}
                  onClick$={() => chooseBubbleStyle(option.id)}
                  class={cx(
                    "inline-flex h-7 w-full items-center justify-center rounded-[var(--radius-md)] border px-2 text-[11px] font-semibold transition-colors duration-150",
                    focusRing,
                    active
                      ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[var(--shadow-1)]"
                      : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={bubbleMine.value}
            disabled={bubbleStyle.value === "none"}
            onClick$={() => toggleBubbleMine()}
            class={cx(
              "mt-1.5",
              switchRow,
              bubbleStyle.value === "none"
                ? "cursor-not-allowed opacity-55"
                : "hover:border-[var(--border-strong)]",
            )}
          >
            <span class="min-w-0">
              <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                Bubble my messages
              </span>
              <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
                {bubbleStyle.value === "none"
                  ? "Unavailable while bubble style is No bubbles."
                  : "Show your own messages as bubbles. Others keep the style above."}
              </span>
            </span>
            <SwitchPill on={bubbleMine.value} />
          </button>
        </div>
      )}

      {has("shape") && (
        <div class="grid grid-cols-2 gap-3">
          <div class="min-w-0">
            <h4 class={sectionLabel}>Corners</h4>
            <p class="mt-1 text-[9.5px] leading-tight text-[var(--text-tertiary)]">
              Shape of buttons and cards
            </p>
            <div role="group" aria-label="Corner radius" class="mt-1.5 flex flex-col gap-1">
              {RADIUS_OPTIONS.map((option) => {
                const active = radius.value === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    title={option.blurb}
                    onClick$={() => chooseRadius(option.id)}
                    class={cx(
                      "flex h-7 w-full items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 text-[11px] font-semibold transition-colors duration-150",
                      focusRing,
                      active
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      class="size-3 shrink-0 border border-current"
                      style={{ borderRadius: `${Math.max(1, option.preview / 4)}px` }}
                    />
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div class="min-w-0">
            <h4 class={sectionLabel}>Density</h4>
            <p class="mt-1 text-[9.5px] leading-tight text-[var(--text-tertiary)]">
              Spacing across the interface
            </p>
            <div role="group" aria-label="Layout density" class="mt-1.5 flex flex-col gap-1">
              {DENSITY_OPTIONS.map((option) => {
                const active = density.value === option.id;
                const bars = DENSITY_BARS[option.id];
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={active}
                    title={option.blurb}
                    onClick$={() => chooseDensity(option.id)}
                    class={cx(
                      "flex h-7 w-full items-center gap-1.5 rounded-[var(--radius-sm)] border px-2 text-[11px] font-semibold transition-colors duration-150",
                      focusRing,
                      active
                        ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                        : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                    )}
                  >
                    <span aria-hidden="true" class={cx("flex w-3.5 shrink-0 flex-col", bars.wrap)}>
                      <span class={cx("block w-full rounded-full bg-current opacity-85", bars.bar)} />
                      <span class={cx("block w-4/5 rounded-full bg-current opacity-55", bars.bar)} />
                      <span class={cx("block w-3/5 rounded-full bg-current opacity-35", bars.bar)} />
                    </span>
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {has("cursor") && (
        <div>
          <h4 class={sectionLabel}>Cursor size</h4>
          <div
            role="group"
            aria-label="Cursor size"
            class="mt-2 flex items-center gap-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] p-0.5"
          >
            {CURSOR_SIZES.map((item) => {
              const active = cursorSize.value === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  title={`${item.label} · ${item.px}px`}
                  onClick$={() => chooseCursorSize(item.id)}
                  class={cx(segButton, segState(active))}
                >
                  {item.label}
                  <span class="font-mono text-[9px]">{item.px}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {has("language") && (
        <div>
          <h4 class={sectionLabel}>Language</h4>
          <label class="mt-2 flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1.5">
            <span class="min-w-0">
              <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                Interface language
              </span>
              <span class="mt-0.5 block text-[9.5px] leading-tight text-[var(--text-tertiary)]">
                Saved for later; interface text is English-only for now
              </span>
            </span>
            <select
              aria-label="Interface language"
              value={language.value}
              onChange$={(_, el) => chooseLanguage(el.value as LanguageId)}
              class={cx(
                "h-7 max-w-[120px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
              )}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {(has("timestamps") || has("motion")) && (
        <div>
          <h4 class={sectionLabel}>Display</h4>
          <div class="mt-2 flex flex-col gap-1.5">
            {has("timestamps") && (
              <button
                type="button"
                role="switch"
                aria-checked={showTimestamps.value}
                onClick$={() => toggleTimestamps()}
                class="flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <span class="min-w-0">
                  <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                    Show timestamps
                  </span>
                  <span class="mt-0.5 block text-[9.5px] leading-tight text-[var(--text-tertiary)]">
                    Show message times in chat
                  </span>
                </span>
                <SwitchPill on={showTimestamps.value} />
              </button>
            )}

            {has("motion") && (
              <button
                type="button"
                role="switch"
                aria-checked={reduceMotion.value}
                onClick$={() => toggleMotion()}
                class="flex min-h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 py-1.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <span class="min-w-0">
                  <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">
                    Reduce motion
                  </span>
                  <span class="mt-0.5 block text-[9.5px] leading-snug text-[var(--text-tertiary)]">
                    Turn off animations and transitions
                  </span>
                </span>
                <SwitchPill on={reduceMotion.value} />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
