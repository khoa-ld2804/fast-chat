/** Link and text-button class helpers shared by auth surfaces. */
import { cx, focusRing } from "~/components/ui/cx";

/** Inline text-link classes matching auth surface focus treatment. */
export const authLinkClass = cx(
  "rounded-[var(--radius-sm)] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 transition-colors duration-150 hover:decoration-[var(--accent)]",
  focusRing,
);

/** Keyboard-friendly legal/explanatory footnote link inside auth forms. */
export function authTextButtonClass(): string {
  return cx(
    "rounded-[2px] font-medium text-[var(--accent-text)] underline decoration-[var(--accent-border)] underline-offset-2 hover:decoration-[var(--accent)] disabled:cursor-not-allowed disabled:text-[var(--text-tertiary)] disabled:no-underline",
    focusRing,
  );
}
