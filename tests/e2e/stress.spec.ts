import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// The real enemy GLB, served through Playwright's request interception to
// simulate a delayed or a failed model download. The enemy now loads from the
// pre-baked `lod-high` variant, so the interception matches that path.
const TROOP_GLB_PATH = join(
  process.cwd(),
  "public",
  "assets",
  "models",
  "lod-high",
  "troop.glb",
);

const STRESS_PATH = "/stress/index.stress.html";

const onOpenStressScene = async (page: Page) => {
  await page.goto(STRESS_PATH);
  await expect(page.getByTestId("game-canvas")).toBeVisible({
    timeout: 30_000,
  });
};

const readStats = async (page: Page): Promise<string> =>
  (await page.getByTestId("stress-stats-overlay").textContent()) ?? "";

const readStat = async (page: Page, label: string): Promise<string> => {
  const text = await readStats(page);
  const line = text.split("\n").find((l) => l.startsWith(`${label} `));
  return line?.split("  ").slice(1).join("  ").trim() ?? "";
};

const readWaveNumber = async (page: Page): Promise<number> => {
  const value = await readStat(page, "WAVE");
  const match = value.match(/^(\d+)\//);
  return match ? Number(match[1]) : 0;
};

const readFps = async (page: Page): Promise<number> => {
  const value = await readStat(page, "FPS");
  return Number(value) || 0;
};

const readAverages = async (
  page: Page
): Promise<{ fps: number; frameMs: number; drawCalls: number } | null> => {
  const text = await readStats(page);
  const fps = text.match(/AVG FPS\s+([\d.]+)/);
  const frame = text.match(/AVG FRAME\s+([\d.]+)/);
  const draw = text.match(/AVG DRAW\s+([\d.]+)/);
  if (!fps || !frame || !draw) return null;
  return {
    fps: Number(fps[1]),
    frameMs: Number(frame[1]),
    drawCalls: Number(draw[1]),
  };
};

test("loads the stress scene with canvas and stats overlay", async ({
  page,
}) => {
  test.setTimeout(150_000);

  await onOpenStressScene(page);

  await expect(page.getByTestId("stress-stats-overlay")).toBeVisible();

  await expect
    .poll(() => readFps(page), {
      timeout: 90_000,
    })
    .toBeGreaterThan(0);

  await expect
    .poll(async () => await readStat(page, "MODELS"), {
      timeout: 90_000,
    })
    .toBe("valid");
});

test("auto-advances waves without any user input", async ({ page }) => {
  test.setTimeout(120_000);

  await onOpenStressScene(page);

  await expect
    .poll(async () => await readWaveNumber(page), {
      timeout: 90_000,
    })
    .toBeGreaterThanOrEqual(1);

  await expect
    .poll(
      async () => {
        const value = await readStat(page, "ENEMIES");
        const match = value.match(/^(\d+)/);
        return match ? Number(match[1]) : 0;
      },
      {
        timeout: 90_000,
      }
    )
    .toBeGreaterThan(0);
});

test("reports 30-second average performance metrics", async ({ page }) => {
  test.setTimeout(180_000);

  await onOpenStressScene(page);

  // Wait for a full 30-second window; numbers are logged for baselines.
  await expect
    .poll(async () => await readAverages(page), {
      timeout: 120_000,
    })
    .not.toBeNull();

  const averages = await readAverages(page);
  const fullOverlay = await readStats(page);
  const heap = (fullOverlay.match(/JS HEAP\s+(\S+)/)?.[1] ?? "-") as string;
  const draw = (fullOverlay.match(/AVG DRAW\s+([\d.]+)/)?.[1] ?? "-") as string;
  const tri = (fullOverlay.match(/AVG TRI\s+([\d,]+)/)?.[1] ?? "-") as string;
  const progs = (fullOverlay.match(/AVG PROGRAMS\s+(\d+)/)?.[1] ??
    "-") as string;

  const summary = [
    `avgFps=${averages?.fps}`,
    `avgFrameMs=${averages?.frameMs}`,
    `avgDrawCalls=${draw}`,
    `avgTriangles=${tri}`,
    `avgPrograms=${progs}`,
    `jsHeap=${heap}`,
  ].join(" ");

  console.log(`[stress-averages] 30s window: ${summary}`);
  test.info().annotations.push({
    type: "stress-averages",
    description: summary,
  });

  expect(averages?.fps).toBeGreaterThan(0);
});

test("reports MODELS loading until a delayed model settles, then valid", async ({
  page,
}) => {
  // Hold one model's response until "loading" is observed, then release it
  // so the "valid" check runs after the model settles.
  const troopGlb = await readFile(TROOP_GLB_PATH);
  let releaseHold: () => void;
  const hold = new Promise<void>((resolve) => (releaseHold = resolve));
  await page.route(/assets\/models\/lod-high\/troop\.glb/, async (route) => {
    await hold;
    await route.fulfill({
      status: 200,
      contentType: "model/gltf-binary",
      body: troopGlb,
    });
  });

  test.setTimeout(180_000);

  await onOpenStressScene(page);
  await expect(page.getByTestId("stress-stats-overlay")).toBeVisible();

  await expect
    .poll(async () => await readStat(page, "MODELS"), { timeout: 90_000 })
    .toBe("loading");

  releaseHold();
  await expect
    .poll(async () => await readStat(page, "MODELS"), { timeout: 120_000 })
    .toBe("valid");
});

test("marks the run invalid when a model fails to load", async ({ page }) => {
  // A 404 model degrades to its primitive fallback and must be invalid.
  await page.route(
    /assets\/models\/lod-high\/troop\.glb/,
    (route) => route.fulfill({ status: 404, body: "not found" }),
  );

  test.setTimeout(120_000);

  await onOpenStressScene(page);
  await expect(page.getByTestId("stress-stats-overlay")).toBeVisible();

  await expect
    .poll(async () => await readStat(page, "MODELS"), { timeout: 90_000 })
    .toBe("invalid");

  // The 30s average window stays closed for an invalid run.
  await expect
    .poll(() => readFps(page), { timeout: 90_000 })
    .toBeGreaterThan(0);
  const text = await readStats(page);
  expect(text).toContain("AVG WINDOW   0/30s");
});
