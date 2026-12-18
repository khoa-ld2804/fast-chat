/* Safe Markdown token renderer: parser tokens → Qwik VNodes only.
 * Never uses innerHTML/dangerouslySetInnerHTML; raw HTML/MDX text stays text. */

import { $, component$, useSignal, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { parseMarkdown, type MarkdownBlock, type MarkdownInline, type MarkdownLinkToken } from "~/core/documents/markdown";
import { cx } from "~/components/ui/cx";

const HEADING_CLASS: Record<number, string> = {
  1: "font-display text-[24px] leading-[1.12] font-extrabold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[28px]",
  2: "font-display text-[19px] leading-[1.18] font-extrabold tracking-[-0.02em] text-[var(--text-primary)] sm:text-[21px]",
  3: "font-display text-[16px] leading-[1.25] font-bold tracking-[-0.01em] text-[var(--text-primary)] sm:text-[17px]",
  4: "text-[14px] leading-snug font-semibold text-[var(--text-primary)]",
  5: "text-[13px] leading-snug font-semibold text-[var(--text-secondary)]",
  6: "text-[12px] leading-snug font-semibold tracking-wide text-[var(--text-tertiary)] uppercase",
};

const CODE_TOKEN_RE =
  /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b(?:const|let|var|return|if|else|for|while|await|async|function|import|export|from|new|type|interface|true|false|null|undefined|class|extends|throw|try|catch)\b)/g;

const CodeBlock = component$<{
  code: string;
  lang: string;
  onCopy$?: QRL<(code: string) => void>;
}>((props) => {
  const copied = useSignal(false);
  const copy = $(async () => {
    let ok = false;
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(props.code);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) return;
    copied.value = true;
    if (typeof window !== "undefined") {
      window.setTimeout(() => {
        copied.value = false;
      }, 1400);
    }
    props.onCopy$?.(props.code);
  });

  const parts: { text: string; kind: "plain" | "token" }[] = [];
  if (props.lang) {
    let last = 0;
    for (const match of props.code.matchAll(CODE_TOKEN_RE)) {
      const index = match.index ?? 0;
      if (index > last) parts.push({ text: props.code.slice(last, index), kind: "plain" });
      parts.push({ text: match[0], kind: "token" });
      last = index + match[0].length;
    }
    if (last < props.code.length) {
      parts.push({ text: props.code.slice(last), kind: "plain" });
    }
  } else {
    parts.push({ text: props.code, kind: "plain" });
  }

  return (
    <div class="my-3 min-w-0 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--surface-0)]">
      <div class="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-2)] px-3 py-1.5">
        <span class="font-mono text-[10.5px] font-medium tracking-wide text-[var(--text-tertiary)]">
          {props.lang || "code"}
        </span>
        <button
          type="button"
          aria-label={copied.value ? "Code copied" : "Copy code"}
          title={copied.value ? "Copied" : "Copy code"}
          onClick$={copy}
          class="inline-flex h-7 items-center gap-1.5 rounded-[var(--radius-sm)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors duration-150 hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          <Icon name={copied.value ? "check" : "copy"} size={12} />
          {copied.value ? "Copied" : "Copy"}
        </button>
      </div>
      <pre class="max-w-full overflow-x-auto p-3.5 text-[12px] leading-[1.65] text-[var(--text-primary)]">
        <code class="font-mono whitespace-pre">
          {parts.map((part, index) =>
            part.kind === "token" ? (
              <span key={index} class="text-[var(--accent-text)]">
                {part.text}
              </span>
            ) : (
              <span key={index}>{part.text}</span>
            ),
          )}
        </code>
      </pre>
    </div>
  );
});

const SafeMarkdown = component$<{
  source: string;
  class?: string;
  /** Documents use roomier blocks; messages/forum comments stay compact. */
  density?: "compact" | "page";
  onCopyCode$?: QRL<(code: string) => void>;
}>((props) => {
  const blocks = parseMarkdown(props.source);
  return (
    <div
      class={cx(
        "min-w-0 max-w-full break-words text-[var(--text-primary)]",
        props.density === "page" ? "markdown-page" : "markdown-compact",
        props.class,
      )}
    >
      {blocks.map((block, index) => (
        <Block
          key={`${index}-${block.type}`}
          block={block}
          density={props.density}
          onCopyCode$={props.onCopyCode$}
        />
      ))}
    </div>
  );
});

