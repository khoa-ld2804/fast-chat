import {
  $,
  component$,
  useId,
  useOnDocument,
  useSignal,
  useTask$,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { cx } from "~/components/ui/cx";
import { AccountPanel } from "~/components/settings/personal/AccountPanel";
import { WorkspaceRoleSwitcher } from "~/components/settings/workspace/WorkspaceRoleSwitcher";
import { SettingsHeader } from "~/components/settings/dialog/SettingsHeader";
import { SettingsNav } from "~/components/settings/dialog/SettingsNav";
import { SectionLoading } from "~/components/settings/dialog/SectionLoading";
import {
  loadSectionPanel,
  type SectionPanelComponent,
} from "~/components/settings/dialog/sectionLoader";
import { prefersReducedMotion } from "~/components/settings/reduced-motion";
import {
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

const FADE_MS = 130;

export const SettingsDialog = component$<SettingsDialogProps>((props) => {
  const titleId = useId();
  const section = useSignal<SettingsSectionId>(
    isSettingsSectionId(props.initialSection) ? props.initialSection : "account",
  );
  const query = useSignal("");
  const panelRef = useSignal<HTMLDivElement>();
  const overlayRef = useSignal<HTMLDivElement>();
  const contentRef = useSignal<HTMLElement>();
  const closing = useSignal(false);
  const closeTimer = useSignal<number | null>(null);
  const activePanel = useSignal<SectionPanelComponent | null>(null);

  const active = getSettingsSection(section.value);
  const sections = searchSettingsSections(query.value);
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

  const selectSection = $((id: SettingsSectionId) => {
    section.value = id;
    query.value = "";
    props.onSectionChange$?.(id);
    const content = contentRef.value;
    if (content) content.scrollTop = 0;
  });

  const setQuery = $((next: string) => {
    query.value = next;
  });

  const closeDialog = $(() => {
    if (closing.value) return;
    closing.value = true;
    if (prefersReducedMotion()) {
      props.onClose$();
      return;
    }
    closeTimer.value = window.setTimeout(() => {
      closeTimer.value = null;
      props.onClose$();
    }, FADE_MS);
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
        <SettingsHeader titleId={titleId} activeLabel={active.label} onClose$={closeDialog} />

        <div class="flex min-h-0 flex-1 max-sm:flex-col">
          <SettingsNav
            query={query.value}
            sections={sections}
            activeId={section.value}
            onQuery$={setQuery}
            onSelect$={selectSection}
          />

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
                  <SectionLoading label={active.label} />
                )}
              </div>
            ) : activePanel.value ? (
              <activePanel.value />
            ) : (
              <SectionLoading label={active.label} />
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
