/**
 * Config lint script — validates level and game configs against Zod schemas.
 *
 * This catches "level won't load" errors before runtime by validating the
 * JSON configs at build/test time. The schemas are the same ones the app
 * uses at load time (`src/game/configs/`), so a config that passes here
 * will parse in the game.
 *
 * Usage:
 *   npm run lint:configs
 *   npx tsx scripts/lint-configs.ts
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { gameConfigSchema } from "../src/game/configs/gameConfig";
import { getLevelReferenceErrors } from "../src/game/configs/levelReferences";
import { levelConfigSchema } from "../src/game/configs/levelConfig";

const ROOT = path.resolve(import.meta.dirname, "..");
const CONFIGS_DIR = path.join(ROOT, "public", "configs");
const LEVELS_DIR = path.join(CONFIGS_DIR, "levels");

let hasErrors = false;

const formatZodError = (error: {
  issues: { path: (string | number)[]; message: string }[];
}) =>
  error.issues
    .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
    .join("\n");

// Validate game.json
console.log("Validating game.json...");
try {
  const gameConfigPath = path.join(CONFIGS_DIR, "game.json");
  const gameConfigData = JSON.parse(readFileSync(gameConfigPath, "utf-8"));

  gameConfigSchema.parse(gameConfigData);
  console.log("  game.json is valid");
} catch (error) {
  console.error("  game.json validation failed:");
  if (error && typeof error === "object" && "issues" in error) {
    console.error(
      formatZodError(
        error as { issues: { path: (string | number)[]; message: string }[] }
      )
    );
  } else {
    console.error(`  ${(error as Error).message}`);
  }
  hasErrors = true;
}

// Validate level configs
console.log("Validating level configs...");
try {
  const levelFiles = readdirSync(LEVELS_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();

  for (const file of levelFiles) {
    const levelPath = path.join(LEVELS_DIR, file);
    const levelData = JSON.parse(readFileSync(levelPath, "utf-8"));

    const result = levelConfigSchema.safeParse(levelData);
    if (result.success) {
      const references = getLevelReferenceErrors(result.data);
      if (references.length) {
        console.error(`  ${file} validation failed:`);
        references.forEach((error) => console.error(`  - ${error}`));
        hasErrors = true;
      } else {
        console.log(`  ${file} is valid`);
      }
    } else {
      console.error(`  ${file} validation failed:`);
      console.error(formatZodError(result.error));
      hasErrors = true;
    }
  }
} catch (error) {
  console.error(`  Failed to read level configs: ${(error as Error).message}`);
  hasErrors = true;
}

if (hasErrors) {
  console.error("\nConfig validation failed");
  process.exit(1);
} else {
  console.log("\nAll configs are valid");
}
