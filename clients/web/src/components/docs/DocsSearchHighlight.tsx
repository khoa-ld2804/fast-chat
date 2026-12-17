import { component$, useComputed$ } from "@qwik.dev/core";
import { buildSearchTokens } from "~/lib/docs";

export interface DocsSearchHighlightProps {
  text: string;
  query: string;
}

/** Wraps matched search terms in <mark>; safe because text comes from doc metadata. */
export const DocsSearchHighlight = component$<DocsSearchHighlightProps>((props) => {
  const tokens = useComputed$(() => buildSearchTokens(props.text, props.query));

  return (
    <>
      {tokens.value.map((token, index) =>
        token.match ? (
          <mark key={`${index}:${token.text}`} class="docs-hit-mark">
            {token.text}
          </mark>
        ) : (
          token.text
        ),
      )}
    </>
  );
});
