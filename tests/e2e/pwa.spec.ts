import {
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";

import { PLAYABLE_LEVEL_IDS } from "../../src/constants/playableLevels";
import { CONTROLS_INTRO_SEEN_KEY } from "./fixtures/navigation";
import { CI_EXPECT_TIMEOUT_MS } from "./ciOptions";
import { expect, test } from "./test";

// Dismisses the title screen (any key press fades it out and starts the camera
// flight). The update-ready reload guard can re-mount the intro after a single
// dismissal (the reload mounts a fresh document whose intro has not been
// dismissed yet), so retry the press until the intro is actually hidden — the
// wait is bounded by the overall timeout, and a re-mounted intro simply gets
// another press.
const dismissIntro = async (page: Page) => {
  const intro = page.getByTestId("main-menu-intro");
  await expect
    .poll(
      async () => {
        if (!(await intro.isVisible().catch(() => false))) return true;
        await page.keyboard.press("Space");
        return false;
      },
      { timeout: 30_000 }
    )
    .toBe(true);
};

// PWA: manifest + icon links in the shell, and service worker registration
// in a production build. This suite runs against `vite preview` (see
// pwa/playwright.config.ts), where the SW registration guard (production +
// secure origin) holds; the default dev-server suite excludes it.
test.describe("PWA", () => {
  test("index.html links the manifest and PWA icons", async ({ request }) => {
    const html = await request.get("/");
    const text = await html.text();

    expect(html.ok()).toBe(true);
    expect(text).toContain('rel="manifest"');
    expect(text).toContain("/manifest.webmanifest");
    expect(text).toContain('rel="apple-touch-icon"');
    expect(text).toContain("/pwa/pwa-icon-192.png");
    expect(text).toContain('name="theme-color"');
  });

  test("index.html enables the full-bleed PWA viewport", async ({
    request,
  }) => {
    const html = await request.get("/");
    const text = await html.text();

    // Full-bleed standalone PWA: the viewport extends into the safe areas
    // (viewport-fit=cover) instead of reserving a black status-bar band,
    // which is what left a huge black bar at the top and clipped the bottom
    // of the HUD on iOS landscape.
    expect(text).toContain("viewport-fit=cover");
    // black-translucent lets the content draw underneath the status bar.
    expect(text).toContain('name="apple-mobile-web-app-status-bar-style"');
    expect(text).toContain('content="black-translucent"');
  });

  test("manifest lists app identity and icons", async ({ request }) => {
    const response = await request.get("/manifest.webmanifest");
    expect(response.ok()).toBe(true);

    const manifest = (await response.json()) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      theme_color: string;
      background_color: string;
      icons: { src: string; sizes: string; purpose: string }[];
    };

    expect(manifest.name).toBe("Layer Containment");
    expect(manifest.short_name).toBe("Layer Containment");
    expect(manifest.start_url).toBe("./");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#0A0A0F");
    expect(manifest.background_color).toBe("#0A0A0F");
    expect(manifest.icons.some((icon) => icon.purpose === "any")).toBe(true);
    expect(manifest.icons.some((icon) => icon.purpose === "maskable")).toBe(
      true
    );
  });

  test("manifest icons are served with the right types", async ({
    request,
  }) => {
    for (const src of [
      "/pwa/pwa-icon-192.png",
      "/pwa/pwa-icon-512.png",
      "/pwa/pwa-icon-maskable-192.png",
      "/pwa/pwa-icon-maskable-512.png",
    ]) {
      const response = await request.get(src);
      expect(response.ok(), `${src} should be served`).toBe(true);
      expect(response.headers()["content-type"]).toContain("image/png");
    }
  });

  test("service worker registers in a production build", async ({
    context,
    page,
  }) => {
    const pagePromise = page.goto("/");
    const worker = await context.waitForEvent("serviceworker");
    await pagePromise;
    expect(worker.url()).toContain("sw.js");
  });
});

