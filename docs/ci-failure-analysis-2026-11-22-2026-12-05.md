# CI failure analysis — 2026-11-22 → 2026-12-05 (UTC)

A two-week audit of the pull requests merged in the window and their CI runs.

> **Status (PR #165).** The prevention checklist below is implemented in this
> PR for items **1, 2, 3 and 5** — the shared `tests/e2e/ciOptions.ts` module
> (SwiftShader args + budgets) imported by *both* Playwright configs, the
> `GamePage.tsx` update-reload guard (gated on the active menu view, not just
> `gameStatus`), the `pwa.spec.ts` timeout hardening, the PWA job
> `timeout-minutes` 15→20, and the `tests/ciOptions.test.ts` config-drift guard.
> Items **4** (make the PWA job a *required* check) and **8** (log hygiene) are
> repo settings / nice-to-haves, not code in this PR.

**Population.** 14 merged PRs: #148–#154, #156, #157, #159, #161–#164 (there is no
#155 or #160) — 62 commits, 462 check runs in total. PR #158 (boss model) was
**closed without merging** and is excluded from all counts (its CI was green anyway).
PR #149 merged inside the window but has **zero in-window runs** — all of its CI
activity (including its one cancellation) happened on Nov 19, before the window, so
it is tracked below as historical context only.

**Window filter.** In-window = check run started ≥ `2026-11-22T00:00:00Z` and
strictly before `2026-12-06T00:00:00Z` (the exclusive upper bound keeps the audit
inside the two weeks even if later runs land on these commits). Of the 462 runs,
**435** are in-window (no run started after Dec 6, so the upper bound is
currently a no-op):

| Conclusion   | In-window |
| ------------ | --------- |
| success      | 286       |
| neutral      | 105       |
| skipped      | 24        |
| **failure**  | **11**    |
| **cancelled**| **9**     |

(The remaining 27 runs belong to #148/#149 pre-window history.) Counts cover the
runs GitHub recorded for each PR's commits; a few force-pushed-out intermediate
commits leave superseded runs behind (e.g. #159's rewritten commit `7ca3a89` had a
superseded `Commit messages` failure — a red herring, not part of the failure
classes below).

**TL;DR**

1. Every PWA-suite failure in the window (8 runs, 5 PRs: #159 ×2, #161, #162,
   #163 ×3, #164) is the **same test** — `pwa.spec.ts:299` ("a new version mid-run
   shows a restart banner and reloads on return to the menu") — with the main
   `E2E` job green on every one of the 8 failing commits, and passing PWA runs on
   other commits of #159, #161 and #164 (not on #162 or #163). Two independent
   causes compound:
   * **Config drift**: `pwa/playwright.config.ts` does **not** apply the SwiftShader
     launch args or the relaxed time budgets that `playwright.config.ts` applies on
     the GPU-less CI runners, so the WebGL scene the PWA tests boot is slow and
     timing-sensitive.
   * **An app-side ordering the code can produce** (verified in `GamePage.tsx:131–139`):
     the update auto-reload fires when `updateStatus === "ready" &&
     gameStatus === "menu"`, but `gameStatus === "menu"` also covers the
     **Deploy / level-picker screen** (Play opens the picker without starting a
     run) *and* the plain main menu before `Play` is clicked at all. The test's
     update is timed to become "ready" ~16 s after deploy; on a slow runner the
     picker is still open — or the update lands on the plain menu before the
     click even resolves — `GamePage` reloads, and the test's assertions then
     fail (the `Deploy` heading never appears, or the mid-run banner never comes).
     This ordering is inferred from the code, not from a captured trace (see
     class A, cause 2) — but **config changes alone cannot fix an ordering
     race**, so an app-side guard (narrowing the race to the plain-menu case)
     *and* a test that tolerates the early-reload ordering are needed together.
2. The older failures (3 runs, #152 ×2, #156) were the pre-#153 serial
   `Build, unit, e2e` job hitting its 30-minute timeout and canvas-boot e2e flakes.
   **#153 (`perf(ci): speed up the CI and e2e checks`) already fixed this class**:
   since Nov 26 the `E2E (Playwright)` job has passed on **31/31** runs, and
   `Build` / `Unit tests` / `Commit messages` have passed on **100%** of their
   in-window runs.
3. The 9 in-window cancellations are **8 timeout cancellations** of the retired
   serial job plus **1 CodeRabbit self-cancellation** (the bot cancels its own
   check when a commit is superseded) — no infra failures.
4. The PWA job is **not a required check** (master has no branch protection), so
   the flakes never blocked a merge: #159, #161, #162 and #163 were merged with a
   **red PWA E2E** on their final commit. That is cheap to change and closes the
   loop on this failure class.

---

## 1. Per-PR results

| PR  | Title (short)                    | Commits | Runs in window | CI outcome in window |
| --- | -------------------------------- | ------- | -------------- | -------------------- |
| 164 | feat(enemies): Phantom enemy     | 2       | 22             | PWA flake ×1 (9671c61); final commit (88e053a) green |
| 163 | feat(towers): regen ring restyle | 3       | 33             | PWA flake ×3 — every commit (d0fff4d, 1184166, 300c2d8); merged with PWA red |
| 162 | fix(gui): next-wave preview      | 1       | 11             | PWA flake ×1 — the only commit (b0581b0); merged with PWA red |
| 161 | feat(portal): spawn animation    | 5       | 55             | PWA flake ×1 (86e063b, the final commit); merged with PWA red |
| 159 | feat(scene): board flush plane   | 5       | 44             | PWA flake ×2 (668124a, f64c713 — the final commit); merged with PWA red |
| 157 | feat(scene): regolith textures   | 1       | 11             | ✅ green |
| 156 | feat(stress): stress level route | 9       | 95             | old combined job failure ×1 (8f7917f); green after |
| 154 | refactor(tiles): water extraction | 2      | 9              | ✅ green |
| 153 | perf(ci): speed up CI + e2e      | 7       | 11             | ✅ green (introduced the parallel jobs) |
| 152 | feat(tiles): water variants      | 14      | 72             | old combined job failure ×2 (0a9e799, c694c22); e2e timeout cancellation ×1 (9b2505c); CodeRabbit cancellation ×1 |
| 151 | perf(raycast): single pick surface | 3     | 27             | old combined job timeout cancellations ×2 (b94afa7, 07672f7) |
| 150 | feat(levels): bridge over water  | 4       | 36             | old combined job timeout cancellations ×4 |
| 149 | perf(hover): primitive selectors | 3       | 0              | no in-window runs; 1 timeout cancellation on Nov 19 (pre-window, historical) |
| 148 | feat(path): worn-stone surface   | 3       | 9              | 1 e2e timeout cancellation (8349fbf, Nov 22); 1 pre-window failure on Nov 19 (historical) |

Every in-window `Build`, `Unit tests`, `Commit messages`, and `E2E (Playwright)`
run succeeded (31/31 each; Commit messages 50/50). All 11 in-window failures are in
the PWA suite (8) or the retired combined job (3). #158 (closed unmerged) is
excluded: its CI was green and it never reached `master`.

---

## 2. Failure class A — the PWA e2e flake (current, 8 failures)

### What fails

The same test, every time:

```
[chromium] › tests/e2e/pwa.spec.ts:299:3 › PWA versioned cache and updates ›
a new version mid-run shows a restart banner and reloads on return to the menu
```

Example — run [47526725012](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47526725012)
(PR #164, commit 9671c61):

* **Attempt 1** — `page.getByTestId("level-picker-level_1").click()` resolves to the
  button, then Playwright waits for the resulting navigation to finish and **never
  finishes**: `Test timeout of 300000ms exceeded` after the full 300 s test budget.
* **Retry #1** — clicking `Play`, then
  `expect(page.getByRole("heading", { name: "Deploy" })).toBeVisible()` fails with
  `element(s) not found` after only **5000 ms** (Playwright's default expect
  timeout, because the PWA config sets none).

The pattern is **consistent with a job-level flake** — on all 8 failing commits
the main `E2E (Playwright)` job passed on the *same* commit, and in three of the
five PRs (#159, #161, #164) other commits of the same PR passed the PWA suite.
A green main-E2E job is not proof that the PWA test had no regression (the two
jobs run the same canvas-gated app but different test files and configs), and
#162 (single commit) and #163 (PWA failed on all three of its commits) have **no
later-passing PWA commit at all** — for those two PRs the flake-vs-regression
judgment rests solely on the cause analysis below. No CI run captured the
update-ready event and the reload, so the flake remains **suspected, not
proven**; the fix does not depend on it being the sole cause (see item 2 below).

### Why it's flaky — two independent causes

**Cause 1 — config drift.** `pwa/playwright.config.ts` (introduced by #153) runs
the PWA suite on the same GPU-less `ubuntu-latest` runners but **omits** the two CI
accommodations the main config has:

| Setting | `playwright.config.ts` (main e2e) | `pwa/playwright.config.ts` |
| ------- | --------------------------------- | -------------------------- |
| Launch args (CI) | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | **none** |
| Test timeout (CI) | 300 000 ms | Playwright default (30 s), per-test `setTimeout` up to 300 s |
| Expect timeout (CI) | 60 000 ms | **default 5 000 ms** |
| Retries (CI) | 2 | 1 |

The main config's own comment states why: on software-rendering hosts "the default
hardware WebGL context never resolves, so the app stalls at *Preparing graphics…*
and every canvas-gated test fails — CI's ubuntu-latest runners are one of these, so
CI always renders in software."

The PWA tests are canvas-gated too: `bootMenu()` (pwa.spec.ts:133) waits for the
`Play` button, and the failing test then boots the Deploy screen. Without the
SwiftShader flags the browser may still pick a (slow or broken) software path
non-deterministically, and even when it works, the 5 s expect timeout is far below
what a software-GL boot needs (~20 s per canvas). Whether a given run is fast enough
is a function of runner load — hence the flake pattern: 8 PWA failures vs 16 green
PWA runs of the same tests in the window (24 PWA job runs total, 0 cancellations).

**Cause 2 — an app-side race the code can produce: the update can become
"ready" before the run starts.** The test
(`pwa.spec.ts:299–318`) works like this: boot the menu, deploy v2 with
`deployV2(context, { slowFreshIndexMs: 5_000 })` — the service worker fetches the
index twice (computeVersion + precacheVersion), so the update becomes "ready"
**~16 s after the deploy** — then click `Play` (which opens the level picker /
**Deploy** screen, but does **not** start a run), and assert the `Deploy` heading
is visible.

The test's own comment assumes the 16 s update window lands "after the run has
started (a mid-run update must not auto-reload — it waits for the menu)". But the
app's guard is coarser than that assumption. `GamePage.tsx:131–139`:

```tsx
// A fully-cached new version (the background update finished) reloads the
// page into it as soon as the player is back in the main menu — never
// mid-run, so a run in progress is never lost to an update.
useEffect(() => {
  if (updateStatus === "ready" && gameStatus === "menu") {
    window.location.reload();
  }
}, [updateStatus, gameStatus]);
```

`gameStatus === "menu"` is not "in the main menu" — it is **every state before the
run starts** (`GameStatus = "menu" | "playing" | "paused" | "gameMenu" |
"gameOver" | "won"`, `src/core/types/game.ts`). `GamePage.tsx:195` derives
`isMenu = gameStatus === "menu"` and uses it to render *both* the main-menu scene
*and* the level-picker / Deploy HUD (`HUDMainMenu` with its
`levelPicker`/`settings`/`almanac` sub-views from `useMenuState`). So when the
player presses `Play`, the game is still `gameStatus === "menu"` — and if the
update becomes "ready" before the player picks a level, `GamePage` **auto-reloads
and closes the picker**. The test's `Deploy` assertion then finds nothing.

On a fast runner the menu boot + `goto` + `Play` click finishes inside the 16 s
window and the run starts before the update lands (the test passes as written); on
a slow software-GL runner the window elapses while the picker is still open — or
even before `Play` is clicked, while the plain main menu is still up — and the
reload wins. The plain-menu case matters: the guard in item 2 only suppresses the
reload once the player is *in* a menu sub-view (the picker / settings / almanac)
or the run is starting; an update that becomes "ready" **before** `Play` is ever
clicked fires on the plain main menu, reloads into v2 there, and the update is
consumed — the reload interrupts the test's still-pending `Play` click, so no
run ever starts on v1 and there is no pending update to banner when the test
reaches its mid-run assertion. The guard therefore *narrows* the race (picker /
run-start no longer lose a run to an update) but does not *eliminate* it; the
test tolerates the early-reload ordering by branching on the Play click's
outcome (see item 3).
**No CI trace has captured the update-ready event and the reload itself** — the
captured retry only shows the 5 s `Deploy`-heading timeout, which
is consistent with *both* the slow boot (a software-GL canvas takes ~20 s, far
past the 5 s expect budget) and a reload that closed the picker (the heading
would then never appear at all). The race is therefore the *suspected* second
cause, established by code reading rather than by a recorded failure sequence;
the config-drift explanation stands on its own for the retry excerpt. The fix
does not depend on the race being the sole cause, but it does depend on the guard
in item 2 *narrowing* it to the plain-menu case the test now tolerates (item 3) —
the guard alone does not remove the failure class, because an update that lands
before `Play` is clicked is still a legitimate auto-reload the guard must permit.

### Fix

All four are implemented in this PR (status in **bold**).

1. **Mirror the CI renderer + time budgets in `pwa/playwright.config.ts`** (fixes
   cause 1): **done.** A shared `tests/e2e/ciOptions.ts` module now exports
   `useSwiftShader`, `SWIFTSHADER_ARGS`, and the CI time budgets
   (`CI_TEST_TIMEOUT_MS` / `CI_EXPECT_TIMEOUT_MS`), and **both**
   `playwright.config.ts` and `pwa/playwright.config.ts` import it — so the two
   configs apply the same SwiftShader args and `300_000` / `60_000` budgets on
   CI today. The shared module makes a future regression cheaper to miss in one
   place, but it does not *prevent* the two configs from drifting: a later edit
   can still change one config's spread or drop the import. What the drift
   guard in item 5 does is **detect** that drift — a red unit job on the PR that
   introduces it — not prevent it structurally.
2. **Guard the app-side race** (narrows cause 2 — the one the config changes cannot
   touch): **done.** `useGameStore` now holds `showSettings` / `showAlmanac` /
   `showLevelPicker` (previously two local `useState`s in `useMenuState`), and
   `GamePage.tsx`'s auto-reload effect requires the plain main-menu view —
   `gameStatus === "menu" && !showSettings && !showAlmanac && !showLevelPicker &&
   !session.isRunStarting` — before reloading. An update that lands in the
   picker / settings / almanac (or while a run is starting) simply waits: the run
   starts, the existing "New version ready" restart banner (`HUDUpdateNotice`,
   shown for `gameStatus !== "menu"`) appears mid-run, and the reload still
   happens on the return to the true main menu. This **narrows** the race to the
   plain-main-menu case — an update that becomes ready *before* `Play` is clicked
   is a legitimate reload the guard must permit, so it does not *eliminate*
   cause 2; item 3 makes the test tolerant of that ordering. The "never mid-run"
   comment becomes true for the picker too, and no run can ever be lost to an
   update.
3. **De-flake and de-race the test** (hardening): **done.** `pwa.spec.ts:318` now
   gives the `Deploy` heading an explicit `timeout: CI_EXPECT_TIMEOUT_MS` (60 s)
   instead of the 5 s default it flaked on, and the test now branches on the `Play`
   click's *outcome* (not on a shell-version read, which could race the reload):
   a **resolved** click means the run started on v1 (update not yet ready), so the
   mid-run restart path runs; a **rejected** click means the early reload
   interrupted it, so the test waits for the v2 shell to commit and verifies the
   v2 boot plus a stable fresh boot. A wrong reload that would close the v1
   picker can only land after the click resolves, so it is caught by the mid-run
   path's own assertions rather than conflated with the permitted early reload.
   On a runner that always takes the early-reload branch, the mid-run banner is
   not exercised — inherent to the app checking for updates only at page boot, so
   no test-side timing can force the mid-run path on every runner (see item 7).
   (The reorder-`deployV2` alternative was not adopted: there is no in-session
   update check to trigger after the run starts.)
4. **Job timeout headroom**: **done.** The PWA job's `timeout-minutes` is raised
   from 15 to 20 in `ci.yml`.

Note the scope: item 1 reduces how often a slow boot reaches the race window; items
2+3 together remove the failure class (item 2 narrows the race to the plain-menu
case, item 3 makes the test tolerant of it). Item 1 alone does not remove it, and
item 2 alone does not either — the plain-menu reload is correct app behavior.

---

## 3. Failure class B — pre-#153 serial job (historical, 3 failures + 8 timeout cancellations)

Before #153, CI ran a single serial `Build, unit, e2e` job with a 30-minute budget.

* **Cancellations — 8 e2e timeout cancellations** (PR #148 ×1, #150 ×4, #151 ×2,
  #152 ×1): each ran for exactly ~30 minutes (verified: start → end durations are
  30:00–30:18) and was killed by the job's `timeout-minutes` — the current `ci.yml`
  comment records that "the last few master runs were cancelled by the timeout".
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

**Out-of-window history (excluded from the in-window counts above):** PR #149's
cancellation (commit 464377e, run
[44538867496](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44538867496))
started **2026-11-19**, before the window, and PR #148 had one pre-window failure
(commit 66b8154, run
[44431112344](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44431112344),
2026-11-19) — both from the same serial-job era, listed here only as context.

**Status: fixed by #153.** It split CI into parallel `Build` / `Unit tests` /
`E2E` / `PWA` jobs, serves the prebuilt `dist/` via `vite preview` instead of
dev-server transforms, caches the Playwright browsers, verifies the artifact layout
(fail fast instead of a 120 s webServer timeout), and raised the e2e budget to
45 min. Since Nov 26: E2E 31/31 green, everything else 100%.

---

## 4. Non-failures worth knowing

* **CodeRabbit "cancelled" on PR #152** (commit 0a9e799, Nov 24) — the review bot
  cancels its own check when a commit is superseded; **not** an e2e cancellation
  and not a problem. Kept separate from the 8 e2e timeout cancellations above.
* **CodeRabbit "neutral"** on several PRs — informational state (e.g. no reviewable
  changes on that commit), not a failure.
* **PWA E2E is not a required check** — `master` has no branch protection at all,
  so #159, #161, #162 and #163 merged with a red PWA E2E on their final commit.
  The flake never blocked a merge; it only burned ~9 minutes of runner time per
  flake and left a misleading red check on the merged PR.

---

## 5. Prevention checklist

Priority order; items 1–3 remove the only failure class still occurring. Items
**1, 2, 3 and 5 are implemented in this PR.**

1. **`pwa/playwright.config.ts`: apply the SwiftShader launch args + 300 s test /
   60 s expect budgets on CI**, shared with `playwright.config.ts` via a common
   module (the item-5 unit test *detects* a future drift — it does not prevent
   it structurally). *(removes the slow-boot component of the 8 PWA failures —
   not the whole class)* — **done** (`tests/e2e/ciOptions.ts`, imported by both
   configs).
2. **`GamePage.tsx` update-reload guard:** require the plain main-menu *view* to
   be active — not just `gameStatus === "menu"`, which also covers the level
   picker / settings / almanac sub-views — before auto-reloading, so an update
   that lands while the player is in one of them waits instead of closing it.
   *(narrows the update-before-run race that no config change can fix — it does
   not remove the plain-main-menu case, where an early reload is correct
   behavior; the item-3 test change is what makes the suite tolerant of it)*
   — **done.** The guard reads the three sub-view flags from `useGameStore`
   (`showSettings` / `showAlmanac` / `showLevelPicker`), *not* from
   `useMenuState()`: that hook used to keep `showLevelPicker` (and
   `showAlmanac`) in local React `useState`, so a second call in `GamePage`
   could not see a picker opened by `HUDMainMenu`'s own instance — the guard
   only works because the picker state now lives in the shared store that both
   components read from. The guard also excludes `session.isRunStarting`.
3. **`pwa.spec.ts:299`:** give the "Deploy" visibility check an explicit timeout
   (≥ 60 s) or gate on the "Preparing graphics" overlay clearing, and make the
   test tolerant of the early-reload ordering. Raise the PWA job's
   `timeout-minutes` from 15 to ~20–25 for headroom. — **done** (explicit 60 s
   timeout; job raised to 20). The test now delays the update with
   `slowFreshIndexMs` (kept inside the SW's 30 s budget) and branches on the
   `Play` click's outcome: if the early reload fires first (the update becomes
   ready before the click resolves, on a slow runner), the shell is already v2
   and the test verifies the v2 boot + plain menu instead of the mid-run banner.
   (A "deploy after the run starts" reorder is not possible without an app
   change: the app runs its update check only once, at page boot, and removes
   its reply listener after that check settles — the test cannot trigger a
   check after the run starts.)
4. **Gate merges on the PWA job:** make `PWA E2E (Playwright)` a *required* status
   check on `master`, so a flaky or genuinely broken PWA run cannot merge
   silently — #159–#163 merged with PWA red because nothing required it.
   Automatic re-runs of failed jobs are only a flake-recovery measure: they do
   not stop a merge while a check is pending or red, so they are **not** an
   alternative to the required-check gate. *(repo setting, not a code change —
   still open)*
5. **Guard against config regression**: add a small vitest that loads both
   Playwright configs with `CI=1` and asserts the SwiftShader args and budgets are
   present — a future config edit that drops them would fail unit tests, not 5 PRs.
   — **done** (`tests/ciOptions.test.ts`, picked up by the vitest `include` in
   `vite.config.ts`).
6. **Keep the #153 invariants** (already in place): parallel jobs with generous
   `timeout-minutes`, preview-served `dist/` artifact, browser cache, `Verify dist`
   fail-fast step, `forbidOnly` in CI. Any new long serial job should carry a
   timeout with at least ~30% headroom over the observed worst run.
7. **Flake tracking**: keep `retries: 1` on the PWA suite; track flake frequency
   per test to decide when a test needs structural rework instead of a bigger
   timeout.
8. **Log hygiene (optional)**: the passing `LevelSystem` unit test emits
   `Failed to initialize level "level_main"` and R3F teardown errors that read
   like production failures. Silencing that test's console output (or prefixing
   the message, e.g. `[test] expected failure:`) would stop the next reader from
   chasing a red herring.

---

## Appendix — failed and cancelled runs

In-window failures:

| PR  | Commit  | Run | Job | Date (UTC) |
| --- | ------- | --- | --- | ---------- |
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

In-window cancellations — 8 e2e timeout cancellations (each ran ~30 min, killed by
the serial job's `timeout-minutes`):

* PR #148 — commit 8349fbf, run [45080839168](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45080839168), 2026-11-22 23:00
* PR #150 — commits e2c85e2 / 4044a85 / d1d3091 / f29fd67, runs [45089762912](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45089762912), [45093932509](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45093932509), [45094058825](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45094058825), [45171098218](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45171098218), 2026-11-23
* PR #151 — commits b94afa7 / 07672f7, runs [45360774716](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45360774716), [45398705703](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45398705703), 2026-11-24
* PR #152 — commit 9b2505c, run [45402676447](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45402676447), 2026-11-24

Plus 1 CodeRabbit self-cancellation (separate from the e2e count): PR #152, commit
0a9e799, 2026-11-24.

Out-of-window (historical, not counted above): PR #149 — commit 464377e, run
[44538867496](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44538867496),
2026-11-19 13:58 (serial-job timeout); PR #148 — commit 66b8154, run
[44431112344](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44431112344),
2026-11-19 (serial-job failure).
