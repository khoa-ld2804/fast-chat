import { component$ } from "@qwik.dev/core";
import type { PreviewRuntimeModule } from "./contract";

const NullRuntime = component$(() => null);

export const PREVIEW_BOOT_SCRIPT: PreviewRuntimeModule["PREVIEW_BOOT_SCRIPT"] = "";
export const PreviewRuntime: PreviewRuntimeModule["PreviewRuntime"] = NullRuntime;
export const PREFETCH_PATHS: PreviewRuntimeModule["PREFETCH_PATHS"] = ["/", "/docs/"];