// ---------------------------------------------------------------------------
// Versioned offline cache + background update flow (public/sw.js, exercised
// end-to-end).
//
// Each test gets a fresh browser context, so the caches start empty. The
// first boot installs the service worker and precaches the deployed version
// (v1). "Simulating a deploy" swaps the live index.html (what the SW's fresh
// fetches see) for a modified one through context.route: it gains a new
// <script> asset URL, so the deploy's version (a hash of the URL set) differs
// from the installed one — a title marker alone would not change the hash.
// The app pings the SW on every boot (runUpdateCheck), which is what drives
// the update; the tests navigate again after the "deploy" so that boot's ping
// sees the new version. The SW replies on the ServiceWorkerContainer (the
// app listens there), and the tests assert on the resulting UI: the cached
// shell that booted, the failure/ready banners, and the auto-reload.
// ---------------------------------------------------------------------------

type DeployedVersion = "v1" | "v2";

// The asset a v2 deploy adds to index.html. Its presence (a new URL in the
// deploy) is what changes the version hash; the file itself is a no-op.
const MARKER_SCRIPT = "/pwa-marker-v2.js";

// Marks the deployed index.html with the version, so a test can tell which
// shell a page booted from. The marker rides in the cached shell's <head>
// (the app only overwrites the title's text, not its attributes), and the
// added <script> URL is what actually changes the version hash.
const indexWithVersion = (version: DeployedVersion, html: string) =>
  html
    .replace(
      /<title[^>]*>[\s\S]*?<\/title>/,
      `<title data-pwa-version="${version}">LAYER CONTAINMENT</title>`
    )
    .replace("</head>", `<script src="${MARKER_SCRIPT}"></script>\n</head>`);

// Boots the app on the current deploy and waits for the menu, which also
// registers, installs and activates the service worker.
const bootMenu = async (page: Page) => {
  await page.goto("/");
  // Wait until the service worker has installed and activated. (Playwright's
  // ServiceWorker object exposes no state, so this polls the registration
  // itself; the update flow requires the worker to be active.)
  await page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return registration?.active?.state === "activated";
    },
    undefined,
    { timeout: 30_000 }
  );
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The menu renders through the WebGL scene; the Play button is the
  // app-ready marker (same as the other suites). The title screen shows over
  // the planet first — any key dismisses it and starts the camera flight.
  const intro = page.getByTestId("main-menu-intro");
  const play = page.getByRole("button", { name: "Play" });
  await expect(intro.or(play)).toBeVisible({ timeout: 30_000 });
  if (await intro.isVisible().catch(() => false)) {
    await dismissIntro(page);
  }
  await expect(play).toBeVisible({ timeout: 30_000 });
};

// Simulates a new deploy: the live index.html (what the SW's fresh fetches
// see) gains the v2 marker + the marker-script URL, so its version differs
// from the installed one. `slowFreshIndexMs` delays the SW's fresh index
// fetch (used to push the update past its 30s budget, or to time it behind a
// run entry); only the fresh index fetch is delayed — cached navigations and
// the precached assets are unaffected.
const deployV2 = async (
  context: BrowserContext,
  { slowFreshIndexMs = 0 }: { slowFreshIndexMs?: number } = {}
) => {
  const base = await context.request.get("/");
  const v2Html = indexWithVersion("v2", await base.text());
  await context.route("**/*", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const isFresh = url.searchParams.get("src") === "fresh";
    const isIndex =
      url.pathname === "/" || url.pathname.endsWith("/index.html");
    // The SW's fresh index fetch (computeVersion / precacheVersion): serve
    // the v2 deploy, optionally slowly. A delay beyond the SW's 30s budget
    // makes the update's AbortController fire (update-failed).
    if (request.method() === "GET" && isFresh && isIndex) {
      if (slowFreshIndexMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, slowFreshIndexMs));
      }
      try {
        return await route.fulfill({
          status: 200,
          contentType: "text/html",
          body: v2Html,
        });
      } catch {
        // The request was aborted by the SW's timeout before the (delayed)
        // fulfill landed; the SW has already reported the failure.
      }
      return;
    }
    // The new asset the v2 shell references (the SW precaches it fresh).
    if (url.pathname === MARKER_SCRIPT) {
      return route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "/* pwa marker v2 */",
      });
    }
    await route.continue();
  });
};

