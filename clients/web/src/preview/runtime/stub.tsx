import { component$ } from "@qwik.dev/core";
import { DesignThemeEngine } from "~/data/appearance/root-engines";
import { BOOT_THEME } from "./boot";
import type { PreviewRuntimeModule } from "./contract";

/** Product runtime: applies persisted theme + design prefs and syncs them. */
const ProductRuntimeImpl = component$(() => (
  <>
    <DesignThemeEngine />
  </>
));

const impl = {
  PREVIEW_BOOT_SCRIPT: BOOT_THEME,
  PreviewRuntime: ProductRuntimeImpl,
  PREFETCH_PATHS: ["/", "/docs/"] as const,
} satisfies PreviewRuntimeModule;

export const PREVIEW_BOOT_SCRIPT = impl.PREVIEW_BOOT_SCRIPT;
export const PreviewRuntime = impl.PreviewRuntime;
export const PREFETCH_PATHS = impl.PREFETCH_PATHS;
