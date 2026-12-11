import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LEVEL_CONFIG_FILE_IDS, PLAYABLE_LEVEL_IDS } from "./playableLevels";

const REPO_ROOT = path.resolve(fileURLToPath(import.meta.url), "../../..");
const LEVELS_DIR = path.join(REPO_ROOT, "public", "configs", "levels");
const levelFile = (id: string) => path.join(LEVELS_DIR, `${id}.json`);

// The level registry in `playableLevels.ts` is the single place a new level id
// is added: the `LevelConfigFiles` union is derived from it, and the service
// worker's precache list is generated from it at build time (the
// `vite:inject-sw-level-ids` plugin rewrites the `__LEVEL_CONFIG_FILE_IDS__`
// marker in the emitted `public/sw.js`). These guards keep that handoff honest
// without running a build — adding a level must never require a second edit.
describe("level registry", () => {
  it("every registered level id has a JSON config file on disk", () => {
    for (const id of LEVEL_CONFIG_FILE_IDS) {
      expect(
        readFileSync(levelFile(id), "utf-8"),
        `no config file for level id ${id}`
      ).toBeTruthy();
    }
  });

  it("playable ids are sector ids only", () => {
    for (const id of PLAYABLE_LEVEL_IDS) {
      expect(id, `playable id ${id} should be a sector id`).toMatch(/^level_\d+$/);
    }
  });

  it("keeps the sw.js marker the build plugin rewrites", () => {
    const swSource = readFileSync(path.join(REPO_ROOT, "public", "sw.js"), "utf-8");
    const match = swSource.match(/const __LEVEL_CONFIG_FILE_IDS__ = \[([^\]]*)\]/);
    expect(
      match,
      "sw.js must keep the __LEVEL_CONFIG_FILE_IDS__ list the build plugin rewrites"
    ).toBeTruthy();
    // The committed placeholder is a build-time fallback (the plugin overwrites
    // it with the registry), so it need not equal the registry — but every id
    // it names must be a real level file.
    const placeholderIds = (match?.[1] ?? "")
      .split(",")
      .map((id) => id.trim().replace(/^"|"$/g, ""))
      .filter((id) => id.length > 0);
    expect(placeholderIds.length).toBeGreaterThan(0);
    for (const id of placeholderIds) {
      expect(
        readFileSync(levelFile(id), "utf-8"),
        `sw.js placeholder names ${id}, which has no config file`
      ).toBeTruthy();
    }
  });
});
