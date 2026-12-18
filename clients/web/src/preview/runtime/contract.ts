import type { Component } from "@qwik.dev/core";

export type PreviewRuntimeComponent = Component<Record<string, never>>;

export interface PreviewRuntimeModule {
  /** Inline boot script for stored appearance prefs; shared by preview and product. */
  PREVIEW_BOOT_SCRIPT: string;
  /** Root appearance side effects (theme/design engines); preview adds no labs here. */
  PreviewRuntime: PreviewRuntimeComponent;
  /** Route documents to warm after load/idle (preview adds lab/template paths). */
  PREFETCH_PATHS: readonly string[];
}

/**
 * Runtime bindings supplied by build-time alias:
 * `VITE_CHAT_PREVIEW=1` -> `./preview.tsx`, production build -> `./stub.tsx`.
 * Both share the appearance boot script + DesignThemeEngine; only route
 * prefetch paths differ (preview warms `/design/` and `/templates/`).
 */
export declare const PREVIEW_BOOT_SCRIPT: string;
export declare const PreviewRuntime: PreviewRuntimeComponent;
export declare const PREFETCH_PATHS: readonly string[];
