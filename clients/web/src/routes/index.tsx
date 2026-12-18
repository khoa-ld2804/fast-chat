import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { Workspace } from "~/components/chat/Workspace";

export default component$(() => {
  return (
    <div class="h-dvh w-full overflow-hidden">
      <Workspace />
    </div>
  );
});

export const head: DocumentHead = {
  title: "Fast Chat — Workspace",
  meta: [
    {
      name: "description",
      content:
        "Fast Chat workspace preview — chat, but fast: channels, threads, search, voice rooms and settings on local mock data.",
    },
  ],
};
