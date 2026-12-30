import fs from "node:fs";
import path from "path";
import { createRequire } from "node:module";
import type { Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

import { createAssetManifest, manifestTag } from "./scripts/assetManifest";

const nodeRequire = createRequire(import.meta.url);
const manifest = createAssetManifest();
const offlineAssets: Plugin = {
  name: "offline-assets",
  apply: "build",
  writeBundle({ dir }, bundle) {
    const file = path.resolve(dir ?? "dist", "index.html");
    const html = fs.readFileSync(file, "utf8");
    if (!html.includes("</head>"))
      throw new Error("Missing offline manifest insertion point");
    fs.writeFileSync(
      file,
      html.replace(
        "</head>",
        manifestTag(manifest, Object.keys(bundle)) + "</head>"
      )
    );
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  // Relative base so the built app works from file:// (Electron) and from
  // any sub-path; the dev server ignores it for its own URLs.
  base: "./",
  define: { __MODEL_GROUPS__: JSON.stringify(manifest.groups) },
  plugins: [react(), tailwindcss(), offlineAssets],
  server: {
    port: 5173,
    strictPort: false, // For workspaces so we can run in app in different worktrees
    watch: {
      ignored: ["**/*.md"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@/ui": path.resolve(import.meta.dirname, "./src/components/ui"),
    },
  },
  test: {
    environment: "node",
    // `tests/` holds the Playwright e2e specs (`.spec.ts`, run by Playwright);
    // the one vitest test there is the Playwright-config drift guard
    // (`tests/ciOptions.test.ts`), kept out of `tests/e2e/` so Playwright's
    // default testMatch (which also collects `.test.ts`) never picks it up.
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts"],
    // `three` is a dual package: under vitest the CJS R3F/test-renderer
    // modules load `three.cjs` while tests and components load
    // `three.module.js` — two module instances, i.e. two `Vector3` classes.
    // R3F's `applyProps` identifies math objects by
    // `target.constructor === value.constructor`, so a component that passes
    // a Vector3/Quaternion (like `Tile`'s sphere pose) would skip the copy
    // branch and hit a plain assignment, which three ≥ 0.183 rejects
    // (`Object3D` transform props are read-only). Pin `three` to the CJS
    // build so every import in the test graph resolves to one instance.
    // Test-only: the dev server and build are unaffected. A RegExp find so
    // only the bare specifier is aliased — `three/addons` and the like keep
    // their normal subpath resolution.
    alias: [
      {
        find: /^three$/,
        replacement: nodeRequire.resolve("three"),
      },
    ],
  },
});
