import { defineConfig } from "@playwright/test";

const port = Number(process.env.VISUAL_PORT ?? 5388);
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 90000,
  outputDir: "../../test-results/visual",
  snapshotPathTemplate: "{testDir}/baselines/{arg}{ext}",
  updateSnapshots: "none",
  expect: {
    timeout: 30000,
    toHaveScreenshot: { threshold: 0.12, maxDiffPixelRatio: 0.002 },
  },
  use: {
    baseURL,
    viewport: { width: 640, height: 360 },
    deviceScaleFactor: 1,
    launchOptions: {
      args: [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--force-color-profile=srgb",
      ],
    },
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    cwd: "../..",
    url: baseURL,
    reuseExistingServer: false,
  },
});
