/**
 * This is the base config for vite.
 * When building, the adapter config is used which loads this file and extends it.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { qwikVite } from "@qwik.dev/core/optimizer";
import { qwikRouter } from "@qwik.dev/router/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { chatDocsPlugin } from "./src/lib/docs-plugin.ts";
import pkg from "./package.json";

type PkgDep = Record<string, string>;
const { dependencies = {}, devDependencies = {} } = pkg as any as {
  dependencies: PkgDep;
  devDependencies: PkgDep;
  [key: string]: unknown;
};
errorOnDuplicatesPkgDeps(devDependencies, dependencies);

const PREVIEW_ROOT = fileURLToPath(new URL("./src/preview/", import.meta.url));
const PROJECT_ROOT = fileURLToPath(new URL(".", import.meta.url));
const ROUTES_ROOT = path.join(PROJECT_ROOT, "src/routes");
const PROD_ROUTES_ROOT = path.join(PROJECT_ROOT, "node_modules/.cache/chat-routes-prod");
const PREVIEW_ROUTE_SEGMENTS = new Set(["design", "cursors", "templates"]);

/**
 * Preview features default ON for dev/serve so local workers keep the full
 * workspace. Production builds default OFF; pass VITE_CHAT_PREVIEW=1 (or use
 * `pnpm build:preview`) to ship the preview implementation.
 */
function isPreviewEnabled(command: "build" | "serve"): boolean {
  if (command === "serve") return process.env.VITE_CHAT_PREVIEW !== "0";
  return process.env.VITE_CHAT_PREVIEW === "1";
}

function previewAliases(command: "build" | "serve") {
  const file = isPreviewEnabled(command) ? "preview.tsx" : "stub.tsx";
  return (["settings", "runtime"] as const).map((feature) => ({
    find: new RegExp(`^~/preview-${feature}$`),
    replacement: `${PREVIEW_ROOT}${feature}/${file}`,
  }));
}

/**
 * Qwik Router only accepts one routes directory. Production builds read a
 * generated mirror under `.qwik/routes-prod` that links every non-preview
 * route entry (so `/design`, `/cursors`, `/templates` are not registered at
 * all). Preview builds read `src/routes` directly, keeping dev/HMR simple.
 */
function syncProdRoutesMirror(): string {
  fs.mkdirSync(PROD_ROUTES_ROOT, { recursive: true });
  const entries = fs.readdirSync(ROUTES_ROOT, { withFileTypes: true });
  const keep = new Set(
    entries
      .filter((entry) => !PREVIEW_ROUTE_SEGMENTS.has(entry.name))
      .map((entry) => entry.name),
  );
  for (const existing of fs.readdirSync(PROD_ROUTES_ROOT)) {
    if (!keep.has(existing)) {
      fs.rmSync(path.join(PROD_ROUTES_ROOT, existing), { recursive: true, force: true });
    }
  }
  for (const entry of entries) {
    if (!keep.has(entry.name)) continue;
    const source = path.join(ROUTES_ROOT, entry.name);
    const dest = path.join(PROD_ROUTES_ROOT, entry.name);
    try {
      fs.lstatSync(dest);
    } catch {
      fs.symlinkSync(source, dest, entry.isDirectory() ? "dir" : "file");
    }
  }
  return PROD_ROUTES_ROOT;
}

/** Preview-only sources whose utilities must not enter production CSS.
 * Product settings components are real settings UI now, so they are scanned. */
const TAILWIND_PREVIEW_EXCLUDES = [
  "./preview",
  "./components/SettingsMenu.tsx",
  "./components/chat/TemplateGallery.tsx",
  "./components/ui/CursorStudio.tsx",
  "./components/ui/Lab*.tsx",
  "./routes/design",
  "./routes/cursors",
  "./routes/templates",
];