const Block = component$<{
  block: MarkdownBlock;
  density?: "compact" | "page";
  onCopyCode$?: QRL<(code: string) => void>;
}>((props) => {
  const { block, density } = props;
  switch (block.type) {
    case "paragraph":
      return (
        <p
          class={cx(
            "break-words text-[var(--text-primary)]",
            density === "page"
              ? "my-2.5 text-[14px] leading-[1.7] sm:text-[14.5px]"
              : "my-1.5 text-[12.5px] leading-relaxed",
          )}
        >
          <Inlines tokens={block.inlines} />
        </p>
      );
    case "heading": {
      const Tag = `h${block.level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      return (
        <Tag
          class={cx(
            HEADING_CLASS[block.level] ?? HEADING_CLASS[4],
            block.level <= 2
              ? density === "page"
                ? "mt-6 mb-2.5 first:mt-0"
                : "mt-4 mb-1.5 first:mt-0"
              : "mt-4 mb-1.5 first:mt-0",
            "break-words",
          )}
        >
          <Inlines tokens={block.inlines} />
        </Tag>
      );
    }
    case "code":
      return <CodeBlock code={block.code} lang={block.lang} onCopy$={props.onCopyCode$} />;
    case "blockquote":
      return (
        <blockquote class="my-3 border-l-2 border-[var(--accent-border)] pl-3.5 text-[var(--text-secondary)] [&>p]:my-1 [&>p]:text-[var(--text-secondary)]">
          {block.blocks.map((child, index) => (
            <Block
              key={`${index}-${child.type}`}
              block={child}
              density={density}
              onCopyCode$={props.onCopyCode$}
            />
          ))}
        </blockquote>
      );
    case "list": {
      const ListTag = block.ordered ? "ol" : "ul";
      return (
        <ListTag
          start={block.ordered && block.start !== 1 ? block.start : undefined}
          class={cx(
            "my-3 flex flex-col gap-2 pl-5 marker:text-[var(--text-tertiary)] [&_p]:my-0",
            block.ordered ? "list-decimal" : "list-disc",
            density === "compact" && "my-2 gap-1 text-[12.5px]",
          )}
        >
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex} class="min-w-0 pl-0.5 break-words">
              {item.map((child, childIndex) => (
                <Block
                  key={`${childIndex}-${child.type}`}
                  block={child}
                  density={density}
                  onCopyCode$={props.onCopyCode$}
                />
              ))}
            </li>
          ))}
        </ListTag>
      );
    }
    case "thematic-break":
      return <hr class="my-5 border-0 border-t border-[var(--border-subtle)]" />;
  }
});

const Inlines = component$<{ tokens: MarkdownInline[] }>((props) => {
  return (
    <>
      {props.tokens.map((token, index) => (
        <Inline key={`${token.type}-${index}`} token={token} />
      ))}
    </>
  );
});

const Inline = component$<{ token: MarkdownInline }>((props) => {
  const token = props.token;
  switch (token.type) {
    case "text":
      return <>{token.text}</>;
    case "break":
      return <br />;
    case "strong":
      return (
        <strong class="font-semibold text-[var(--text-primary)]">
          <Inlines tokens={token.children} />
        </strong>
      );
    case "em":
      return (
        <em class="italic">
          <Inlines tokens={token.children} />
        </em>
      );
    case "del":
      return (
        <del class="text-[var(--text-tertiary)] line-through">
          <Inlines tokens={token.children} />
        </del>
      );
    case "code":
      return (
        <code class="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--surface-2)] px-1 py-0.5 font-mono text-[0.9em] break-words text-[var(--text-primary)]">
          {token.text}
        </code>
      );
    case "link":
      return <SafeLink token={token} />;
    case "mention":
      return (
        <span class="font-medium text-[var(--accent-text)]">{token.text}</span>
      );
    case "channel":
      return (
        <span class="font-medium text-[var(--accent-text)]">{token.text}</span>
      );
    case "emoji":
      return (
        <span role="img" aria-label={`:${token.shortcode}:`} title={`:${token.shortcode}:`}>
          {token.text}
        </span>
      );
  }
});

const SafeLink = component$<{ token: MarkdownLinkToken }>((props) => {
  const insecure = props.token.safety === "insecure";
  const href = props.token.href;
  const onClick$ = $((event: MouseEvent) => {
    if (!insecure || typeof window === "undefined") return;
    const proceed = window.confirm(
      `Not secure: this link uses http:// and is not encrypted.\n\n${href}\n\nOpen anyway?`,
    );
    // eslint-disable-next-line qwik/no-async-prevent-default
    if (!proceed) event.preventDefault();
  });
  return (
    <a
      href={href}
      target="_blank"
      rel={insecure ? "noopener noreferrer nofollow" : "noopener noreferrer"}
      title={insecure ? `Not secure — opens ${href}` : href}
      aria-label={
        insecure
          ? `${props.token.label} (not secure link, opens in a new tab)`
          : `${props.token.label} (opens in a new tab)`
      }
      onClick$={onClick$}
      class={cx(
        "inline break-words font-medium underline underline-offset-2 [overflow-wrap:anywhere]",
        insecure
          ? "text-[var(--warning)] decoration-[var(--warning)] hover:text-[var(--danger)]"
          : "text-[var(--accent-text)] decoration-[var(--accent-border)] hover:text-[var(--accent)]",
      )}
    >
      <span class="inline-flex flex-wrap items-center gap-1">
        <Inlines tokens={props.token.children} />
        {insecure ? (
          <span class="inline-flex items-center gap-0.5 rounded-[4px] border border-[var(--warning)] px-1 text-[9.5px] leading-[1.35] font-semibold tracking-normal no-underline">
            <Icon name="alert-circle" size={10} />
            Not secure
          </span>
        ) : null}
      </span>
    </a>
  );
});

export { SafeMarkdown };
