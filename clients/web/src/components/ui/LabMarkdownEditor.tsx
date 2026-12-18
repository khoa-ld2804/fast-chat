import { $, component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { RichContent } from "~/components/chat/RichContent";
import { MarkdownEditor } from "~/components/chat/workspace/composer/MarkdownEditor";
import { Button } from "./Button";
import { cx, focusRing } from "./cx";
import { LabSection, Specimen } from "./LabShell";
import { useT } from "~/data/i18n/qwik";
import type { FormatAction } from "~/core/markdown";
import type { TranslationKey } from "~/core/i18n";
import "~/styles/docs.css";

const SAMPLE_DRAFT =
  "**Design review** starts at 14:00 — bring one *sharp* question. Links, code and lists stay readable in the preview. :sparkles:";

const BLOCK_SOURCE = `## Release notes

**Bold**, *italic*, ~~strikethrough~~ and \`inline code\` sit beside [docs](https://chat.example.com/docs) and <https://chat.example.com/changelog>.

Ping @Mina Park in #design-review when a block needs a second pair of eyes.

> Keep the signal high: say what changed, who it affects and where to ask.
> Quotes can hold a second line without shouting.

- Write the short version first
- Link the deep detail
  1. One nesting level stays readable
  2. Deeper lists fold into plain text

\`\`\`ts
const markdown = parseMarkdown(source); // safe token AST, never HTML
\`\`\`

---

Raw HTML stays literal: <b>not bold</b> · <script>alert(1)</script>`;

const TOOLBAR: readonly {
  action: FormatAction;
  glyph: string;
  labelKey: TranslationKey;
  shortcut?: string;
  mono?: boolean;
  italic?: boolean;
  strike?: boolean;
  strong?: boolean;
}[] = [
  {
    action: "bold",
    glyph: "B",
    labelKey: "markdown.bold",
    shortcut: "Ctrl/⌘ B",
    strong: true,
  },
  {
    action: "italic",
    glyph: "I",
    labelKey: "markdown.italic",
    shortcut: "Ctrl/⌘ I",
    italic: true,
  },
  { action: "strike", glyph: "S", labelKey: "markdown.strike", strike: true },
  {
    action: "code",
    glyph: "`",
    labelKey: "markdown.code",
    shortcut: "Ctrl/⌘ E",
    mono: true,
  },
  {
    action: "code_block",
    glyph: "{ }",
    labelKey: "markdown.codeBlock",
    mono: true,
  },
  {
    action: "link",
    glyph: "Link",
    labelKey: "markdown.link",
    shortcut: "Ctrl/⌘ K",
  },
  { action: "quote", glyph: "Quote", labelKey: "markdown.quote" },
  { action: "bullet", glyph: "• List", labelKey: "markdown.bulletList" },
  {
    action: "ordered",
    glyph: "1.",
    labelKey: "markdown.orderedList",
    mono: true,
  },
];

export const LabMarkdownEditor = component$(() => {
  const t = useT();
  const draft = useSignal(SAMPLE_DRAFT);
  const pressed = useSignal<FormatAction | null>("bold");

  const onInput$ = $((next: string) => {
    draft.value = next;
  });

  const words = draft.value.trim() ? draft.value.trim().split(/\s+/).length : 0;

  return (
    <LabSection
      id="markdown-editor"
      index="11"
      title={t("markdown.title")}
      intro="One shared Markdown editor for messages, forum posts and documents: plain textarea source, a compact toolbar with shortcuts, and a live preview rendered from safe tokens. Raw HTML and MDX never execute."
    >
      <Specimen
        label="editor.composer"
        caption="Shared composer editor. The textarea owns the draft; the toolbar wraps selections and Preview swaps in the token-rendered view without a second source of truth."
      >
        <div class="rounded-[var(--radius-2xl)] border border-[var(--border-strong)] bg-[var(--surface-1)] p-1.5 shadow-[var(--shadow-2)]">
          <MarkdownEditor
            value={draft.value}
            onInput$={onInput$}
            placeholder={t("chat.messagePlaceholder", {
              room: "#design-review",
            })}
            ariaLabel={t("chat.newMessage")}
            maxLength={20000}
            sendMode="enter"
            class="rounded-[var(--radius-xl)] bg-[var(--surface-0)]"
          />
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2 px-2.5 pt-1.5 pb-1.5 sm:px-3">
            <span class="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-tertiary)]">
              <Icon name="sparkles" size={13} />
              {t("chat.markdownSupported")}
            </span>
            <span class="ml-auto font-mono text-[10.5px] text-[var(--text-tertiary)] tabular-nums">
              {t("documents.words", { count: words })} ·{" "}
              {t("documents.characters", { count: draft.value.length })}
            </span>
            <Button size="sm" class="max-sm:ml-auto">
              <Icon name="send" size={14} />
              {t("common.send")}
            </Button>
          </div>
        </div>
        <p class="mt-2 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          {t("chat.sendHintEnter")}
        </p>
      </Specimen>

      <Specimen
        label="editor.toolbar"
        caption="Toolbar controls keep aria-labels, pressed state and shortcut titles. On narrow screens the row scrolls inside its track instead of wrapping the layout."
      >
        <div class="overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)]">
          <div
            role="toolbar"
            aria-label={t("markdown.title")}
            class="flex items-center gap-1 overflow-x-auto p-2 [-webkit-overflow-scrolling:touch] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {TOOLBAR.map((item) => {
              const active = pressed.value === item.action;
              const label = t(item.labelKey);
              return (
                <button
                  key={item.action}
                  type="button"
                  aria-label={label}
                  aria-pressed={active}
                  title={item.shortcut ? `${label} (${item.shortcut})` : label}
                  onClick$={() => {
                    pressed.value = item.action;
                  }}
                  class={cx(
                    "inline-flex h-8 min-w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] px-2 text-[11.5px] font-medium whitespace-nowrap transition-colors duration-150 max-md:h-9 max-md:min-w-9",
                    focusRing,
                    item.mono && "font-mono text-[11px]",
                    item.strong && "font-bold",
                    item.italic && "italic",
                    item.strike && "line-through",
                    active
                      ? "bg-[var(--accent-soft)] text-[var(--accent-text)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text-primary)]",
                  )}
                >
                  {item.glyph}
                </button>
              );
            })}
          </div>
          <div class="flex flex-wrap gap-x-4 gap-y-1 border-t border-[var(--border-subtle)] px-3 py-2 text-[10.5px] text-[var(--text-tertiary)]">
            {TOOLBAR.filter((item) => item.shortcut).map((item) => (
              <span key={item.action}>
                <span class="font-medium text-[var(--text-secondary)]">
                  {t(item.labelKey)}
                </span>{" "}
                <span class="font-mono">{item.shortcut}</span>
              </span>
            ))}
          </div>
        </div>
      </Specimen>

      <Specimen
        label="editor.blocks"
        caption="Supported Markdown subset: headings, emphasis, strikethrough, inline code, links, mentions, channels, quotes, lists, fenced code and rules. Raw HTML stays literal text."
      >
        <div class="grid gap-3 lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]">
          <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-0)]">
            <div class="border-b border-[var(--border-subtle)] px-3 py-2 font-mono text-[10px] font-medium text-[var(--text-tertiary)]">
              {t("documents.source")}
            </div>
            <pre class="m-0 max-h-[360px] overflow-auto p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-[var(--text-secondary)] [overflow-wrap:anywhere]">
              <code>{BLOCK_SOURCE}</code>
            </pre>
          </div>
          <div class="min-w-0 rounded-[var(--radius-xl)] border border-[var(--border-subtle)] bg-[var(--surface-1)] p-3 sm:p-4">
            <div class="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-medium text-[var(--text-tertiary)]">
              <Icon name="file-text" size={12} />
              {t("markdown.preview")}
            </div>
            <div class="docs-prose max-w-none">
              <RichContent text={BLOCK_SOURCE} />
            </div>
          </div>
        </div>
        <p class="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          <span aria-hidden="true" class="mt-0.5 shrink-0">
            <Icon name="lock" size={12} />
          </span>
          {t("markdown.safeNote")}
        </p>
      </Specimen>
    </LabSection>
  );
});
