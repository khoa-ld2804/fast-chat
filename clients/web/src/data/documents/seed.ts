/* Deterministic document-room seed: one rich Markdown page for any doc room. */

import type { DocumentInitOptions, DocumentRecord } from "~/core/documents";

export interface DocumentRoomOptions extends DocumentInitOptions {
  /** Seed a brand-new empty document instead of the sample brief. */
  empty?: boolean;
  /** Name attributed to saves made in this mock session. */
  viewerName?: string;
}

const SAMPLE_BODY = `# Q4 launch brief

A single shared page for the **desktop launch**: what we ship, how we tell the story, and what stays out of scope. Edit freely — *Save* is explicit so nothing lands until you mean it.

## What ships

- Forum channels with **nested replies**, votes and reactions
- Document pages backed by one editable *Markdown source*
- Shared safe Markdown rendering across messages, forum and docs

1. Polish the narrow layout at \`390px\`
2. Verify optimistic save and **revision conflicts**
3. Update the #design-review checklist with @maya

> Keep the reading column full-width and the chrome compact. No centered tuck, no editor chrome that outweighs the page.

## Preview checklist

- Raw HTML renders as plain text — never as elements or links
- Tables are deferred in this Markdown subset
- Unsupported link schemes stay inert literal text

\`\`\`ts
const revision = baseRevision === current ? current + 1 : "conflict";
\`\`\`

Links follow the shared policy: [Design files](https://example.com/design) open normally, [Legacy dashboard](http://example.com/legacy) is marked unsafe, and [blocked links](javascript:alert(1)) stay inert text.

Raw HTML renders as text: <script>alert("not executed")</script> and <iframe src="https://example.com"></iframe>.

---

Questions? Drop a comment in #design-review or ping @alex.`;
const SAMPLE_TITLE = "Q4 launch brief";

export function buildDocumentSeed(
  roomId: string,
  options: DocumentRoomOptions = {},
): DocumentRecord {
  if (options.empty) {
    return {
      roomId,
      title: "",
      bodyMarkdown: "",
      revision: 1,
      updatedBy: options.updatedBy ?? "Alex Kim",
      updatedAt: options.updatedAt ?? "2026-12-18T09:30:00.000Z",
      updatedAtLabel: options.updatedAtLabel ?? "just now",
    };
  }
  return {
    roomId,
    title: options.title ?? SAMPLE_TITLE,
    bodyMarkdown: options.bodyMarkdown ?? SAMPLE_BODY,
    revision: options.revision ?? 3,
    updatedBy: options.updatedBy ?? "Maya Chen",
    updatedAt: options.updatedAt ?? "2026-12-18T09:18:00.000Z",
    updatedAtLabel: options.updatedAtLabel ?? "12m ago",
  };
}
