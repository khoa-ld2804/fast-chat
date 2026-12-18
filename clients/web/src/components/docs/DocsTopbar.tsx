import {
  $,
  component$,
  useComputed$,
  useOnDocument,
  useSignal,
  useVisibleTask$,
  type QRL,
} from "@qwik.dev/core";
import { searchDocs } from "~/lib/docs";
import { useThemeController } from "~/data/appearance/theme";
import { DocsTopbarView } from "./DocsTopbarView";

export interface DocsTopbarProps {
  onOpenDrawer$: QRL<() => void>;
}

export const DocsTopbar = component$<DocsTopbarProps>((props) => {
  const query = useSignal("");
  const searchOpen = useSignal(false);
  const { effectiveMode, setMode } = useThemeController();

  const results = useComputed$(() => searchDocs(query.value));

  const onQueryChange$ = $((value: string) => {
    query.value = value;
    searchOpen.value = true;
  });

  const onFocusSearch$ = $(() => {
    searchOpen.value = true;
  });

  const onOpenSearch$ = $(() => {
    searchOpen.value = true;
  });

  const onCloseSearch$ = $(() => {
    searchOpen.value = false;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    track(() => searchOpen.value);
    if (!searchOpen.value) return;
    const frame = requestAnimationFrame(() => {
      const isDesktop = window.matchMedia("(min-width: 768px)").matches;
      const input = document.querySelector<HTMLInputElement>(
        `[data-docs-search-input="${isDesktop ? "desktop" : "mobile"}"]`,
      );
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(frame);
  });

  useOnDocument(
    "keydown",
    $((event) => {
      const key = event.key.toLowerCase();
      if ((event.metaKey || event.ctrlKey) && key === "k") {
        event.preventDefault();
        if (!searchOpen.value) {
          searchOpen.value = true;
          return;
        }
        const isDesktop = window.matchMedia("(min-width: 768px)").matches;
        const input = document.querySelector<HTMLInputElement>(
          `[data-docs-search-input="${isDesktop ? "desktop" : "mobile"}"]`,
        );
        input?.focus();
        input?.select();
        return;
      }
      if (event.key === "Escape" && searchOpen.value) {
        searchOpen.value = false;
        const isDesktop = window.matchMedia("(min-width: 768px)").matches;
        const input = document.querySelector<HTMLInputElement>(
          `[data-docs-search-input="${isDesktop ? "desktop" : "mobile"}"]`,
        );
        input?.blur();
      }
    }),
  );

  useOnDocument(
    "pointerdown",
    $((event) => {
      if (!searchOpen.value) return;
      const root = document.getElementById("docs-topbar");
      const target = event.target;
      if (root && target instanceof Node && !root.contains(target)) {
        searchOpen.value = false;
      }
    }),
  );

  return (
    <DocsTopbarView
      onOpenDrawer$={props.onOpenDrawer$}
      effectiveMode={effectiveMode.value}
      onSetMode$={setMode}
      query={query.value}
      results={results.value}
      searchOpen={searchOpen.value}
      onQueryChange$={onQueryChange$}
      onFocusSearch$={onFocusSearch$}
      onOpenSearch$={onOpenSearch$}
      onCloseSearch$={onCloseSearch$}
    />
  );
});
