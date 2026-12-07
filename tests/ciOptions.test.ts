import { describe, expect, it } from "vitest";

// Both Playwright configs run the WebGL app on GitHub's GPU-less runners, so
// both must enable SwiftShader and use the same raised time budgets. They
// diverged before (the PWA config had neither, which stalled the PWA suite at
// "Preparing graphics…" on every CI run); this asserts they can't drift again.
//
// The configs read `process.env.CI` at module load (to pick the CI branch),
// so force CI and load them with a dynamic import after the env is set — a
// static import would evaluate the modules before the override takes effect.
process.env.CI = "1";
process.env.PLAYWRIGHT_SWIFTSHADER = "";

const { default: mainConfig } = await import("../playwright.config");
const { default: pwaConfig } = await import("../pwa/playwright.config");

const swiftShaderArgs = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

describe("Playwright config drift (SwiftShader + time budgets on CI)", () => {
  it("enables SwiftShader in both configs on CI", () => {
    expect(mainConfig.use?.launchOptions?.args).toEqual(swiftShaderArgs);
    expect(pwaConfig.use?.launchOptions?.args).toEqual(swiftShaderArgs);
  });

  it("uses the same raised time budgets in both configs on CI", () => {
    for (const config of [mainConfig, pwaConfig]) {
      expect(config.timeout).toBe(300_000);
      expect(config.expect?.timeout).toBe(60_000);
    }
  });

  it("keeps the two configs in agreement (no drift)", () => {
    expect(pwaConfig.use?.launchOptions?.args).toEqual(
      mainConfig.use?.launchOptions?.args
    );
    expect(pwaConfig.timeout).toBe(mainConfig.timeout);
    expect(pwaConfig.expect?.timeout).toBe(mainConfig.expect?.timeout);
  });
});
