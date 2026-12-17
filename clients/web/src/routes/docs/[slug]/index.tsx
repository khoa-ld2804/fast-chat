import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { DocsShell } from "~/components/docs/DocsShell";
import { getDocMeta } from "~/lib/docs";

export default component$(() => {
  return <DocsShell />;
});

export const head: DocumentHead = ({ params }) => {
  const rawSlug = params.slug ?? "";
  let slug = rawSlug;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    /* Keep the raw segment when percent-decoding fails. */
  }
  const page = getDocMeta(slug);

  return {
    title: page ? `${page.navTitle} · Chat docs` : "Page not found · Chat docs",
    meta: [
      {
        name: "description",
        content: page
          ? `${page.navTitle} — Chat technical documentation.`
          : "Chat documentation page not found.",
      },
    ],
  };
};
