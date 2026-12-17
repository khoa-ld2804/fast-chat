import {
  $,
  component$,
  isBrowser,
  useOnDocument,
  useSignal,
  useTask$,
  useVisibleTask$,
} from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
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
  SEND_MODE_OPTIONS,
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
  type PaletteSwatches,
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

const SWATCH_KEYS: readonly (keyof PaletteSwatches)[] = [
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

/** Inline theme + layout preference controls (shared by gear menu and dialog). */
export const SettingsControls = component$<{ compact?: boolean }>((props) => {
  const { mode, palette, setMode, setPalette } = useThemeController();
  const radius = useSignal<RadiusId>("soft");
  const density = useSignal<DensityId>("comfortable");
  const cursorSize = useSignal<CursorSizeId>("standard");
  const messageLayout = useSignal<MessageLayoutId>("bubbles");
  const bubbleStyle = useSignal<BubbleStyleId>("solid");
  const language = useSignal<LanguageId>("en");
  const sendMode = useSignal<SendModeId>("enter");
  const reduceMotion = useSignal(false);
  const showTimestamps = useSignal(true);

  useTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: DesignSettings) => {
      const saved = next ?? loadDesignSettings();
      radius.value = saved.radius;
      density.value = saved.density;
      messageLayout.value = saved.messageLayout;
      bubbleStyle.value = saved.bubbleStyle;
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

  const chooseRadius = $((next: RadiusId) => {
    radius.value = next;
    saveDesignSettings({
      radius: next,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseDensity = $((next: DensityId) => {
    density.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: next,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseMessageLayout = $((next: MessageLayoutId) => {
    messageLayout.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: next,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseBubbleStyle = $((next: BubbleStyleId) => {
    bubbleStyle.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: next,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseLanguage = $((next: LanguageId) => {
    language.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: next,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseSendMode = $((next: SendModeId) => {
    sendMode.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: next,
      reduceMotion: reduceMotion.value,
      showTimestamps: showTimestamps.value,
    });
  });

  const toggleTimestamps = $(() => {
    const next = !showTimestamps.value;
    showTimestamps.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: reduceMotion.value,
      showTimestamps: next,
    });
  });

  const toggleMotion = $(() => {
    const next = !reduceMotion.value;
    reduceMotion.value = next;
    saveDesignSettings({
      radius: radius.value,
      density: density.value,
      messageLayout: messageLayout.value,
      bubbleStyle: bubbleStyle.value,
      language: language.value,
      sendMode: sendMode.value,
      reduceMotion: next,
      showTimestamps: showTimestamps.value,
    });
  });

  const chooseCursorSize = $((next: CursorSizeId) => {
    cursorSize.value = next;
    saveCursorSettings({ ...loadCursorSettings(), size: next });
  });

  return (
    <div class={cx("flex flex-col", props.compact ? "gap-3.5" : "gap-4")}>
      <div>
        <h4 class={sectionLabel}>Theme</h4>
        <div role="group" aria-label="Color palette" class="mt-2 grid grid-cols-2 gap-1.5">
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
                      style={{ backgroundColor: option.swatches[key] }}
                    />
                  ))}
                </span>
                <span class="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--text-primary)]">
                  {option.label}
                </span>
                {active && (
                  <Icon name="check" size={11} strokeWidth={2.5} class="shrink-0 text-[var(--accent-text)]" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h4 class={sectionLabel}>Mode</h4>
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

      <div>
        <h4 class={sectionLabel}>Messages</h4>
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
                      <span class="flex items-center gap-1">
                        <span class="block size-1.5 shrink-0 rounded-full bg-[var(--text-tertiary)] opacity-60" />
                        <span class="block h-[3px] w-4 rounded-full bg-[var(--text-tertiary)] opacity-75" />
                      </span>
                    </>
                  )}
                </span>
                <span class="min-w-0">
                  <span class="block text-[11.5px] font-semibold leading-tight">{option.label}</span>
                  <span class="mt-0.5 block text-[9px] leading-tight opacity-70">
                    {isBubbles ? "Messenger" : "Slack · Discord"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h4 class={sectionLabel}>Composer · send keys</h4>
        <div role="group" aria-label="Composer send keys" class="mt-2 grid grid-cols-2 gap-1.5">
          {SEND_MODE_OPTIONS.map((option) => {
            const active = sendMode.value === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                title={option.subtitle}
                onClick$={() => chooseSendMode(option.id)}
                class={cx(
                  "flex flex-col items-start gap-0.5 rounded-[var(--radius-md)] border px-2 py-1.5 text-left transition-colors duration-150",
                  focusRing,
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                )}
              >
                <span class="text-[11.5px] font-semibold leading-tight">{option.label}</span>
                <span class="text-[9px] leading-tight opacity-70">{option.subtitle}</span>
              </button>
            );
          })}
        </div>
      </div>

      {messageLayout.value === "bubbles" && (
        <div>
          <h4 class={sectionLabel}>Bubble style</h4>
          <div
            role="group"
            aria-label="Bubble style"
            class="mt-2 grid grid-cols-2 gap-1"
          >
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
        </div>
      )}

      <div class="grid grid-cols-2 gap-3">
        <div class="min-w-0">
          <h4 class={sectionLabel}>Corners</h4>
          <div
            role="group"
            aria-label="Corner radius"
            class="mt-2 flex flex-col gap-1"
          >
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
          <div role="group" aria-label="Layout density" class="mt-2 flex flex-col gap-1">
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

      <div>
        <h4 class={sectionLabel}>Pointer</h4>
        <div
          role="group"
          aria-label="Pointer size"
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
                <span class="font-mono text-[9px] opacity-65">{item.px}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <h4 class={sectionLabel}>General</h4>
        <div class="mt-2 flex flex-col gap-1.5">
          <label class="flex h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5">
            <span class="text-[11.5px] font-semibold text-[var(--text-primary)]">Language</span>
            <select
              aria-label="Interface language"
              value={language.value}
              onChange$={(_, el) => chooseLanguage(el.value as LanguageId)}
              class="h-7 max-w-[150px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] px-2 text-[11.5px] font-medium text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            role="switch"
            aria-checked={showTimestamps.value}
            onClick$={() => toggleTimestamps()}
            class="flex h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <span class="text-[11.5px] font-semibold text-[var(--text-primary)]">Show timestamps</span>
            <span
              aria-hidden="true"
              class={cx(
                "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150",
                showTimestamps.value
                  ? "border-[var(--accent)] bg-[var(--accent)]"
                  : "border-[var(--border-strong)] bg-[var(--surface-3)]",
              )}
            >
              <span
                class={cx(
                  "absolute top-1/2 block size-3 -translate-y-1/2 rounded-full bg-[var(--text-primary)] transition-transform duration-150",
                  showTimestamps.value
                    ? "translate-x-[16px] bg-[var(--text-on-accent)]"
                    : "translate-x-[2px]",
                )}
              />
            </span>
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={reduceMotion.value}
            onClick$={() => toggleMotion()}
            class="flex h-9 items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 text-left transition-colors duration-150 hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <span class="min-w-0">
              <span class="block text-[11.5px] font-semibold leading-tight text-[var(--text-primary)]">Reduce motion</span>
              <span class="mt-0.5 block text-[9.5px] leading-tight text-[var(--text-tertiary)]">Instant transitions, no fades</span>
            </span>
            <span
              aria-hidden="true"
              class={cx(
                "relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150",
                reduceMotion.value
                  ? "border-[var(--accent)] bg-[var(--accent)]"
                  : "border-[var(--border-strong)] bg-[var(--surface-3)]",
              )}
            >
              <span
                class={cx(
                  "absolute top-1/2 block size-3 -translate-y-1/2 rounded-full transition-transform duration-150",
                  reduceMotion.value
                    ? "translate-x-[16px] bg-[var(--text-on-accent)]"
                    : "translate-x-[2px] bg-[var(--text-primary)]",
                )}
              />
            </span>
          </button>
        </div>
      </div>
    </div>
  );
});

/** Gear trigger with the theme + layout preferences popover. */
export const SettingsMenu = component$(() => {
  const open = useSignal(false);
  const rootRef = useSignal<HTMLDivElement>();
  const triggerRef = useSignal<HTMLButtonElement>();
  const panelRef = useSignal<HTMLDivElement>();

  useOnDocument(
    "keydown",
    $((event) => {
      if (open.value && event.key === "Escape") {
        open.value = false;
        triggerRef.value?.focus();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      const root = rootRef.value;
      if (open.value && root && !root.contains(event.target as Node)) {
        open.value = false;
      }
    }),
  );

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    if (!track(() => open.value)) return;
    panelRef.value?.focus();
  });

  return (
    <div ref={rootRef} class="relative inline-block select-none">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open.value}
        aria-label="Settings: theme and preferences"
        title="Settings"
        onClick$={() => {
          open.value = !open.value;
        }}
        class={cx(
          "group inline-flex size-8 items-center justify-center rounded-full border transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
          open.value
            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
            : "border-[var(--border-subtle)] bg-[var(--surface-1)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
        )}
      >
        <Icon
          name="settings"
          size={15}
          class="transition-transform duration-300 ease-out group-hover:rotate-45"
        />
      </button>

      {open.value && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Settings"
          tabIndex={-1}
          class="absolute top-[calc(100%+8px)] right-0 z-50 max-h-[calc(100vh-84px)] w-[324px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-3.5 shadow-[var(--shadow-2)] focus:outline-none"
        >
          <div class="mb-3 flex items-baseline justify-between gap-2">
            <div>
              <span class="block font-mono text-[8.5px] font-semibold uppercase tracking-[0.16em] text-[var(--accent-text)]">
                Preferences · General
              </span>
              <span class="mt-1 block font-display text-[18px] font-bold leading-none tracking-[-0.03em] text-[var(--text-primary)]">
                Appearance &amp; behavior
              </span>
            </div>
            <button
              type="button"
              aria-label="Close settings"
              onClick$={() => {
                open.value = false;
                triggerRef.value?.focus();
              }}
              class="inline-flex size-6 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="x" size={13} />
            </button>
          </div>

          <SettingsControls compact />

          <div class="mt-3.5 border-t border-[var(--border-subtle)] pt-2.5">
            <Link
              href="/cursors/"
              onClick$={() => (open.value = false)}
              class="flex items-center justify-between gap-2 rounded-[var(--radius-md)] px-2 py-1.5 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span>Customize cursor</span>
              <span aria-hidden="true" class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                studio →
              </span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
});

export default SettingsMenu;
