import { component$ } from "@qwik.dev/core";
import { highlightParts } from "~/core/search";

export interface HighlightTextProps {
  text: string;
  terms: readonly string[];
  class?: string;
}

/** Renders query matches with `<mark>` pills, preserving original casing. */
export const HighlightText = component$<HighlightTextProps>((props) => {
  const parts = highlightParts(props.text, props.terms);
  if (parts.length === 0) return <>{props.text}</>;
  return (
    <span class={props.class}>
      {parts.map((part, index) =>
        part.match ? (
          <mark
            key={index}
            class="rounded-[var(--radius-sm)] bg-[var(--accent-soft)] px-0.5 text-[var(--text-primary)] underline decoration-[var(--accent-border)] underline-offset-[3px]"
          >
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </span>
  );
});
