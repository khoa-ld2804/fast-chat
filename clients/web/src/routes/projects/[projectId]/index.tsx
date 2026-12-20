import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { ProjectAuthGate } from "~/components/projects/ProjectAuthGate";
import { ProjectWorkspacePage } from "~/components/projects/ProjectWorkspacePage";

/** Project workspace route (thin + auth-guarded); task/view/filter live in query. */
export default component$(() => {
  return (
    <ProjectAuthGate>
      <ProjectWorkspacePage />
    </ProjectAuthGate>
  );
});

export const head: DocumentHead = ({ params }) => {
  const id = params.projectId ?? "";
  return {
    title: id ? `Project ${id} · Fast Chat` : "Project · Fast Chat",
    meta: [
      {
        name: "description",
        content: "Project workspace — board, list, tasks, and activity in Fast Chat.",
      },
    ],
  };
};
