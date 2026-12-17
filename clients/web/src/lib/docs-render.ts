import { Marked, type Tokens } from "marked";

export interface DocHeading {
  depth: number;
  id: string;
  text: string;
}

export interface RenderedDoc {
  html: string;
  headings: DocHeading[];
  title: string | null;
}

export interface RenderMarkdownOptions {
  /** Repo-relative path of the markdown file, used to resolve relative links. */
  sourcePath: string;
  /** Returns the docs route for a repo-relative source path, or null if unknown. */
  resolveDocSource: (source: string) => string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Strips YAML front matter and leading blank lines (skill files carry front matter). */
function stripFrontmatter(source: string): string {
  const match = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  const body = match ? source.slice(match[0].length) : source;
  return body.replace(/^(?:[ \t]*\r?\n)+/, "");
}

/** Best-effort plain text for raw inline markdown (headings, search titles, alt text). */
function plainInline(source: string): string {
  return source
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/(\*|_)(.*?)\1/g, "$2")
    .replace(/\\([\\`*_{}[\]()#+.!~-])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function slugifyHeading(text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[`*_~]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
}

function resolveRelativePath(sourcePath: string, hrefPath: string): string {
  const isRootRelative = hrefPath.startsWith("/");
  const stack = isRootRelative ? [] : sourcePath.split("/").slice(0, -1);
  const input = isRootRelative ? hrefPath.slice(1) : hrefPath;

  for (const part of input.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") stack.pop();
    else stack.push(part);
  }
  return stack.join("/");
}

function createHrefResolver(options: RenderMarkdownOptions) {
  return (href: string): string => {
    if (href.startsWith("#")) return href;
    const hashIndex = href.indexOf("#");
    const rawPath = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
    const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
    if (!rawPath) return href;

    let hrefPath = rawPath;
    try {
      hrefPath = decodeURIComponent(rawPath);
    } catch {
      /* Keep the raw path if it is not valid percent-encoding. */
    }

    const resolved = resolveRelativePath(options.sourcePath, hrefPath);
    const candidates = [resolved];
    if (!hrefPath.endsWith(".md")) candidates.push(`${resolved}.md`);

    for (const candidate of candidates) {
      const route = options.resolveDocSource(candidate);
      if (route) return `${route}${hash}`;
    }
    return href;
  };
}

function renderCodeBlock(rawText: string, rawLang: string | undefined, codeId: string): string {
  const langToken = (rawLang ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  const safeLang = langToken.replace(/[^a-z0-9_+#.-]/g, "") || "text";
  const isMermaid = safeLang === "mermaid";
  const note = isMermaid
    ? `<p class="docs-code-note">Mermaid diagram source. Rendering is off in this network-free preview.</p>`
    : "";
  const code = escapeHtml(rawText.replace(/\n$/, ""));

  return [
    `<figure class="docs-code" data-lang="${escapeHtml(safeLang)}">`,
    `<div class="docs-code-bar">`,
    `<span class="docs-code-lang">${escapeHtml(safeLang)}</span>`,
    `<button class="docs-copy" type="button" data-copy-target="${escapeHtml(codeId)}" aria-label="Copy ${escapeHtml(safeLang)} code">Copy</button>`,
    `</div>`,
    note,
    `<pre tabindex="0"><code id="${escapeHtml(codeId)}" class="language-${escapeHtml(safeLang)}">${code}</code></pre>`,
    `</figure>`,
  ].join("");
}

export function renderMarkdown(raw: string, options: RenderMarkdownOptions): RenderedDoc {
  const headings: DocHeading[] = [];
  const slugCounts = new Map<string, number>();
  const resolveHref = createHrefResolver(options);
  let title: string | null = null;
  let codeIndex = 0;

  const marked = new Marked({ gfm: true, breaks: false });
  marked.use({
    renderer: {
      heading(token: Tokens.Heading) {
        const text = plainInline(token.text);
        const base = slugifyHeading(text);
        const seen = slugCounts.get(base) ?? 0;
        slugCounts.set(base, seen + 1);
        const id = seen === 0 ? base : `${base}-${seen}`;
        headings.push({ depth: token.depth, id, text });
        if (token.depth === 1 && title === null) title = text;
        const inner = this.parser.parseInline(token.tokens);
        return `<h${token.depth} id="${escapeHtml(id)}">${inner}</h${token.depth}>\n`;
      },

      code(token: Tokens.Code) {
        return `${renderCodeBlock(token.text, token.lang, `code-${++codeIndex}`)}\n`;
      },

      table(token: Tokens.Table) {
        const alignClass = (align: Tokens.TableCell["align"]) =>
          align ? ` class="docs-align-${align}"` : "";
        const head = token.header
          .map(
            (cell) =>
              `<th${alignClass(cell.align)}>${this.parser.parseInline(cell.tokens)}</th>`,
          )
          .join("");
        const body = token.rows
          .map(
            (row) =>
              `<tr>${row
                .map(
                  (cell) =>
                    `<td${alignClass(cell.align)}>${this.parser.parseInline(cell.tokens)}</td>`,
                )
                .join("")}</tr>`,
          )
          .join("\n");

        return `<div class="docs-table-wrap" role="region" aria-label="Table" tabindex="0"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>\n`;
      },

      checkbox(token: Tokens.Checkbox) {
        return `<input class="docs-task-box" type="checkbox" disabled${token.checked ? " checked" : ""} /> `;
      },

      link(token: Tokens.Link) {
        const rawHref = token.href.trim();
        const inner =
          token.tokens.length > 0
            ? this.parser.parseInline(token.tokens)
            : escapeHtml(token.text);
        const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : "";
        const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(rawHref)?.[1]?.toLowerCase();

        if (scheme) {
          if (scheme === "http" || scheme === "https" || scheme === "mailto") {
            return `<a href="${escapeHtml(rawHref)}"${titleAttr} target="_blank" rel="noopener noreferrer">${inner}</a>`;
          }
          return `<span>${inner}</span>`;
        }
        if (rawHref.startsWith("//")) {
          return `<a href="${escapeHtml(rawHref)}"${titleAttr} target="_blank" rel="noopener noreferrer">${inner}</a>`;
        }

        const href = resolveHref(rawHref);
        return `<a href="${escapeHtml(href)}"${titleAttr}>${inner}</a>`;
      },

      image(token: Tokens.Image) {
        const alt = plainInline(token.text) || "Image";
        const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : "";
        const href = token.href.trim();
        if (/^(?:https?:)?\/\//i.test(href) || /^data:/i.test(href)) {
          // The preview is network-free: external images become readable text chips.
          return `<span class="docs-ext-image"${titleAttr}>${escapeHtml(alt)}</span>`;
        }
        return `<img src="${escapeHtml(href)}" alt="${escapeHtml(alt)}"${titleAttr} loading="lazy" />`;
      },
    },
  });

  const html = marked.parse(stripFrontmatter(raw), { async: false });
  return { html, headings, title };
}

/** Renders a whole source file (for .proto pages) with a readable filename heading. */
export function renderCodePage(
  raw: string,
  language: string,
  title: string,
  codeId = "source-code",
): RenderedDoc {
  const headingId = "source";
  const html = [
    `<h1 id="${headingId}">${escapeHtml(title)}</h1>`,
    renderCodeBlock(raw, language, codeId),
  ].join("\n");

  return {
    html,
    headings: [{ depth: 1, id: headingId, text: title }],
    title,
  };
}
