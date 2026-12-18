import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { RegisterScreen } from "~/components/auth/RegisterScreen";

export default component$(() => <RegisterScreen />);

export const head: DocumentHead = {
  title: "Create account · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Create a Fast Chat account with your email, handle, and a 12+ character password. Offline preview — everything stays in this browser.",
    },
    { name: "robots", content: "noindex" },
  ],
};
