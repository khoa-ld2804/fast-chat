/* Safe Markdown token renderer (Qwik). No innerHTML/dangerouslySetInnerHTML anywhere. */
import { $, component$, useSignal, type JSXOutput, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { cx, focusRing } from "~/components/ui/cx";
import {
  parseMarkdown,
  type CustomEmojiDef,
  type MarkdownBlock,
  type MarkdownDocument,
  type MarkdownInline,
  type MarkdownListItem,
} from "~/core/markdown";

export interface RichContentProps {
  /** Raw Markdown source (ignored when `doc` is supplied). */
  text?: string;
  /** Pre-parsed token document (reusable by Forum/Docs). */
  doc?: MarkdownDocument;
  options?: { customEmoji?: CustomEmojiDef[] };
  /** Use light-on-accent styles (own bubbles). */
  onAccent?: boolean;
  class?: string;
  /** Inline-only rendering (no paragraphs/blocks) for previews/snippets. */
  inline?: boolean;
  /** Called when a rendered @mention is activated; renders a button when set. */
  onMention$?: QRL<(name: string) => void>;
  /** Called when a rendered #channel is activated; renders a button when set. */
  onChannel$?: QRL<(name: string) => void>;
}

const linkClass = (onAccent?: boolean) =>
  cx(
    "underline underline-offset-2 transition-colors duration-150",
    onAccent
      ? "decoration-current/50 hover:decoration-current"
      : "decoration-[var(--accent-border)] hover:text-[var(--accent-text)] hover:decoration-[var(--accent)]",
  );

const CodeBlock = component$<{ code: string; language?: string }>((props) => {
  const copied = useSignal(false);

  const copy = $(async () => {
    try {
      await navigator.clipboard.writeText(props.code);
      copied.value = true;
      window.setTimeout(() => {
        copied.value = false;
      }, 1600);
    } catch {
      copied.value = false;
    }
  });

  return (
    <div class="my-2 overflow-hidden rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)]">
      <div class="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[color-mix(in_oklab,var(--surface-2)_75%,var(--surface-1))] px-2.5 py-1">
        <span class="font-mono text-[10px] uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
          {props.language ?? "code"}
        </span>
        <button
          type="button"
          aria-label={copied.value ? "Code copied" : "Copy code"}
          title={copied.value ? "Copied" : "Copy code"}
          onClick$={copy}
          class={cx(
            "inline-flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[10.5px] font-medium transition-colors duration-150 hover:bg-[var(--surface-3)] hover:text-[var(--text-primary)]",
            copied.value ? "text-[var(--success)]" : "text-[var(--text-tertiary)]",
            focusRing,
          )}
        >
          <Icon name={copied.value ? "check" : "copy"} size={12} />
          <span>{copied.value ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre class="m-0 overflow-x-auto p-2.5 text-[12px] leading-[1.55]">
        <code class="block whitespace-pre font-mono text-[var(--text-primary)]">{props.code}</code>
      </pre>
    </div>
  );
});

function renderInline(
  nodes: readonly MarkdownInline[],
  props: RichContentProps,
  keyPrefix: string,
): JSXOutput[] {
  return nodes.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case "text":
        return node.value;
      case "break":
        return <br key={key} />;
      case "strong":
        return <strong key={key} class="font-semibold">{renderInline(node.children, props, key)}</strong>;
      case "em":
        return <em key={key}>{renderInline(node.children, props, key)}</em>;
      case "del":
        return <del key={key} class="opacity-75">{renderInline(node.children, props, key)}</del>;
      case "code_inline":
        return (
          <code
            key={key}
            class={cx(
              "rounded-[var(--radius-sm)] border px-1 py-px font-mono text-[0.86em]",
              props.onAccent
                ? "border-current/25 bg-transparent"
                : "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-primary)]",
            )}
          >
            {node.value}
          </code>
        );
      case "link":
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            title={node.title}
            class={linkClass(props.onAccent)}
          >
            {renderInline(node.children, props, key)}
          </a>
        );
      case "mention": {
        const cls = cx(
          "rounded-[4px] px-0.5 font-medium",
          props.onMention$
            ? "cursor-pointer hover:underline hover:decoration-[var(--accent-border)]"
            : "underline decoration-[var(--accent-border)] underline-offset-[3px]",
          props.onAccent ? "text-[var(--text-on-accent)]" : "text-[var(--accent-text)]",
          !props.onAccent && "bg-[var(--accent-soft)]",
        );
        return props.onMention$ ? (
          <button
            key={key}
            type="button"
            data-mention={node.name}
            onClick$={() => props.onMention$?.(node.name)}
            class={cx(cls, focusRing)}
          >
            @{node.name}
          </button>
        ) : (
          <span key={key} data-mention={node.name} class={cls}>@{node.name}</span>
        );
      }
      case "channel": {
        const cls = cx(
          "rounded-[4px] px-0.5 font-medium",
          props.onChannel$
            ? "cursor-pointer hover:underline hover:decoration-[var(--accent-border)]"
            : "underline decoration-[var(--accent-border)] underline-offset-[3px]",
          props.onAccent ? "text-[var(--text-on-accent)]" : "text-[var(--accent-text)]",
          !props.onAccent && "bg-[var(--accent-soft)]",
        );
        return props.onChannel$ ? (
          <button
            key={key}
            type="button"
            data-channel={node.name}
            onClick$={() => props.onChannel$?.(node.name)}
            class={cx(cls, focusRing)}
          >
            #{node.name}
          </button>
        ) : (
          <span key={key} data-channel={node.name} class={cls}>#{node.name}</span>
        );
      }
      case "emoji":
        return (
          <span key={key} class="inline-block align-baseline leading-none" title={`:${node.shortcode}:`} role="img" aria-label={`:${node.shortcode}:`}>
            {node.unicode}
          </span>
        );
      case "custom_emoji": {
        const label = node.name ?? node.shortcode;
        if (node.url) {
          return (
            <img
              key={key}
              src={node.url}
              alt={`:${node.shortcode}:`}
              title={label}
              width={20}
              height={20}
              loading="lazy"
              class="inline-block size-[1.25em] align-[-0.2em] object-contain"
            />
          );
        }
        const toneCls: Record<string, string> = {
          accent: "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]",
          success: "border-[var(--success-border,var(--border-strong))] bg-[var(--success-soft,var(--surface-2))] text-[var(--success)]",
          warning: "border-[var(--warning-border,var(--border-strong))] bg-[var(--warning-soft,var(--surface-2))] text-[var(--warning)]",
          danger: "border-[var(--danger-border,var(--border-strong))] bg-[var(--danger-soft,var(--surface-2))] text-[var(--danger)]",
          neutral: "border-[var(--border-subtle)] bg-[var(--surface-2)] text-[var(--text-secondary)]",
        };
        return (
          <span
            key={key}
            data-custom-emoji={node.shortcode}
            title={`:${node.shortcode}:`}
            class={cx(
              "mx-0.5 inline-flex items-center gap-0.5 rounded-full border px-1.5 py-px align-baseline text-[0.86em] font-semibold leading-[1.4]",
              toneCls[node.tone ?? "neutral"] ?? toneCls.neutral,
            )}
          >
            <span aria-hidden="true">{node.glyph ?? "◆"}</span>
            <span>{label}</span>
          </span>
        );
      }
    }
  });
}

