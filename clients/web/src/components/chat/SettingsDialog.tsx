import {
  $,
  component$,
  isBrowser,
  useId,
  useOnDocument,
  useSignal,
  useTask$,
  useVisibleTask$,
  type Component,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import { AccountPanel } from "~/components/settings/personal/AccountPanel";
import { WorkspaceRoleSwitcher } from "~/components/settings/workspace/WorkspaceRoleSwitcher";
import {
  SETTINGS_GROUPS,
  getSettingsSection,
  isSettingsSectionId,
  searchSettingsSections,
  type SettingsSectionId,
} from "~/components/settings/sections";
import type { ChatUser } from "./primitives";

export interface SettingsDialogProps {
  currentUser: ChatUser;
  onSave$: QRL<(name: string) => void>;
  onClose$: QRL<() => void>;
  onSignOut$: QRL<() => void>;
  /** Section to open on mount (deep link via `?settings=<id>`). */
  initialSection?: SettingsSectionId;
  /** Host sync hook so the URL can mirror the active section. */
  onSectionChange$?: QRL<(section: SettingsSectionId) => void>;
  /** Host toast for actions started inside Settings (e.g. copy, save). */
  onToast$?: QRL<(message: string) => void>;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

type WorkspacePanelComponent = Component<{ class?: string }>;

/* Every section except Account is loaded on demand (per-section dynamic import)
 * so opening Settings only pays for the active section. Account stays eager
 * because it is the default/first paint. Vite/Qwik split each import into its
 * own chunk; hovering/focusing a nav item warms it early. */
async function loadSectionPanel(id: SettingsSectionId): Promise<WorkspacePanelComponent | null> {
  switch (id) {
    case "appearance":
      return (await import("~/components/settings/personal/AppearancePanel")).AppearancePanel;
    case "composer":
      return (await import("~/components/settings/personal/ComposerPanel")).ComposerPanel;
    case "notifications":
      return (await import("~/components/settings/personal/NotificationsPanel")).NotificationsPanel;
    case "privacy":
      return (await import("~/components/settings/personal/PrivacyPanel")).PrivacyPanel;
    case "advanced":
      return (await import("~/components/settings/personal/AdvancedPanel")).AdvancedPanel;
    case "general":
      return (await import("~/components/settings/workspace/WorkspaceGeneralPanel")).WorkspaceGeneralPanel;
    case "members":
      return (await import("~/components/settings/workspace/MembersPanel")).MembersPanel;
    case "permissions":
      return (await import("~/components/settings/workspace/PermissionsPanel")).PermissionsPanel;
    case "audit":
      return (await import("~/components/settings/workspace/AuditPanel")).AuditPanel;
    case "danger":
      return (await import("~/components/settings/workspace/DangerZonePanel")).DangerZonePanel;
    default:
      return null;
  }
}

const closeButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

export const SettingsDialog = component$<SettingsDialogProps>((props) => {
  const titleId = useId();
  const section = useSignal<SettingsSectionId>(
    isSettingsSectionId(props.initialSection) ? props.initialSection : "account",
  );
  const query = useSignal("");
  const panelRef = useSignal<HTMLDivElement>();
  const overlayRef = useSignal<HTMLDivElement>();
  const contentRef = useSignal<HTMLElement>();
  const searchRef = useSignal<HTMLInputElement>();
  const closing = useSignal(false);
  const closeTimer = useSignal<number | null>(null);
  const activePanel = useSignal<WorkspacePanelComponent | null>(null);

  const active = getSettingsSection(section.value);
  const filtered = searchSettingsSections(query.value);
  const isWorkspace = active.group === "workspace";

  useTask$(({ track, cleanup }) => {
    const id = track(() => section.value);
    if (id === "account") {
      activePanel.value = null;
      return;
    }
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    activePanel.value = null;
    loadSectionPanel(id).then((panel) => {
      if (cancelled) return;
      activePanel.value = panel;
    });
  });

  const preloadSectionPanel = $((id: SettingsSectionId) => {
    if (!isSettingsSectionId(id) || id === "account") return;
    void loadSectionPanel(id);
  });

  const selectSection = $((id: SettingsSectionId) => {
    section.value = id;
    query.value = "";
    props.onSectionChange$?.(id);
    const content = contentRef.value;
    if (content) content.scrollTop = 0;
  });

  const clearSearch = $(() => {
    query.value = "";
    searchRef.value?.focus();
  });

  const closeDialog = $(() => {
    if (closing.value) return;
    closing.value = true;
    const reduced =
      !isBrowser ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.documentElement.dataset.motion === "reduced";
    if (reduced) {
      props.onClose$();
      return;
    }
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      props.onClose$();
    }, 130);
  });

  // Escape closes with the same fade-out regardless of which control has focus.
  useOnDocument(
    "keydown",
    $((event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDialog();
      }
    }),
  );

  const focusEdge = $((edge: "first" | "last") => {
    const panel = panelRef.value;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => !el.hasAttribute("data-focus-guard") && el.offsetParent !== null,
    );
    const target = edge === "first" ? items[0] : items[items.length - 1];
    target?.focus();
  });

  // Initial focus on the close button (first control) + restore focus to the opener.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.value;
    const first = panel?.querySelector<HTMLElement>('button[aria-label="Close settings"]');
    (first ?? panel)?.focus();
    cleanup(() => {
      if (closeTimer.value !== null) {
        window.clearTimeout(closeTimer.value);
        closeTimer.value = null;
      }
      if (previous && previous.isConnected) previous.focus();
    });
  });

  const sections = filtered;

  return (
    <div
      ref={overlayRef}
      role="presentation"
      data-settings-backdrop="true"
      class={cx(
        "ui-overlay absolute inset-0 z-[60] flex items-center justify-center bg-[var(--overlay)] p-4 max-sm:p-0",
        closing.value && "ui-fade-out",
      )}
      onClick$={(event) => {
        if (event.target === overlayRef.value) closeDialog();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        class={cx(
          "flex h-[min(760px,calc(100dvh-2rem))] w-full max-w-[940px] flex-col overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] focus:outline-none max-sm:h-full max-sm:max-h-none max-sm:rounded-none max-sm:border-0",
          closing.value && "ui-fade-out",
        )}
      >
        <span
          tabIndex={0}
          aria-hidden="true"
          data-focus-guard="true"
          class="sr-only"
          onFocus$={() => focusEdge("last")}
        />
        {/* Header */}
        <header class="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-[var(--border-subtle)] bg-[var(--surface-1)] px-3.5 sm:px-5">
          <span
            aria-hidden="true"
            class="block size-2.5 shrink-0 rounded-[var(--radius-sm)] bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]"
          />
          <h1
            id={titleId}
            class="m-0 font-display text-[17px] font-bold leading-none tracking-[-0.025em] text-[var(--text-primary)]"
          >
            Settings
          </h1>
          <span class="mt-0.5 hidden truncate text-[12px] text-[var(--text-tertiary)] sm:inline">
            {active.label}
          </span>
          <span class="flex-1" />
          <button
            type="button"
            title="Close settings"
            aria-label="Close settings"
            onClick$={() => closeDialog()}
            class={closeButton}
          >
            <Icon name="x" size={16} />
          </button>
        </header>

        <div class="flex min-h-0 flex-1 max-sm:flex-col">
          {/* Navigation rail */}
          <aside class="flex w-[228px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-0)] max-sm:w-full max-sm:flex-none max-sm:border-r-0 max-sm:border-b">
            <div class="px-3 pb-2 pt-3 max-sm:pb-1.5 max-sm:pt-2.5">
              <div class="relative">
                <Icon
                  name="search"
                  size={13}
                  class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)]"
                />
                <input
                  ref={searchRef}
                  type="text"
                  inputMode="search"
                  value={query.value}
                  placeholder="Search settings"
                  aria-label="Search settings"
                  autoComplete="off"
                  onInput$={(_, el) => (query.value = el.value)}
                  class={cx(
                    "h-8 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-1)] pl-8 pr-7 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent-border)]",
                    focusRing,
                  )}
                />
                {query.value ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    title="Clear search"
                    onClick$={() => clearSearch()}
                    class="absolute right-1.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-[var(--text-tertiary)] transition-colors duration-150 hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    <Icon name="x" size={11} />
                  </button>
                ) : null}
              </div>
            </div>

            <nav
              aria-label="Settings sections"
              class="min-h-0 flex-1 overflow-y-auto px-2 pb-3 max-sm:flex max-sm:flex-none max-sm:items-center max-sm:gap-1 max-sm:overflow-x-auto max-sm:overflow-y-hidden max-sm:whitespace-nowrap max-sm:border-t max-sm:border-[var(--border-subtle)] max-sm:px-2 max-sm:py-1.5"
            >
              {SETTINGS_GROUPS.map((group) => {
                const items = sections.filter((item) => item.group === group.id);
                if (items.length === 0) return null;
                return (
                  <div
                    key={group.id}
                    class="max-sm:flex max-sm:items-center max-sm:gap-1"
                  >
                    <div class="mb-1 mt-2.5 px-2.5 text-[11px] font-semibold leading-none text-[var(--text-secondary)] max-sm:hidden">
                      {group.label}
                    </div>
                    <div class="flex flex-col gap-0.5 max-sm:flex-row max-sm:items-center max-sm:gap-1">
                      {items.map((item) => {
                        const isActive = section.value === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            aria-current={isActive ? "page" : undefined}
                            data-settings-section={item.id}
                            onMouseEnter$={() => preloadSectionPanel(item.id)}
                            onFocus$={() => preloadSectionPanel(item.id)}
                            onClick$={() => selectSection(item.id)}
                            class={cx(
                              "flex h-8 w-full shrink-0 items-center gap-2 rounded-[var(--radius-sm)] px-2.5 text-left text-[12.5px] transition-colors duration-150 max-sm:w-auto",
                              focusRing,
                              isActive
                                ? "bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                            )}
                          >
                            <Icon
                              name={item.icon}
                              size={14}
                              class={cx(
                                "shrink-0",
                                isActive
                                  ? "text-[var(--accent-text)]"
                                  : "text-[var(--text-tertiary)]",
                              )}
                            />
                            <span class="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {sections.length === 0 ? (
                <div class="px-2.5 py-4 text-[12px] leading-relaxed text-[var(--text-tertiary)] max-sm:flex max-sm:items-center max-sm:gap-2 max-sm:py-1">
                  <span>No sections match “{query.value.trim()}”.</span>
                  <button
                    type="button"
                    onClick$={() => clearSearch()}
                    class="font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    Clear search
                  </button>
                </div>
              ) : null}
            </nav>

            <div class="hidden border-t border-[var(--border-subtle)] px-3.5 py-2.5 text-[10.5px] leading-snug text-[var(--text-tertiary)] sm:block">
              Preview settings stay in this browser.
            </div>
          </aside>

          {/* Active section */}
          <section
            ref={contentRef}
            aria-label={`${active.label} settings`}
            class="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5"
          >
            {section.value === "account" ? (
              <AccountPanel
                currentUser={props.currentUser}
                onSave$={props.onSave$}
                onSignOut$={props.onSignOut$}
              />
            ) : isWorkspace ? (
              <div class="flex flex-col gap-5">
                <WorkspaceRoleSwitcher />
                {activePanel.value ? (
                  <activePanel.value />
                ) : (
                  <div
                    role="status"
                    aria-live="polite"
                    class="min-h-[180px] rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 text-[12px] text-[var(--text-tertiary)]"
                  >
                    Loading {active.label}…
                  </div>
                )}
              </div>
            ) : activePanel.value ? (
              <activePanel.value />
            ) : (
              <div
                role="status"
                aria-live="polite"
                class="min-h-[180px] rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-4 text-[12px] text-[var(--text-tertiary)]"
              >
                Loading {active.label}…
              </div>
            )}
          </section>
        </div>
        <span
          tabIndex={0}
          aria-hidden="true"
          data-focus-guard="true"
          class="sr-only"
          onFocus$={() => focusEdge("first")}
        />
      </div>
    </div>
  );
});
