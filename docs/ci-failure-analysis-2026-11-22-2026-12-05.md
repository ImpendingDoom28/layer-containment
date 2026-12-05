# CI failure analysis — PRs merged 2026-11-22 → 2026-12-05

A two-week audit of every pull request in the window (14 PRs: #150–#164; there is
no #155) and their 66 commits: 512 check runs in total.

| Conclusion   | Count |
| ------------ | ----- |
| success      | 339   |
| neutral      | 121   |
| skipped      | 32    |
| **failure**  | **11**|
| **cancelled**| **9** |

**TL;DR**

1. Every failure in the last week is the **same flaky test** in the PWA suite —
   `pwa.spec.ts:299` ("a new version mid-run shows a restart banner…") — failing
   on 8 runs across 5 different PRs (#159, #161, #162, #163 ×3, #164), yet passing
   on other commits of the *same* PRs. Root cause: `pwa/playwright.config.ts` does
   **not** apply the SwiftShader launch args or the relaxed time budgets that
   `playwright.config.ts` applies on the GPU-less CI runners, so the WebGL menu/scene
   the PWA tests boot does not reliably become ready in time.
2. The older failures (PR #149–#156, early in the window) were the pre-#153 serial
   `Build, unit, e2e` job hitting its 30-minute timeout and canvas-boot e2e flakes.
   **#153 (`perf(ci): speed up the CI and e2e checks`) already fixed this class**:
   since Nov 26 the `E2E (Playwright)` job has passed on **31/31** runs, and Build /
   Unit tests / Commit messages have passed on **100%** of all runs in the window.

---

## 1. Per-PR results

| PR | Title (short) | Final CI state | Failing runs in window |
| -- | ------------- | -------------- | ---------------------- |
| 164 | feat(enemies): Phantom enemy | ✅ green (after 1 flake) | PWA E2E ×1 (commit 9671c61) |
| 163 | feat(towers): regen ring restyle | ✅ green (after 3 flakes) | PWA E2E ×3 (d0fff4d, 1184166, 300c2d8) |
| 162 | fix(gui): next-wave preview | ✅ green (after 1 flake) | PWA E2E ×1 (b0581b0) |
| 161 | feat(portal): spawn animation | ✅ green (after 1 flake) | PWA E2E ×1 (86e063b) |
| 159 | feat(scene): board flush plane | ✅ green (after 2 flakes) | PWA E2E ×2 (668124a, f64c713) |
| 158 | feat(levels): boss model (closed unmerged) | ✅ green | — |
| 157 | feat(scene): regolith textures | ✅ green | — |
| 156 | feat(stress): stress level route | ✅ green (after 1 failure) | old combined job ×1 (8f7917f) |
| 154 | refactor(tiles): water extraction | ✅ green | — |
| 153 | perf(ci): speed up CI + e2e | ✅ green | — |
| 152 | feat(tiles): water variants | ✅ green (after 2 failures) | old combined job ×2 + cancellations |
| 151 | perf(raycast): single pick surface | ✅ green (after 2 timeouts) | old combined job cancelled ×2 |
| 150 | feat(levels): bridge over water | ✅ green (after 4 timeouts) | old combined job cancelled ×4 |
| 149 | perf(hover): primitive selectors | ✅ green (after 1 timeout) | old combined job cancelled ×1 |

PR #158 was **closed without merging** (superseded design work) — its CI passed; it
is not a CI failure. Every `Build`, `Unit tests`, `Commit messages`, and
`E2E (Playwright)` run in the window succeeded. All failures are in the PWA suite or
the retired combined job.

---

## 2. Failure class A — the PWA e2e flake (current, 8 failures)

### What fails

The same test, every time:

```
[chromium] › tests/e2e/pwa.spec.ts:299:3 › PWA versioned cache and updates ›
a new version mid-run shows a restart banner and reloads on return to the menu
```

Example — run [47526725012](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47526725012)
(PR #164, first commit):

* **Attempt 1** — `page.getByTestId("level-picker-level_1").click()` resolves to the
  button, then Playwright waits for the resulting navigation to finish and **never
  finishes**: `Test timeout of 300000ms exceeded` after the full 300 s test budget.
* **Retry #1** — clicking `Play`, then
  `expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible()` fails with
  `element(s) not found` after only **5000 ms** (Playwright's default expect
  timeout, because the PWA config sets none).

The WebGL scene that the test boots (menu → Play → Deploy screen) simply does not
reach its ready state in time — the exact "stalls at *Preparing graphics…*" symptom
that `playwright.config.ts` describes for these runners.

### Why it's flaky

`pwa/playwright.config.ts` (introduced by #153) runs the PWA suite on the same
GPU-less `ubuntu-latest` runners but **omits** the two CI accommodations the main
config has:

| Setting | `playwright.config.ts` (main e2e) | `pwa/playwright.config.ts` |
| ------- | --------------------------------- | -------------------------- |
| Launch args (CI) | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | **none** |
| Test timeout (CI) | 300 000 ms | Playwright default (30 s), per-test `setTimeout` up to 300 s |
| Expect timeout (CI) | 60 000 ms | **default 5 000 ms** |
| Retries (CI) | 2 | 1 |

The main config's own comment states why: on software-rendering hosts "the default
hardware WebGL context never resolves, so the app stalls at *Preparing graphics…* and
every canvas-gated test fails — CI's ubuntu-latest runners are one of these, so CI
always renders in software."

The PWA tests are canvas-gated too: `bootMenu()` (pwa.spec.ts:133) waits for the
`Play` button, and the failing test then boots the Deploy screen. Without the
SwiftShader flags the browser may still pick a (slow or broken) software path
non-deterministically, and even when it works, the 5 s expect timeout is far below
what a software-GL boot needs. Whether a given run is fast enough is a function of
runner load — hence the flake pattern:

* PR #159: PWA **passed** on commits 10af077, e76d5e0 and **failed** on 668124a, f64c713
* PR #161: passed on 4 commits, **failed** on 86e063b
* PR #164: **failed** on 9671c61 (first commit), passed on 88e053a (final commit)

~8 failures vs ~24 green PWA runs of the same tests. The test itself
(a 300 s budget, a 5 s-delayed "deploy", an update window timed to land ~16 s in,
a mid-run state, an Escape → menu → reload) is legitimately timing-sensitive, so a
slow boot eats its budget.

### Fix (the one that removes this class)

1. **Mirror the CI renderer + time budgets in `pwa/playwright.config.ts`**: when
   `process.env.CI` (or `PLAYWRIGHT_SWIFTSHADER=1`), launch Chromium with the same
   `SWIFTSHADER_ARGS` and set `timeout: 300_000` / `expect: { timeout: 60_000 }`
   exactly as `playwright.config.ts` does. To keep the two configs from drifting
   again, extract a small shared module (e.g. `tests/e2e/ci-options.ts`) exporting
   `useSwiftShader`, `SWIFTSHADER_ARGS`, and the CI time budgets, and import it in
   both configs.
2. **De-flake the assertion**: in `pwa.spec.ts:318` replace the bare
   `toBeVisible()` (5 s) with an explicit generous timeout (e.g. `timeout: 60_000`),
   or wait for the "Preparing graphics" overlay to disappear (the same readiness
   signal `tests/e2e/fixtures/navigation.ts` already uses) before asserting the
   Deploy heading.
3. **Job timeout headroom**: one flaky attempt costs up to 300 s × (1 + 1 retry);
   the whole suite took 8.1 min in the failing runs. The PWA job's
   `timeout-minutes: 15` is fine today but has no headroom as the suite grows —
   raise it to 20–25.

---

## 3. Failure class B — pre-#153 serial job (historical, 3 failures + 8 cancellations)

Before #153, CI ran a single serial `Build, unit, e2e` job with a 30-minute budget.

* **Cancellations** (PR #149 ×1, #150 ×4, #151 ×2, #152 ×1): the job was cancelled
  by its `timeout-minutes` — the current `ci.yml` comment records that "the last few
  master runs were cancelled by the timeout".
* **Failures**:
  * PR #152 (runs [45442001252](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45442001252),
    [45453073310](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45453073310)):
    6–7 e2e tests failed — `controlsIntro` (clicks on "Got it" / "Play" time out at
    30 s, "How to play" never hides), `i18n`, and 3 `smoke` tests (HUD / settings /
    Escape menu not visible). All of them are canvas-boot-gated: the scene did not
    become ready within the 30 s test budget on the SwiftShader runner.
  * PR #156 (run [45724967545](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45724967545)):
    1 e2e test, `expect(locator).toBeVisible() failed` — same class.

**Note on log noise**: these logs are full of
`[R3F] Error while unmounting root; teardown may be incomplete: TypeError: Cannot
read properties of null (reading 'cancelAnimationFrame')` and
`Failed to initialize level "level_main". Error: load failed`. **These are not the
cause** — they come from *passing* unit tests (`LevelSystem.test.tsx` deliberately
simulates a level load failure; the R3F warning is its teardown noise). Easy to
mistake for the real error when scanning the logs.

**Status: fixed by #153.** It split CI into parallel `Build` / `Unit tests` /
`E2E` / `PWA` jobs, serves the prebuilt `dist/` via `vite preview` instead of dev-server
transforms, caches the Playwright browsers, verifies the artifact layout (fail fast
instead of a 120 s webServer timeout), and raised the e2e budget to 45 min. Since
Nov 26: E2E 31/31 green, everything else 100%.

---

## 4. Non-failures worth knowing

* **CodeRabbit "cancelled" on PR #152** — the review bot cancels its own check when
  a commit is superseded; not a problem.
* **CodeRabbit "neutral"** on several PRs — informational state (e.g. no reviewable
  changes on that commit), not a failure.
* The 9 "cancelled" e2e runs are all class-B timeouts/superseded, not infra failures.

---

## 5. Prevention checklist

Priority order; items 1–2 remove the only failure class still occurring.

1. **`pwa/playwright.config.ts`: apply the SwiftShader launch args + 300 s test /
   60 s expect budgets on CI**, shared with `playwright.config.ts` via a common
   module so they cannot drift apart. *(fixes the 8/11 failures)*
2. **`pwa.spec.ts:299`:** give the "Deploy" visibility check an explicit timeout
   (≥ 60 s) or gate on the "Preparing graphics" overlay clearing, and raise the PWA
   job's `timeout-minutes` from 15 to ~20–25 for headroom.
3. **Guard against config regression**: add a small vitest that loads both
   Playwright configs with `CI=1` and asserts the SwiftShader args and budgets are
   present — a future config edit that drops them would fail unit tests, not 5 PRs.
4. **Keep the #153 invariants** (already in place): parallel jobs with generous
   `timeout-minutes`, preview-served `dist/` artifact, browser cache, `Verify dist`
   fail-fast step, `forbidOnly` in CI. Any new long serial job should carry a
   timeout with at least ~30% headroom over the observed worst run.
5. **Flake handling**: keep `retries: 1` on the PWA suite; optionally add an
   automatic re-run of failed jobs on PRs (so a single flake never blocks a merge),
   and track flake frequency per test to decide when a test needs structural
   rework instead of a bigger timeout.
6. **Log hygiene (optional)**: the passing `LevelSystem` unit test emits
   `Failed to initialize level "level_main"` and R3F teardown errors that read like
   production failures. Silencing that test's console output (or prefixing the
   message, e.g. `[test] expected failure:`) would stop the next reader from
   chasing a red herring.

---

## Appendix — failed runs

| PR | Commit | Run | Job | Date (UTC) |
| -- | ------ | --- | --- | ---------- |
| 164 | 9671c61 | [47526725012](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47526725012) | PWA E2E | 2026-12-05 13:45 |
| 163 | 300c2d8 | [47515420032](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47515420032) | PWA E2E | 2026-12-05 11:37 |
| 163 | 1184166 | [47499516072](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47499516072) | PWA E2E | 2026-12-05 08:31 |
| 163 | d0fff4d | [47457482724](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47457482724) | PWA E2E | 2026-12-05 00:52 |
| 162 | b0581b0 | [47446856055](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47446856055) | PWA E2E | 2026-12-04 23:27 |
| 161 | 86e063b | [47432547659](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47432547659) | PWA E2E | 2026-12-04 21:51 |
| 159 | f64c713 | [47359678973](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47359678973) | PWA E2E | 2026-12-04 15:30 |
| 159 | 668124a | [46696343076](https://github.com/ImpendingDoom28/layer-containment/actions/runs/46696343076) | PWA E2E | 2026-12-01 16:52 |
| 156 | 8f7917f | [45724967545](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45724967545) | Build, unit, e2e | 2026-11-25 23:55 |
| 152 | c694c22 | [45453073310](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45453073310) | Build, unit, e2e | 2026-11-24 19:55 |
| 152 | 0a9e799 | [45442001252](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45442001252) | Build, unit, e2e | 2026-11-24 16:51 |

Cancelled (class B): PR #152 [45402676447](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45402676447),
PR #151 [45360774716](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45360774716), [45398705703](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45398705703),
PR #150 [45089762912](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45089762912), [45093932509](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45093932509), [45094058825](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45094058825), [45171098218](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45171098218),
PR #149 [44538867496](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44538867496).
