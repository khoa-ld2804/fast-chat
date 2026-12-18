/**
 * WHAT IS THIS FILE?
 *
 * SSR renderer function, used by Qwik Router.
 *
 * Note that this is the only place the Qwik renderer is called.
 * On the client, containers resume and do not call render.
 */
import { createRenderer } from "@qwik.dev/router";
import Root from "./root";

export default createRenderer((opts) => {
  return {
    jsx: <Root />,
    options: {
      ...opts,
      // Product defaults: dark + Discord, Soft corners, Comfortable density,
      // Bubbles layout, timestamps on, Enter-to-send. Preview's boot script
      // replaces these with stored preferences before paint when enabled.
      containerAttributes: {
        lang: "en",
        class: "dark",
        "data-palette": "discord",
        "data-radius": "soft",
        "data-density": "comfortable",
        style: "--density-scale:1;--font-size-message:13.5px;--font-size-ui:13.5px;--ui-font-scale:1",
        "data-messages": "bubbles",
        "data-bubbles": "solid",
        "data-bubbles-mine": "solid",
        "data-bubbles-other": "solid",
        "data-bubble-mine": "on",
        "data-send-mode": "enter",
        "data-motion": "full",
        "data-timestamps": "on",
        ...opts.containerAttributes,
      },
      serverData: {
        ...opts.serverData,
        // These are the default values for the document head and are overridden by the `head` exports
        // documentHead: {
        //   title: "My App",
        // },
      },
    },
  };
});
