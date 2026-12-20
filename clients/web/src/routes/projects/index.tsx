import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { ProjectAuthGate } from "~/components/projects/ProjectAuthGate";
import { ProjectsHomePage } from "~/components/projects/ProjectsHomePage";

/** Projects home route (thin + auth-guarded). `?view=my` shows My Tasks. */
export default component$(() => {
  return (
    <ProjectAuthGate>
      <ProjectsHomePage />
    </ProjectAuthGate>
  );
});

export const head: DocumentHead = {
  title: "Projects · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Projects — chat-native task tracking: boards, lists, sections, labels, comments, and activity.",
    },
  ],
};
