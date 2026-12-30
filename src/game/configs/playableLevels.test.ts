import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { LEVEL_CONFIG_FILE_IDS, PLAYABLE_LEVEL_IDS } from "./playableLevels";

const REPO_ROOT = path.resolve(fileURLToPath(import.meta.url), "../../../..");
const LEVELS_DIR = path.join(REPO_ROOT, "public", "configs", "levels");
const levelFile = (id: string) => path.join(LEVELS_DIR, `${id}.json`);

// The level registry is the single place a level id is added; these guards keep
// the build-time handoffs honest without running a build.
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
      expect(id, `playable id ${id} should be a sector id`).toMatch(
        /^level_\d+$/
      );
    }
  });
});
