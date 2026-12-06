// Shared CI accommodations for the Playwright suites that run the WebGL app on
// GitHub's GPU-less ubuntu-latest runners (the default and the PWA config both
// import this so they cannot drift apart). On software-rendering hosts the
// default hardware WebGL context never resolves, so the app stalls at
// "Preparing graphics…" and every canvas-gated test fails — CI always renders
// in software. Local hosts opt in with PLAYWRIGHT_SWIFTSHADER=1; real-GPU
// machines leave it unset and keep the fast hardware path.
export const isCi = !!process.env.CI;

export const useSwiftShader = isCi || process.env.PLAYWRIGHT_SWIFTSHADER === "1";

export const SWIFTSHADER_ARGS = [
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
];

// Software GL makes each WebGL canvas load ~20 s (a test may load two), so the
// 30 s test / 5 s expect defaults are far too tight.
export const CI_TEST_TIMEOUT_MS = 300_000;
export const CI_EXPECT_TIMEOUT_MS = 60_000;