/** Production CSS must not scan preview-only source files for utility classes. */
function previewCssGuards(preview: boolean): Plugin {
  return {
    name: "chat-preview-css-guards",
    enforce: "pre",
    transform(code, id) {
      if (preview || !id.endsWith("/src/global.css")) return null;
      const marker = '@import "tailwindcss";';
      if (!code.includes(marker)) return null;
      const guards = TAILWIND_PREVIEW_EXCLUDES.map((source) => `@source not "${source}";`).join("\n");
      return { code: code.replace(marker, `${marker}\n${guards}`), map: null };
    },
  };
}

/** Preview cursor PNGs live in `public/`; drop them from production output. */
function stripProdCursorAssets(preview: boolean): Plugin {
  let outDir = "";
  return {
    name: "chat-prod-public-cleanup",
    apply: "build",
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      if (preview) return;
      fs.rmSync(path.join(outDir, "cursors"), { recursive: true, force: true });
    },
  };
}

/**
 * Note that Vite normally starts from `index.html` but the qwikRouter plugin makes start at `src/entry.ssr.tsx` instead.
 */
export default defineConfig(({ command, mode }): UserConfig => {
  const preview = isPreviewEnabled(command);
  const routesDir = preview ? "src/routes" : syncProdRoutesMirror();
  return {
    plugins: [
      previewCssGuards(preview),
      chatDocsPlugin(),
      qwikRouter({ routesDir }),
      qwikVite(),
      tailwindcss(),
      tsconfigPaths({ root: "." }),
      stripProdCursorAssets(preview),
    ],
    resolve: {
      alias: previewAliases(command),
    },
    // This tells Vite which dependencies to pre-build in dev mode.
    optimizeDeps: {
      // Put problematic deps that break bundling here, mostly those with binaries.
      // For example ['better-sqlite3'] if you use that in server functions.
      exclude: [],
    },

    /**
     * This is an advanced setting. It improves the bundling of your server code. To use it, make sure you understand when your consumed packages are dependencies or dev dependencies. (otherwise things will break in production)
     */
    // ssr:
    //   command === "build" && mode === "production"
    //     ? {
    //         // All dev dependencies should be bundled in the server build
    //         noExternal: Object.keys(devDependencies),
    //         // Anything marked as a dependency will not be bundled
    //         // These should only be production binary deps (including deps of deps), CLI deps, and their module graph
    //         // If a dep-of-dep needs to be external, add it here
    //         // For example, if something uses `bcrypt` but you don't have it as a dep, you can write
    //         // external: [...Object.keys(dependencies), 'bcrypt']
    //         external: Object.keys(dependencies),
    //       }
    //     : undefined,

    server: {
      // Reachable on the local tailnet for device previews.
      host: "0.0.0.0",
      allowedHosts: ["fedora-plasma.tail4c4b2f.ts.net", "100.117.199.126", "localhost", "127.0.0.1"],
      headers: {
        // Don't cache the server response in dev mode
        "Cache-Control": "public, max-age=0",
      },
    },
    preview: {
      headers: {
        // Do cache the server response in preview (non-adapter production build)
        "Cache-Control": "public, max-age=600",
      },
    },
  };
});

// *** utils ***

/**
 * Function to identify duplicate dependencies and throw an error
 * @param {Object} devDependencies - List of development dependencies
 * @param {Object} dependencies - List of production dependencies
 */
function errorOnDuplicatesPkgDeps(
  devDependencies: PkgDep,
  dependencies: PkgDep,
) {
  let msg = "";
  // Create an array 'duplicateDeps' by filtering devDependencies.
  // If a dependency also exists in dependencies, it is considered a duplicate.
  const duplicateDeps = Object.keys(devDependencies).filter(
    (dep) => dependencies[dep],
  );

  // Format the error message with the duplicates list.
  // The `join` function is used to represent the elements of the 'duplicateDeps' array as a comma-separated string.
  msg = `
    Warning: The dependency "${duplicateDeps.join(", ")}" is listed in both "devDependencies" and "dependencies".
    Please keep each dependency in only one of them
  `;

  // Throw an error with the constructed message.
  if (duplicateDeps.length > 0) {
    throw new Error(msg);
  }
}
