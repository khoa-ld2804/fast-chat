import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { TemplateGallery } from "~/components/chat/TemplateGallery";

export default component$(() => {
  return <TemplateGallery />;
});

export const head: DocumentHead = {
  title: "Templates — Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Live previews of the Fast Chat workspace templates: three-pane chat, threads, command search, voice room, empty state and settings.",
    },
  ],
};