function renderListItems(
  items: readonly MarkdownListItem[],
  props: RichContentProps,
  keyPrefix: string,
  depth: number,
): JSXOutput[] {
  return items.map((item, index) => {
    const key = `${keyPrefix}-${index}`;
    return (
      <li key={key} class={depth > 0 ? "mt-0.5" : undefined}>
        {renderInline(item.children, props, key)}
        {item.sublist && (
          item.sublist.ordered ? (
            <ol
              key={`${key}-sub`}
              class="my-1 list-decimal pl-4"
              start={item.sublist.start}
            >
              {renderListItems(item.sublist.items, props, `${key}-sub`, depth + 1)}
            </ol>
          ) : (
            <ul key={`${key}-sub`} class="my-1 list-[circle] pl-4">
              {renderListItems(item.sublist.items, props, `${key}-sub`, depth + 1)}
            </ul>
          )
        )}
      </li>
    );
  });
}

function renderBlocks(
  blocks: readonly MarkdownBlock[],
  props: RichContentProps,
  keyPrefix: string,
): JSXOutput[] {
  return blocks.map((block, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (block.type) {
      case "paragraph":
        return (
          <p key={key} class="my-1 first:mt-0 last:mb-0">
            {renderInline(block.children, props, key)}
          </p>
        );
      case "heading": {
        const size =
          block.level === 1
            ? "text-[1.3em]"
            : block.level === 2
              ? "text-[1.18em]"
              : block.level === 3
                ? "text-[1.08em]"
                : "text-[1em]";
        const cls = cx("mb-1 mt-2.5 font-display font-semibold leading-snug text-[var(--text-primary)] first:mt-0", size);
        const children = renderInline(block.children, props, key);
        if (block.level === 1) return <h1 key={key} class={cls}>{children}</h1>;
        if (block.level === 2) return <h2 key={key} class={cls}>{children}</h2>;
        if (block.level === 3) return <h3 key={key} class={cls}>{children}</h3>;
        if (block.level === 4) return <h4 key={key} class={cls}>{children}</h4>;
        if (block.level === 5) return <h5 key={key} class={cls}>{children}</h5>;
        return <h6 key={key} class={cls}>{children}</h6>;
      }
      case "code_block":
        return <CodeBlock key={key} code={block.code} language={block.language} />;
      case "blockquote":
        return (
          <blockquote
            key={key}
            class="my-2 border-l-2 border-[var(--accent-border)] pl-3 text-[var(--text-secondary)]"
          >
            {renderBlocks(block.children, props, key)}
          </blockquote>
        );
      case "list": {
        const cls = cx("my-1.5 pl-5", block.ordered ? "list-decimal" : "list-disc");
        const items = renderListItems(block.items, props, key, 0);
        return block.ordered ? (
          <ol key={key} class={cls} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={key} class={cls}>{items}</ul>
        );
      }
      case "thematic_break":
        return <hr key={key} class="my-3 border-0 border-t border-[var(--border-subtle)]" />;
    }
  });
}

/** Token-AST renderer shared by chat messages, threads, forum posts and docs. */
export const RichContent = component$<RichContentProps>((props) => {
  const doc =
    props.doc ??
    parseMarkdown(props.text ?? "", {
      customEmoji: props.options?.customEmoji,
    });

  if (props.inline) {
    const inlines: MarkdownInline[] = [];
    for (const block of doc.children) {
      if (block.type === "paragraph" || block.type === "heading") {
        if (inlines.length > 0) inlines.push({ type: "text", value: " " });
        inlines.push(...block.children);
      }
    }
    return (
      <span class={cx("rich-content-inline", props.class)}>
        {renderInline(inlines, props, "i")}
      </span>
    );
  }

  return (
    <div
      data-rich-content="true"
      class={cx(
        "rich-content min-w-0 max-w-full break-words [overflow-wrap:anywhere]",
        props.class,
      )}
    >
      {renderBlocks(doc.children, props, "b")}
    </div>
  );
});
