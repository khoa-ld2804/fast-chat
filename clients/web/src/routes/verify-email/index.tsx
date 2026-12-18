import { component$ } from "@qwik.dev/core";
import type { DocumentHead } from "@qwik.dev/router";
import { VerifyEmailScreen } from "~/components/auth/VerifyEmailScreen";

export default component$(() => <VerifyEmailScreen />);

export const head: DocumentHead = {
  title: "Verify email · Fast Chat",
  meta: [
    {
      name: "description",
      content:
        "Confirm the email address on your Fast Chat account with a single-use verification link.",
    },
    { name: "robots", content: "noindex" },
  ],
};
