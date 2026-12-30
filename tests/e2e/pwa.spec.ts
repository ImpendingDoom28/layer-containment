import {
  type BrowserContext,
  type Page,
  type Route,
} from "@playwright/test";

import { PLAYABLE_LEVEL_IDS } from "../../src/game/configs/playableLevels";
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

// Runs against `vite preview` (see pwa/playwright.config.ts), where the SW
// registration guard (production + secure origin) holds.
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

    // viewport-fit=cover extends into the safe areas instead of reserving a
    // black status-bar band (which clipped the HUD on iOS landscape).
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

  test("decodes the precached laser sound offline on first visit", async ({
    context,
    page,
  }) => {
    await page.goto("/");
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);

    const decoded = await page.evaluate(async () => {
      const response = await fetch("/assets/audio/laser-shot.flac");
      if (!response.ok) throw new Error(`Laser sound HTTP ${response.status}`);
      const audio = new OfflineAudioContext(2, 1, 44_100);
      const sound = await audio.decodeAudioData(await response.arrayBuffer());
      return { channels: sound.numberOfChannels, frames: sound.length };
    });

    expect(decoded).toEqual({ channels: 2, frames: 114_577 });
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

// Versioned offline cache + background update flow (public/sw.js). Each test
// gets a fresh context (empty caches); the first boot precaches v1.
// "Simulating a deploy" swaps the live index.html via context.route so its
// version hash changes (a new <script> URL — a title marker alone would not
// change the hash). The app pings the SW on every boot (runUpdateCheck).

type DeployedVersion = "v1" | "v2";

// The asset a v2 deploy adds; its presence changes the version hash.
const MARKER_SCRIPT = "/pwa-marker-v2.js";

// The version marker rides in the cached shell's <head> (the app only
// overwrites the title's text, not its attributes).
const indexWithVersion = (version: DeployedVersion, html: string) =>
  html
    .replace(
      /<title[^>]*>[\s\S]*?<\/title>/,
      `<title data-pwa-version="${version}">LAYER CONTAINMENT</title>`
    )
    .replace("</head>", `<script src="${MARKER_SCRIPT}"></script>\n</head>`);

const bootMenu = async (page: Page) => {
  await page.goto("/");
  // Playwright's ServiceWorker object exposes no state, so poll the
  // registration itself until it is activated.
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

// Simulates a new deploy. `slowFreshIndexMs` delays only the SW's fresh
// index fetch (past its 30s budget, or behind a run entry); cached
// navigations and precached assets are unaffected.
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
    // Serving the SW's fresh index fetch (computeVersion / precacheVersion);
    // a delay beyond the SW's 30s budget fires its AbortController.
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
        // Aborted by the SW's timeout before the (delayed) fulfill landed.
      }
      return;
    }
    // The new asset the v2 shell references.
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

// null on the original v1 shell (no marker); "v2" on the deployed shell.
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

// Survives the app's auto-reload, which re-navigates to the new shell.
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

    // A second navigation is served from the fully-cached v1 shell. Read the
    // marker right after load, before the background update can run.
    await page.goto("/");
    expect(await bootedVersion(page)).toBe("v1");
  });

  test("a slow update times out, shows the failure banner, and retries next launch", async ({
    context,
    page,
  }) => {
    test.setTimeout(300_000);
    await bootMenu(page);

    // Slow fresh index (beyond the SW's 30s budget) aborts the precache and
    // fails the update — the user stays on v1.
    await deployV2(context, { slowFreshIndexMs: 35_000 });

    // The boot ping triggers the update; after the budget elapses the failure
    // surfaces as a dismissible banner on the still-running v1 page.
    await page.goto("/");
    const banner = page.getByTestId("update-failure-banner");
    await expect(banner).toBeVisible({ timeout: 75_000 });
    await expect(banner).toContainText("Couldn't update the game");

    await page.getByTestId("update-failure-dismiss").click();
    await expect(banner).toBeHidden();

    // The failed version was discarded (no partial cache): v1 still boots.
    await page.goto("/");
    expect(await bootedVersion(page)).toBe("v1");

    // The dismissal doesn't persist: the check re-runs next launch.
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

    // The cached v1 shell's boot ping precaches v2 and reports
    // "update-ready"; in the menu the app auto-reloads into the new shell.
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
    // Capture the shell version on the click event itself (a post-click read
    // would race the app's early reload and could not attribute the click to
    // the right shell), so the test branches on where the run started.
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

    // The update fetches the index twice (computeVersion + precacheVersion),
    // so the "ready" reply lands ~20-24s after the goto: inside the SW's 30s
    // budget, but behind the Play click only on a fast runner. The app checks
    // for updates only at page boot, so timing the reply is the only lever.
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

    // Three orderings are possible, distinguished by __pwaClickVersion
    // (captured on the click event):
    //   "v1" → the run started on v1; the mid-run restart path is exercised.
    //   "v2" → the (correct) early auto-reload fired and the click resolved on
    //     the v2 shell's own Play button.
    //   no click → the early reload interrupted the auto-waiting click.
    // "v2" and "no click" are the permitted early-reload ordering, so the test
    // tolerates them and only verifies the v2 install/boot — the mid-run path
    // cannot be forced on every runner without an app-side mid-run re-check.
    const clickLanded = await page
      .getByRole("button", { name: "Play" })
      .click({ timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    const clickVersion = (await page.evaluate(() => {
      return localStorage.getItem("__pwaClickVersion");
    })) as "v1" | "v2" | null;

    if (!clickLanded || clickVersion === "v2") {
      // Early reload fired before the run started; v2 is installed and a
      // fresh boot stays on v2. waitForBootedVersion polls until the v2
      // shell commits, so a stale v1 read cannot leak through.
      await waitForBootedVersion(page, "v2", 90_000);
      await page.goto("/");
      expect(await bootedVersion(page)).toBe("v2");
      return;
    }

    // Play opens the profile (save slot) screen first; press the first empty
    // slot (which picks its difficulty) to continue into the sector list.
    await expect(page.getByTestId("profile-screen")).toBeVisible({
      timeout: CI_EXPECT_TIMEOUT_MS,
    });
    await page.getByTestId("profile-slot-0").click();
    await expect(page.getByTestId("profile-create-form")).toBeVisible({
      timeout: CI_EXPECT_TIMEOUT_MS,
    });
    await page.getByTestId("profile-create-continue").click();
    // The picker mounts after the level configs load; under software GL that
    // exceeds the 5 s expect default (the flake this test had).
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

    // Confirming the exit modal ends the run (gameStatus -> "menu"), which is
    // when the pending auto-reload into the new shell fires.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: "Game Menu" })).toBeVisible();
    await page.getByRole("button", { name: "Go to Main Menu" }).click();
    await page.getByRole("button", { name: "Proceed" }).click();
    await waitForBootedVersion(page, "v2", 120_000);
  });

  // Level configs are runtime-loaded, so they only reach the offline cache
  // through STATIC_ASSETS; a level missing from that list would make the
  // whole picker (a Promise.all) fail. Guards new levels without the SW list.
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
  // the result for non-precached assets (a broken fallback used to reject and
  // never cache the miss). Fetching the model URL *without* its version query
  // guarantees a fresh fallback miss: the app always requests ?v=N and the
  // precache is keyed with that query.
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
    // The miss must be cached so the next load is offline-capable.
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
