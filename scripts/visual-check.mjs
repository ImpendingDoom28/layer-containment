#!/usr/bin/env node
/**
 * Visual verification harness — captures stills and GIFs for visual effects.
 *
 * This script bakes the SwiftShader args, opens the testing level or a live
 * game, and captures zoomed stills + GIFs for visual verification.
 *
 * Usage:
 *   npm run visual:check -- --level testing
 *   npm run visual:check -- --level game --duration 5
 *   npm run visual:check -- --level testing --gif --frames 30
 *
 * Requirements:
 *   - Dev server running at http://localhost:5173 (or set PLAYWRIGHT_BASE_URL)
 *   - Playwright installed (npm install)
 *   - ffmpeg installed (for GIF capture)
 */

import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:5173";
const OUTPUT_DIR = path.join(ROOT, "test-results", "visual-check");

// Parse args
const args = process.argv.slice(2);
const getArg = (name, defaultValue) => {
  const idx = args.indexOf(`--${name}`);
  if (idx === -1) return defaultValue;
  return args[idx + 1] ?? defaultValue;
};

const level = getArg("level", "testing");
const duration = parseFloat(getArg("duration", "3"));
const gif = args.includes("--gif");
const frames = parseInt(getArg("frames", "30"), 10);
const zoom = getArg("zoom", null);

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
  process.exit(1);
}

// Check for ffmpeg if GIF requested
if (gif) {
  try {
    execSync("which ffmpeg", { encoding: "utf-8" });
  } catch {
    console.error("ffmpeg not found — required for GIF capture");
    console.error("  Install with: brew install ffmpeg");
    process.exit(1);
  }
}

// Create output directory
if (!existsSync(OUTPUT_DIR)) {
  mkdirSync(OUTPUT_DIR, { recursive: true });
}

console.log("Visual verification harness\n");
console.log(`Level: ${level}`);
console.log(`Duration: ${duration}s`);
console.log(`GIF: ${gif ? "yes" : "no"}`);
console.log(`Output: ${OUTPUT_DIR}\n`);

// Resolve the local playwright binary
const localBin = path.join(ROOT, "node_modules", ".bin", "playwright");
const fallbackBin = path.join(ROOT, "..", "..", "..", "node_modules", ".bin", "playwright");
const playwrightBin = existsSync(localBin) ? localBin : fallbackBin;

if (!existsSync(playwrightBin)) {
  console.error("Playwright binary not found. Run: npm install");
  process.exit(1);
}

// Write the capture script
const scriptPath = path.join(OUTPUT_DIR, "capture.mjs");
const script = `
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

const BASE_URL = "${BASE_URL}";
const LEVEL = "${level}";
const DURATION = ${duration};
const FRAMES = ${frames};
const ZOOM = ${zoom};
const OUTPUT_DIR = "${OUTPUT_DIR}";

const SWIFTSHADER_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

const browser = await chromium.launch({ args: SWIFTSHADER_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

console.log("Opening page...");

if (LEVEL === "testing") {
  await page.goto(BASE_URL + "/?m=debug");
  await page.waitForTimeout(2000);
  await page.click("body");

  const testingLevel = page.getByRole("button", { name: "Testing Level" });
  await testingLevel.click();
  await page.waitForURL(/\\/testing-level$/, { timeout: 20_000 });
} else {
  await page.goto(BASE_URL);
  await page.waitForTimeout(2000);

  const play = page.getByRole("button", { name: "Play" });
  await play.click();

  const deploy = page.getByRole("heading", { name: "Deploy" });
  await deploy.waitFor({ timeout: 10_000 });

  const level1 = page.getByTestId("level-picker-level_1");
  await level1.click();

  const towerShop = page.getByRole("heading", { name: "Tower Shop" });
  await towerShop.waitFor({ timeout: 30_000 });
}

console.log("Waiting for shaders to compile...");
await page.waitForTimeout(5000);

if (ZOOM) {
  console.log("Zooming in...");
  await page.mouse.move(640, 360);
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(1000);
}

console.log("Capturing stills...");

// Capture a few stills at different times
const stillCount = 3;
for (let i = 0; i < stillCount; i++) {
  await page.screenshot({
    path: path.join(OUTPUT_DIR, \`still-\${i}.png\`),
    fullPage: false,
  });
  await page.waitForTimeout(500);
}

if (${gif ? "true" : "false"}) {
  console.log("Capturing GIF frames...");
  const frameDir = path.join(OUTPUT_DIR, "frames");
  mkdirSync(frameDir, { recursive: true });

  const frameDelay = (DURATION * 1000) / FRAMES;
  for (let i = 0; i < FRAMES; i++) {
    await page.screenshot({
      path: path.join(frameDir, \`frame-\${String(i).padStart(4, "0")}.png\`),
      fullPage: false,
    });
    await page.waitForTimeout(frameDelay);
  }
}

console.log("Visual capture complete");
console.log(\`Output: \${OUTPUT_DIR}\`);

await browser.close();
`;

const { writeFileSync } = await import("node:fs");
writeFileSync(scriptPath, script);

// Run the capture script
console.log("Running capture script...\n");

const { spawn } = await import("node:child_process");
const child = spawn("node", [scriptPath], {
  cwd: ROOT,
  stdio: "inherit",
  env: {
    ...process.env,
    PLAYWRIGHT_BASE_URL: BASE_URL,
  },
});

child.on("close", (code) => {
  if (code === 0) {
    console.log("\nVisual check completed successfully");
    if (gif) {
      console.log("Stitching GIF with ffmpeg...");
      try {
        execSync(
          `ffmpeg -framerate 30 -i ${OUTPUT_DIR}/frames/frame-%04d.png -loop 0 -vf scale=800:-1 ${OUTPUT_DIR}/effect.gif`,
          { stdio: "inherit" }
        );
        console.log(`GIF saved to ${OUTPUT_DIR}/effect.gif`);
      } catch {
        console.error("ffmpeg failed — check frames in", OUTPUT_DIR + "/frames");
      }
    }
  } else {
    console.error(`\nVisual check failed (exit code ${code})`);
  }
  process.exit(code);
});