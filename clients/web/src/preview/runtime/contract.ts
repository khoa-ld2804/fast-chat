import type { Component } from "@qwik.dev/core";

export type PreviewRuntimeComponent = Component<Record<string, never>>;

export interface PreviewRuntimeModule {
  /** Inline boot script for stored appearance prefs; empty in production. */
  PREVIEW_BOOT_SCRIPT: string;
  /** Preview-only root side effects; renders nothing in production. */
  PreviewRuntime: PreviewRuntimeComponent;
  /** Route documents to warm after load/idle (preview adds lab/cursor/templates). */
  PREFETCH_PATHS: readonly string[];
}

/**
 * Runtime bindings supplied by build-time alias:
 * `VITE_CHAT_PREVIEW=1` -> `./preview.tsx`, production build -> `./stub.tsx`.
 */
export declare const PREVIEW_BOOT_SCRIPT: string;
export declare const PreviewRuntime: PreviewRuntimeComponent;
export declare const PREFETCH_PATHS: readonly string[];
