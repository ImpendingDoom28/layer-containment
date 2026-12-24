// Shared CI accommodations: on GPU-less hosts the hardware WebGL context never
// resolves (the app stalls at "Preparing graphics…"), so CI always renders in
// software. Local hosts opt in with PLAYWRIGHT_SWIFTSHADER=1.
export const isCi = !!process.env.CI;

export const useSwiftShader = isCi || process.env.PLAYWRIGHT_SWIFTSHADER === "1";

export const SWIFTSHADER_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

// Software GL makes each canvas load ~20 s, so the defaults are far too tight.
export const CI_TEST_TIMEOUT_MS = 300_000;
export const CI_EXPECT_TIMEOUT_MS = 60_000;
