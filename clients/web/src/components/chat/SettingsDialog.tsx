import { component$, useId, useSignal, type QRL } from "@qwik.dev/core";
import { Link } from "@qwik.dev/router";
import { SettingsControls } from "~/components/SettingsMenu";
import { Icon } from "~/components/Icon";
import { Avatar, IconButton, Kbd, Switch, cx, type ChatUser } from "./primitives";

export interface SettingsDialogProps {
  currentUser: ChatUser;
  onSave$: QRL<(name: string) => void>;
  onClose$: QRL<() => void>;
  onSignOut$: QRL<() => void>;
}

const NOTIFICATIONS = [
  { key: "dms", label: "Direct messages", desc: "Notify me when someone writes to me directly.", initial: true },
  { key: "mentions", label: "Mentions and replies", desc: "Notify me when I am mentioned or a thread I follow continues.", initial: true },
  { key: "sounds", label: "Message sounds", desc: "A soft chime for new messages while the window is focused.", initial: false },
] as const;

const sectionLabel =
  "m-0 font-mono text-[9.5px] font-semibold uppercase tracking-[0.18em] text-[var(--text-secondary)]";

export const SettingsDialog = component$<SettingsDialogProps>((props) => {
  const { onSave$, onClose$, onSignOut$ } = props;
  const titleId = useId();
  const nameId = useId();
  const name = useSignal(props.currentUser.name);
  const currentUser = props.currentUser;
  const toggles = useSignal<Record<string, boolean>>({
    dms: NOTIFICATIONS[0].initial,
    mentions: NOTIFICATIONS[1].initial,
    sounds: NOTIFICATIONS[2].initial,
  });

  const canSave = name.value.trim().length > 0;

  return (
    <div
      role="presentation"
      class="ui-overlay absolute inset-0 z-[60] flex items-center justify-center bg-[var(--overlay,color-mix(in_srgb,var(--surface-0)_72%,transparent))] p-4 backdrop-blur-[3px]"
      onClick$={(e) => {
        if (e.target === e.currentTarget) onClose$();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        class="flex max-h-full w-full max-w-[560px] flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)]"
      >
        {/* Header */}
        <header
          class="relative flex shrink-0 items-center gap-3 overflow-hidden border-b border-[var(--border-subtle)] px-6 pb-5 pt-6"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 78%, var(--surface-1)) 0%, var(--surface-1) 74%)",
          }}
        >
          <span
            class="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
            style={{ background: "linear-gradient(90deg, var(--accent), var(--accent-2))" }}
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1">
            <span class="block font-mono text-[9px] font-semibold uppercase tracking-[0.2em] text-[var(--accent-text)]">
              Preferences
            </span>
            <h2
              id={titleId}
              class="m-0 mt-1.5 font-display text-[30px] font-bold leading-none tracking-[-0.04em] text-[var(--text-primary)]"
            >
              Settings
            </h2>
          </div>
          <IconButton name="x" label="Close settings" onClick$={() => onClose$()} />
        </header>

        {/* Body */}
        <div class="min-h-0 flex-1 overflow-y-auto px-6 [scrollbar-width:thin]">
          {/* Profile */}
          <section aria-labelledby="settings-profile-label" class="border-t border-[var(--border-subtle)] py-4">
            <h3 id="settings-profile-label" class={sectionLabel}>
              Profile
            </h3>
            <div class="mt-3 flex items-start gap-3.5">
              <Avatar name={name.value.trim() || currentUser.name} tone={currentUser.tone} size={44} />
              <div class="min-w-0 flex-1">
                <div class="flex items-baseline justify-between gap-2">
                  <label for={nameId} class="text-[11px] font-medium text-[var(--text-secondary)]">
                    Display name
                  </label>
                  <span class="font-mono text-[9.5px] tabular-nums text-[var(--text-tertiary)]">
                    {name.value.length}/32
                  </span>
                </div>
                <input
                  id={nameId}
                  type="text"
                  maxLength={32}
                  value={name.value}
                  autoComplete="off"
                  placeholder="Your name"
                  onInput$={(_, el) => (name.value = el.value)}
                  class="mt-1 h-10 w-full border-b-2 border-[var(--border-subtle)] bg-transparent font-display text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[14px] placeholder:font-normal placeholder:tracking-normal placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p class="m-0 mt-1.5 truncate text-[11px] leading-tight text-[var(--text-secondary)]">
                  {currentUser.handle ? `@${currentUser.handle}` : "Local profile"}
                  {currentUser.role ? ` · ${currentUser.role}` : ""}
                </p>
              </div>
            </div>
          </section>

          {/* General → Appearance & theme */}
          <section aria-labelledby="settings-general-label" class="border-t border-[var(--border-subtle)] py-4">
            <div class="flex items-baseline justify-between gap-2">
              <h3 id="settings-general-label" class={sectionLabel}>
                General
              </h3>
              <span class="font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--text-tertiary)]">
                Appearance · theme · pointer
              </span>
            </div>
            <div class="mt-3">
              <SettingsControls compact />
            </div>
            <Link
              href="/cursors/"
              onClick$={() => onClose$()}
              class="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:border-[var(--accent-border)] hover:text-[var(--accent-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span>Shape, colors &amp; motion</span>
              <span aria-hidden="true" class="font-mono text-[10.5px] text-[var(--text-tertiary)]">
                Cursor studio →
              </span>
            </Link>
          </section>

          {/* Notifications */}
          <section aria-labelledby="settings-notifications-label" class="border-t border-[var(--border-subtle)] py-4">
            <h3 id="settings-notifications-label" class={sectionLabel}>
              Notifications
            </h3>
            <div class="mt-1">
              {NOTIFICATIONS.map((item) => (
                <div
                  key={item.key}
                  class="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] py-3 last:border-b-0 last:pb-0"
                >
                  <div class="min-w-0 flex-1">
                    <div class="text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">{item.label}</div>
                    <p class="m-0 mt-1 text-[11.5px] leading-snug text-[var(--text-secondary)]">{item.desc}</p>
                  </div>
                  <Switch
                    checked={!!toggles.value[item.key]}
                    label={item.label}
                    onChange$={() => (toggles.value = { ...toggles.value, [item.key]: !toggles.value[item.key] })}
                  />
                </div>
              ))}
            </div>
          </section>

          {/* About */}
          <section aria-labelledby="settings-about-label" class="border-t border-[var(--border-subtle)] py-4">
            <h3 id="settings-about-label" class={sectionLabel}>
              About this build
            </h3>
            <div class="mt-3 grid grid-cols-3 gap-4">
              {[
                { k: "Version", v: "0.1.0 preview" },
                { k: "Stack", v: "Qwik 2 RC · Tailwind 4" },
                { k: "Data", v: "Local mock" },
              ].map((row, i) => (
                <div key={row.k} class={cx("min-w-0", i > 0 && "border-l border-[var(--border-subtle)] pl-4")}>
                  <div class="font-mono text-[9px] uppercase tracking-[0.14em] text-[var(--text-tertiary)]">
                    {row.k}
                  </div>
                  <div class="mt-1 text-[12px] font-medium leading-snug text-[var(--text-primary)]">{row.v}</div>
                </div>
              ))}
            </div>
          </section>

          {/* Sign out */}
          <section
            aria-label="Sign out"
            class="flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] py-4"
          >
            <div class="min-w-0">
              <div class="text-[12.5px] font-semibold leading-tight text-[var(--text-primary)]">Sign out</div>
              <p class="m-0 mt-1 truncate text-[11.5px] leading-snug text-[var(--text-secondary)]">
                End this session on this device.
              </p>
            </div>
            <button
              type="button"
              onClick$={() => onSignOut$()}
              class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--danger)] px-3.5 text-[12px] font-semibold text-[var(--danger)] transition-colors duration-150 hover:bg-[var(--danger-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <Icon name="log-out" size={13} />
              Sign out
            </button>
          </section>
        </div>

        {/* Footer */}
        <footer class="flex h-[58px] shrink-0 items-center justify-between gap-3 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-6">
          <span class="hidden items-center gap-2 font-mono text-[9px] uppercase tracking-[0.12em] text-[var(--text-tertiary)] sm:flex">
            <Kbd>Esc</Kbd>
            Close
          </span>
          <div class="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick$={() => onClose$()}
              class="inline-flex h-9 items-center rounded-full px-4 text-[12px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick$={() => onSave$(name.value.trim())}
              class={cx(
                "inline-flex h-9 items-center rounded-full px-5 text-[12.5px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                canSave
                  ? "bg-[var(--accent)] text-[var(--text-on-accent)] shadow-[0_6px_18px_-6px_color-mix(in_srgb,var(--accent)_70%,transparent)] hover:bg-[var(--accent-hover)]"
                  : "cursor-not-allowed bg-[var(--surface-2)] text-[var(--text-tertiary)]",
              )}
            >
              Save changes
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
});
