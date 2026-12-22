import { describe, expect, it } from "vitest";

// The configs read `process.env.CI` at module load, so force CI and load them
// with a dynamic import after the env is set.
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