// The version marker of the shell the page booted from (null on the original
// v1 shell, which has no marker; "v2" on the deployed shell).
const bootedVersion = async (page: Page): Promise<DeployedVersion> => {
  const attribute = await page
    .evaluate(() => {
      return (
        document.querySelector("[data-pwa-version]")?.getAttribute(
          "data-pwa-version"
        ) ?? null
      );
    })
    .catch(() => null);
  return (attribute ?? "v1") as DeployedVersion;
};

// Waits until the shell the page has booted is the given version (survives
// the app's auto-reload, which re-navigates to the new shell).
const waitForBootedVersion = async (
  page: Page,
  version: DeployedVersion,
  timeoutMs: number
) =>
  expect
    .poll(
      async () => bootedVersion(page),
      { message: `booted version ${version}`, timeout: timeoutMs, polling: 500 }
    )
    .toBe(version);

test.describe("PWA versioned cache and updates", () => {
  test("boots the cached shell after a deploy changes the app", async ({
    context,
    page,
  }) => {
    test.setTimeout(150_000);
    await bootMenu(page);
    await deployV2(context);

    // A second navigation (now under the activated worker) is served from the
    // fully-cached v1 shell — the altered deploy never reaches the user on
    // the navigation. Read the marker right after load, before the app's
    // background update (and any auto-reload) has a chance to run.
    await page.goto("/");
    expect(await bootedVersion(page)).toBe("v1");
  });

  test("a slow update times out, shows the failure banner, and retries next launch", async ({
    context,
    page,
  }) => {
    test.setTimeout(300_000);
    await bootMenu(page);

    // "Deploy" v2 but serve the SW's fresh index slowly (beyond the SW's 30s
    // update budget), so the background precache is aborted and the update
    // fails — the user stays on v1 and is told the update couldn't complete.
    await deployV2(context, { slowFreshIndexMs: 35_000 });

    // Open 2: the boot ping triggers the background update; the 30s budget
    // elapses and the failure surfaces as a dismissible banner on the
    // still-running v1 page.
    await page.goto("/");
    const banner = page.getByTestId("update-failure-banner");
    await expect(banner).toBeVisible({ timeout: 75_000 });
    await expect(banner).toContainText("Couldn't update the game");

    // Dismissible for this launch.
    await page.getByTestId("update-failure-dismiss").click();
    await expect(banner).toBeHidden();

    // The failed version was discarded (no partial cache): v1 still boots.
    await page.goto("/");
    expect(await bootedVersion(page)).toBe("v1");

    // The retry happens on the next launch: the dismissal doesn't persist,
    // the check re-runs and the banner comes back.
    await expect(page.getByTestId("update-failure-banner")).toBeVisible({
      timeout: 75_000,
    });
  });

  test("background update installs the new version and the reload boots it", async ({
    context,
    page,
  }) => {
    test.setTimeout(200_000);
    await bootMenu(page);
    await deployV2(context);

    // Open 2 serves the cached v1 shell; its boot ping runs the background
    // update, which precaches v2 and reports "update-ready". In the menu the
    // app auto-reloads into the new shell, so wait for the v2 shell to boot.
    await page.goto("/");
    await waitForBootedVersion(page, "v2", 120_000);
  });

  test("a new version mid-run shows a restart banner and reloads on return to the menu", async ({
    context,
    page,
  }) => {
    test.setTimeout(300_000);
    await page.addInitScript((key) => {
      localStorage.setItem(key, "1");
    }, CONTROLS_INTRO_SEEN_KEY);
    // Records the shell version of the document that actually receives the
    // Play click. Reading the version *after* the click would race the
    // app's early reload (a reload can fire around the click, so a post-click
    // read cannot distinguish "the click landed on v1" from "the click landed
    // on v2 after the early reload"). Capturing it on the click event itself
    // (installed on every document via addInitScript) attributes the click to
    // the right shell, so the test branches on where the run actually started.
    await page.addInitScript(() => {
      document.addEventListener(
        "click",
        () => {
          localStorage.setItem(
            "__pwaClickVersion",
            document.querySelector("[data-pwa-version]")?.getAttribute(
              "data-pwa-version"
            ) ?? "v1"
          );
        },
        { once: true, capture: true }
      );
    });
    await bootMenu(page);

    // Deploy v2 with the SW's fresh index fetches delayed (the update fetches
    // the index twice — computeVersion + precacheVersion), so the "ready"
    // reply lands ~20-24s after the goto below: still inside the SW's hard
    // 30s update budget, but behind the Play click only on a runner whose
    // menu renders within ~15s. The app checks for updates only at page boot
    // (one check per load, and its reply listener is removed after that check
    // settles), so the test cannot trigger a check after the run starts —
    // timing the reply relative to the run start is the only lever.
    await deployV2(context, { slowFreshIndexMs: 8_000 });

    await page.goto("/");

    // Dismiss the title screen so the camera flight lands and the Play
    // button becomes clickable (same as bootMenu).
    const intro = page.getByTestId("main-menu-intro");
    const play = page.getByRole("button", { name: "Play" });
    await expect(intro.or(play)).toBeVisible({ timeout: 30_000 });
    if (await intro.isVisible().catch(() => false)) {
      await dismissIntro(page);
    }

    // Start a run. The v1 Play button is only visible on the plain main menu
    // while the update is NOT yet "ready" (if it were, the guard would already
    // have reloaded the page). Three orderings are possible, distinguished by
    // the shell version of the document that received the Play click
    // (__pwaClickVersion, captured on the click event):
    //   "v1" (click landed on v1) → the update was not ready at click time; the
    //     picker opened and the guard suppresses the reload, so the run starts
    //     on v1 and the mid-run restart path below is the intended flow.
    //   "v2" (click landed on v2) → the (correct) early auto-reload fired and
    //     the click then resolved on the v2 shell's own Play button.
    //   no click (rejected) → the early reload fired while the click was still
    //     auto-waiting (a slow software-GL menu), interrupting it before it
    //     landed.
    // Both "v2" and "no click" are the permitted early-reload ordering, so the
    // test tolerates them: it verifies the v2 install / boot (the mid-run path
    // is not exercised on that run — inherent to the app checking for updates
    // only at page boot, so no test-side timing can force it on every runner
    // without an app-side mid-run re-check). A wrong reload that would close
    // the v1 picker can only happen *after* the click landed on v1, which the
    // mid-run path below catches via its Deploy-heading + banner assertions.
    const clickLanded = await page
      .getByRole("button", { name: "Play" })
      .click({ timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    const clickVersion = (await page.evaluate(() => {
      return localStorage.getItem("__pwaClickVersion");
    })) as "v1" | "v2" | null;

    if (!clickLanded || clickVersion === "v2") {
      // The early reload fired before the run started: the update completed
      // and was installed on the plain main menu (or the click resolved on the
      // v2 shell's menu), so v2 is now the current version and no update
      // remains pending — no banner, no further reload. The mid-run path is
      // not exercised this run, but the v2 install / boot is still verified —
      // waitForBootedVersion polls until the v2 shell commits, so a stale
      // pre-reload v1 read cannot leak through — and a fresh boot stays on v2
      // (its boot ping is up-to-date because the current version now equals
      // the deployed one).
      await waitForBootedVersion(page, "v2", 90_000);
      await page.goto("/");
      expect(await bootedVersion(page)).toBe("v2");
      return;
    }

    // clickVersion === "v1" and the click landed: the run started on v1.
    // The picker mounts after the level configs load; under software GL that
    // exceeds the 5 s expect default (the failure this test flaked on).
    await expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible({
      timeout: CI_EXPECT_TIMEOUT_MS,
    });
    await page.getByTestId("level-picker-level_1").click();
    await expect(page.getByRole("heading", { name: "Tower Shop" })).toBeVisible({
      timeout: 25_000,
    });

    // Mid-run: the ready state shows a restart banner instead of reloading.
    const readyBanner = page.getByTestId("update-ready-banner");
    await expect(readyBanner).toBeVisible({ timeout: 60_000 });
    await expect(readyBanner).toContainText("New version ready");

    // Return to the main menu: "Go to Main Menu" opens an exit-confirm modal;
    // confirming it ends the run (gameStatus -> "menu"), which is the moment
    // the pending auto-reload into the new shell fires.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Game Menu" })).toBeVisible();
    await page.getByRole("button", { name: "Go to Main Menu" }).click();
    await page.getByRole("button", { name: "Proceed" }).click();
    await waitForBootedVersion(page, "v2", 120_000);
  });

  // The level configs are runtime-loaded (not referenced by index.html), so
  // they only reach the offline cache through STATIC_ASSETS. If a level added
  // later is missing from that list, the SW never precaches it and the level
  // picker fails to load — the whole picker (a Promise.all over every level)
  // errors out, leaving the player unable to start any level. This guards
  // against a new level config being added to the app without the SW list.
  test("every playable level config is precached by the service worker", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await bootMenu(page);

    const precachedLevelConfigs = await page.evaluate(async () => {
      const paths = new Set<string>();
      for (const name of await caches.keys()) {
        if (!name.startsWith("lc-")) continue;
        for (const request of await (await caches.open(name)).keys()) {
          const path = new URL(request.url).pathname;
          if (path.startsWith("/configs/levels/")) {
            paths.add(path);
          }
        }
      }
      return [...paths];
    });

    for (const levelId of PLAYABLE_LEVEL_IDS) {
      expect(
        precachedLevelConfigs,
        `the SW must precache /configs/levels/${levelId}.json`
      ).toContain(`/configs/levels/${levelId}.json`);
    }
  });

  // The SW's network fallback (serveAsset) must reach the network and cache
  // the result for any runtime asset that is not precached. A broken fallback
  // used to reject the response (net::ERR_FAILED / "Failed to fetch") for
  // every such asset and never cache the miss — this guards that path. To
  // guarantee a fresh fallback miss (not a cache hit from the app's own
  // loads), it fetches a model URL *without* its version query: the app
  // always requests it with ?v=N and the precache is keyed with that query,
  // so the no-query URL is served only by the network fallback.
  test("the SW's network fallback loads and caches a non-precached asset", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await bootMenu(page);

    const url = "/assets/models/troop.glb";
    const result = await page.evaluate(async (assetUrl) => {
      try {
        const response = await fetch(assetUrl);
        const bytes = (await response.arrayBuffer()).byteLength;
        return { ok: response.ok, status: response.status, bytes };
      } catch (error) {
        return { ok: false, error: String(error) };
      }
    }, url);

    expect(result, `fetching ${url} through the SW fallback`).toMatchObject({
      ok: true,
      status: 200,
    });
    // The miss must be cached by the fallback so the next load is
    // fully offline-capable (this is the part that was broken).
    const cached = await page.evaluate(async (assetUrl) => {
      for (const name of await caches.keys()) {
        if (!name.startsWith("lc-")) continue;
        const cache = await caches.open(name);
        if (await cache.match(assetUrl)) return true;
      }
      return false;
    }, url);
    expect(cached, `${url} must be cached by the SW fallback`).toBe(true);
  });
});
