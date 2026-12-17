import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Workspace } from "~/components/chat/Workspace";

export default component$(() => {
  return (
    <div class="page-enter h-dvh w-full overflow-hidden">
      <Workspace />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Chat — Workspace",
  meta: [
    {
      name: "description",
      content:
        "PC chat workspace preview: channels, threads, search, voice rooms and settings rendered on local mock data.",
    },
  ],
};
