import { component$ } from "@qwik.dev/core";
import { DesignThemeEngine } from "~/data/appearance/root-engines";
import { BOOT_THEME } from "./boot";
import type { PreviewRuntimeModule } from "./contract";

/**
 * Custom cursor runtime is deferred for now; the app uses native cursors.
 * Preview adds lab/template routes to the warmed path list. Production uses
 * `./stub.tsx`, which shares the same boot script and appearance engine.
 */
const PreviewRuntimeImpl = component$(() => (
  <>
    <DesignThemeEngine />
  </>
));

const impl = {
  PREVIEW_BOOT_SCRIPT: BOOT_THEME,
  PreviewRuntime: PreviewRuntimeImpl,
  PREFETCH_PATHS: ["/", "/docs/", "/design/", "/templates/"] as const,
} satisfies PreviewRuntimeModule;

export const PREVIEW_BOOT_SCRIPT = impl.PREVIEW_BOOT_SCRIPT;
export const PreviewRuntime = impl.PreviewRuntime;
export const PREFETCH_PATHS = impl.PREFETCH_PATHS;
