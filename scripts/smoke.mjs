#!/usr/bin/env node
/**
 * Smoke test script — runs the known Playwright flow for quick verification.
 *
 * This script reuses the established test flow from .agents/smoke-test-handoff.md
 * to verify the app works without re-exploring the UI every time.
 *
 * Usage:
 *   npm run smoke
 *   node scripts/smoke.mjs
 *
 * Requirements:
 *   - Dev server running at http://localhost:5173 (or set PLAYWRIGHT_BASE_URL)
 *   - Playwright installed (npm install)
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173";

// Check if dev server is running
const checkServer = async () => {
  try {
    const res = await fetch(BASE_URL, { method: "GET" });
    return res.ok;
  } catch {
    return false;
  }
};

const serverUp = await checkServer();
if (!serverUp) {
  console.error(`Dev server not running at ${BASE_URL}`);
  console.error("  Start it with: npm run dev");
  console.error("  Or set PLAYWRIGHT_BASE_URL to a different URL");
  process.exit(1);
}

console.log("Running smoke tests...\n");

// Run the core smoke tests that verify the main flows
const testFiles = [
  "tests/e2e/smoke.spec.ts",
  "tests/e2e/smokeIngame.spec.ts",
  "tests/e2e/smokeGameplay.spec.ts",
];

// Resolve the local playwright binary (worktrees may not have node_modules;
// fall back to the main checkout's if present).
const localBin = path.join(ROOT, "node_modules", ".bin", "playwright");
const fallbackBin = path.join(
  ROOT,
  "..",
  "..",
  "..",
  "node_modules",
  ".bin",
  "playwright"
);
const playwrightBin = existsSync(localBin) ? localBin : fallbackBin;

if (!existsSync(playwrightBin)) {
  console.error("Playwright binary not found. Run: npm install");
  process.exit(1);
}

const args = [
  "test",
  "--reporter=list",
  "--workers=1",
  ...testFiles,
];

const child = spawn(playwrightBin, args, {
  cwd: ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    PLAYWRIGHT_BASE_URL: BASE_URL,
  },
});

child.on("close", (code) => {
  if (code === 0) {
    console.log("\nSmoke tests passed");
  } else {
    console.error(`\nSmoke tests failed (exit code ${code})`);
  }
  process.exit(code);
});
