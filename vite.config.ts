import fs from "node:fs";
import path from "path";
import { createRequire } from "node:module";
import type { Plugin } from "vite";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Explicit extension: the Vite config loader resolves it (and the upcoming
// native loader requires it); vite.config.ts is outside the `src` tsconfig.
import {
  LEVEL_CONFIG_CACHE_BUST,
  LEVEL_CONFIG_FILE_IDS,
} from "./src/constants/playableLevels.ts";

const nodeRequire = createRequire(import.meta.url);

// `public/sw.js` ships as a classic (non-module) service worker that can't
// import the level registry, so the build rewrites its level-id list from
// `src/constants/playableLevels.ts` — the single source of truth for every
// level config the SW must precache. `public/` is copied into `dist/` before
// the bundle is written, so `closeBundle` (after the build) is the earliest
// safe point where the emitted SW exists and won't be clobbered.
const injectSwLevelIds: Plugin = {
  name: "vite:inject-sw-level-ids",
  apply: "build",
  closeBundle() {
    const swPath = path.resolve(import.meta.dirname, "dist", "sw.js");
    if (!fs.existsSync(swPath)) return;
    const source = fs.readFileSync(swPath, "utf-8");
    const listPattern = /const __LEVEL_CONFIG_FILE_IDS__ = \[[^\]]*\]/;
    if (!listPattern.test(source)) {
      throw new Error(
        "sw.js is missing the __LEVEL_CONFIG_FILE_IDS__ list, so the level precache entries can't be regenerated from the level registry"
      );
    }
    const bustPattern = /const __LEVEL_CONFIG_CACHE_BUST__ = \d+/;
    if (!bustPattern.test(source)) {
      throw new Error(
        "sw.js is missing the __LEVEL_CONFIG_CACHE_BUST__ constant, so the level config cache-bust query can't be kept in sync with the registry"
      );
    }
    const injectedList = `[
${LEVEL_CONFIG_FILE_IDS.map((id) => `  "${id}"`).join(",\n")}
]`;
    fs.writeFileSync(
      swPath,
      source
        .replace(listPattern, `const __LEVEL_CONFIG_FILE_IDS__ = ${injectedList}`)
        .replace(
          bustPattern,
          `const __LEVEL_CONFIG_CACHE_BUST__ = ${LEVEL_CONFIG_CACHE_BUST}`
        )
    );
  },
};

// https://vitejs.dev/config/
export default defineConfig({
  // Relative base so the built app works from file:// (Electron) and from
  // any sub-path; the dev server ignores it for its own URLs.
  base: "./",
  plugins: [react(), tailwindcss(), injectSwLevelIds],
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
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          console.log(id);
          if (id.includes("node_modules")) {
            return "vendor";
          }
        },
      },
    },
  },
  test: {
    environment: "node",
    // `tests/` holds the Playwright e2e specs (`.spec.ts`, run by Playwright);
    // the one vitest test there is the Playwright-config drift guard
    // (`tests/ciOptions.test.ts`), kept out of `tests/e2e/` so Playwright's
    // default testMatch (which also collects `.test.ts`) never picks it up.
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "tests/**/*.test.ts",
    ],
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
