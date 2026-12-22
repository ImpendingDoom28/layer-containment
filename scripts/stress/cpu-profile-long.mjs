/** Long CDP CPU profile. Usage: node stress/scripts/cpu-profile-long.mjs [--metal] [--seconds 25] */
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

import path from "node:path";
import { fileURLToPath } from "node:url";

import { ensureStressServer, readDurationArg, safeClose, STRESS_URL } from "../stress-server.mjs";

const METAL = process.argv.includes("--metal");
const SECONDS = readDurationArg("--seconds", 25);

await ensureStressServer();

const browser = await chromium.launch(
  METAL ? { args: ["--use-angle=metal"] } : undefined
);
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
await page.goto(STRESS_URL, { waitUntil: "domcontentloaded" });
await page.getByTestId("game-canvas").waitFor({ timeout: 30_000 });

const cdp = await context.newCDPSession(page);

console.log("[cpu-long] waiting 35s for steady state...");
await page.waitForTimeout(35_000);

await cdp.send("Profiler.enable");
// The interval is in microseconds (2000 samples/s = 500us).
await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
await cdp.send("Profiler.start");
console.log(`[cpu-long] profiling ${SECONDS}s...`);
await page.waitForTimeout(SECONDS * 1000);
const { profile } = await cdp.send("Profiler.stop");
await cdp.send("Profiler.disable");

const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "profiling");
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `cpu-long-${Date.now()}.cpuprofile`);
writeFileSync(out, JSON.stringify(profile));
console.log(`[cpu-long] wrote ${out} (${profile.samples.length} samples)`);
await safeClose(browser);
