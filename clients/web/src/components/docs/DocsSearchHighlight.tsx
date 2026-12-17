import { component$, useComputed$ } from "@qwik.dev/core";

export interface DocsSearchHighlightProps {
  text: string;
  query: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildTokens(text: string, query: string): Array<{ text: string; match: boolean }> {
  const terms = Array.from(
    new Set(
      query
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .filter((term) => term.length > 0),
    ),
  )
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);

  if (terms.length === 0) return [{ text, match: false }];

  const regex = new RegExp(`(${terms.join("|")})`, "gi");
  const parts = text.split(regex);
  const tokens: Array<{ text: string; match: boolean }> = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? "";
    if (part.length > 0) tokens.push({ text: part, match: index % 2 === 1 });
  }
  return tokens.length > 0 ? tokens : [{ text, match: false }];
}

/** Wraps matched search terms in <mark>; safe because text comes from doc metadata. */
export const DocsSearchHighlight = component$<DocsSearchHighlightProps>((props) => {
  const tokens = useComputed$(() => buildTokens(props.text, props.query));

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
