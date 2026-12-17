import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { DocsShell } from "~/components/docs/DocsShell";

export default component$(() => {
  return <DocsShell />;
});

export const head: DocumentHead = {
  title: "Overview · Chat docs",
  meta: [
    {
      name: "description",
      content:
        "Browsable technical documentation for Chat: architecture, API, data durability, design system, planning, protocol and skills.",
    },
  ],
};
