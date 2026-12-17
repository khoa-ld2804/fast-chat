import {
  $,
  Slot,
  component$,
  useId,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type JSXChildren,
  type QRL,
} from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { IconButton } from "./IconButton";
import { cx } from "./cx";

export interface DialogProps {
  open: boolean;
  onOpenChange$: QRL<(open: boolean) => void>;
  title: string;
  description?: string;
  /** Panel width: 480px by default, 640px for larger content. */
  size?: "md" | "lg";
  /** Footer actions, right-aligned. */
  footer?: JSXChildren;
  children?: JSXChildren;
}

const panelSizes: Record<"md" | "lg", string> = {
  md: "max-w-[480px]",
  lg: "max-w-[640px]",
};

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Modal dialog: focus moves in on open and returns to the trigger on close; Esc and backdrop dismiss. */
export const Dialog = component$<DialogProps>((props) => {
  const { open, onOpenChange$ } = props;
  const titleId = useId();
  const descId = useId();
  const panelRef = useSignal<HTMLDivElement>();

  useOnDocument(
    "keydown",
    $((event) => {
      if (open && event.key === "Escape") onOpenChange$?.(false);
    }),
  );

  // Focus hand-off and scroll lock need the DOM, so they live in a client-only task.
  useVisibleTask$(({ cleanup, track }) => {
    if (!track(() => open)) return;
    const panel = panelRef.value;
    if (!panel) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = panel.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? panel).focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cleanup(() => {
      document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    });
  });

  const dismiss = $(() => onOpenChange$?.(false));

  return (
    <div
      class={cx(
        "fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 max-sm:p-3",
        !open && "hidden",
      )}
    >
      <div
        aria-hidden="true"
        class="ui-overlay fixed inset-0 bg-[var(--overlay,color-mix(in_srgb,var(--surface-0)_72%,transparent))] backdrop-blur-[2px]"
        onClick$={() => dismiss()}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={props.description ? descId : undefined}
        tabIndex={-1}
        onKeyDown$={(event) => {
          if (event.key !== "Tab") return;
          const panel = panelRef.value;
          if (!panel) return;
          const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
          if (items.length === 0) return;
          const first = items[0]!;
          const last = items[items.length - 1]!;
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }}
        class={cx(
          "relative z-10 flex max-h-[min(720px,calc(100dvh-2rem))] w-full flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] shadow-[var(--shadow-2)] outline-none max-sm:max-h-[calc(100dvh-1.5rem)] max-sm:rounded-[var(--radius-lg)]",
          panelSizes[props.size ?? "md"],
        )}
      >
        <span
          class="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
          style={{ background: "linear-gradient(90deg, var(--accent), var(--accent-2))" }}
          aria-hidden="true"
        />
        <div
          class="border-b border-[var(--border-subtle)] px-5 pt-5 pb-4 max-sm:px-4 max-sm:pb-3.5 max-sm:pt-4"
          style={{
            backgroundImage:
              "linear-gradient(140deg, color-mix(in oklab, var(--accent-soft) 68%, var(--surface-1)) 0%, var(--surface-1) 78%)",
          }}
        >
          <h2
            id={titleId}
            class="pr-9 font-display text-[23px] leading-tight font-bold tracking-[-0.035em] text-[var(--text-primary)] max-sm:pr-11 max-sm:text-[20px]"
          >
            {props.title}
          </h2>
          {props.description ? (
            <p id={descId} class="mt-1.5 pr-9 text-[13px] leading-relaxed text-[var(--text-secondary)] max-sm:mt-1 max-sm:pr-11 max-sm:text-[12.5px]">
              {props.description}
            </p>
          ) : null}
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[13px] leading-relaxed text-[var(--text-secondary)] [scrollbar-width:thin] max-sm:px-4 max-sm:py-3.5">
          <Slot />
        </div>
        {props.footer ? (
          <div class="flex items-center justify-end gap-2 border-t border-[var(--border-subtle)] bg-[var(--surface-0)] px-5 py-3.5 max-sm:flex-wrap max-sm:gap-2 max-sm:px-4 max-sm:pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {props.footer}
          </div>
        ) : null}
        {/* Kept last in DOM order so initial focus lands on the first field, not the close button. */}
        <IconButton
          label="Close dialog"
          size="sm"
          onClick$={() => dismiss()}
          class="absolute top-3.5 right-3.5 max-sm:top-3 max-sm:right-3 max-sm:size-10"
        >
          <Icon name="x" size={16} />
        </IconButton>
      </div>
    </div>
  );
});
