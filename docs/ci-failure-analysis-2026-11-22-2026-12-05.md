# CI failure analysis — 2026-11-22 → 2026-12-05 (UTC)

A two-week audit of merged PRs and their CI runs.

> **Status (PR #165).** Prevention items **1, 2, 3 and 5** are implemented here: the shared
> `tests/e2e/ciOptions.ts` (SwiftShader args + budgets) imported by *both* Playwright
> configs, the `GamePage.tsx` update-reload guard (gated on the active menu view, not just
> `gameStatus`), the `pwa.spec.ts` timeout hardening, the PWA job `timeout-minutes` 15→20,
> and the `tests/ciOptions.test.ts` config-drift guard. Items **4** (required PWA check) and
> **8** (log hygiene) are repo settings / nice-to-haves, not code in this PR.

**Population.** 14 merged PRs: #148–#154, #156, #157, #159, #161–#164 (no #155/#160) — 62
commits, 462 check runs. PR #158 (boss model) was **closed unmerged**, excluded from all
counts (green CI anyway). PR #149 merged in-window but has **zero in-window runs** — all its
CI activity (incl. one cancellation) happened Nov 19, before the window; historical context
only.

**Window filter.** In-window = run started ≥ `2026-11-22T00:00:00Z` and strictly before
`2026-12-06T00:00:00Z`. Of the 462 runs, **435** are in-window (the other 27 are #148/#149
pre-window history; no run started after Dec 6, so the upper bound is a no-op). Counts cover
the runs GitHub recorded per PR commit; force-pushed-out commits leave superseded runs
behind (e.g. #159's `7ca3a89` had a superseded `Commit messages` failure — a red herring,
not a failure class):

| Conclusion   | In-window |
| ------------ | --------- |
| success      | 286       |
| neutral      | 105       |
| skipped      | 24        |
| **failure**  | **11**    |
| **cancelled**| **9**     |

**TL;DR**

1. Every PWA-suite failure (8 runs, 5 PRs: #159 ×2, #161, #162, #163 ×3, #164) is the **same
   test** — `pwa.spec.ts:299` — with the main `E2E` job green on every failing commit. Two
   independent causes: **config drift** (`pwa/playwright.config.ts` omits the SwiftShader
   args + relaxed time budgets) and **an app-side ordering** (`GamePage.tsx:131–139` reloads
   on `updateStatus === "ready" && gameStatus === "menu"`, which also covers the Deploy /
   level-picker screen and the plain menu before `Play`). Config alone cannot fix an ordering
   race, so an app-side guard *and* a test-tolerant fix are needed together (§2).
2. The older failures (3 runs, #152 ×2, #156) were the pre-#153 serial `Build, unit, e2e`
   job hitting its 30-minute timeout plus canvas-boot e2e flakes. **#153 already fixed this
   class**: since Nov 26 `E2E (Playwright)` passed **31/31**, and `Build` / `Unit tests` /
   `Commit messages` on **100%** of in-window runs.
3. The 9 cancellations are **8 timeout cancellations** of the retired serial job + **1
   CodeRabbit self-cancellation** — no infra failures.
4. The PWA job is **not a required check** (no branch protection on master), so the flakes
   never blocked a merge: #159–#163 merged with a **red PWA E2E** on their final commit.
   Cheap to change; closes the loop on this class.

---

## 1. Per-PR results

| PR  | Title (short)                    | Commits | Runs | CI outcome in window (run links) |
| --- | -------------------------------- | ------- | ---- | -------------------- |
| 164 | feat(enemies): Phantom enemy     | 2       | 22   | PWA flake ×1 ([9671c61](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47526725012), 12-05); final 88e053a green |
| 163 | feat(towers): regen ring restyle | 3       | 33   | PWA flake ×3 — every commit ([d0fff4d](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47457482724) 12-05, [1184166](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47499516072) 12-05, [300c2d8](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47515420032) 12-05); merged PWA red |
| 162 | fix(gui): next-wave preview      | 1       | 11   | PWA flake ×1 — only commit ([b0581b0](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47446856055), 12-04); merged PWA red |
| 161 | feat(portal): spawn animation    | 5       | 55   | PWA flake ×1 ([86e063b](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47432547659), 12-04, final); merged PWA red |
| 159 | feat(scene): board flush plane   | 5       | 44   | PWA flake ×2 ([668124a](https://github.com/ImpendingDoom28/layer-containment/actions/runs/46696343076) 12-01, [f64c713](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47359678973) 12-04, final); merged PWA red |
| 157 | feat(scene): regolith textures   | 1       | 11   | ✅ green |
| 156 | feat(stress): stress level route | 9       | 95   | old combined job failure ×1 ([8f7917f](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45724967545), 11-25); green after |
| 154 | refactor(tiles): water extraction | 2      | 9    | ✅ green |
| 153 | perf(ci): speed up CI + e2e      | 7       | 11   | ✅ green (introduced parallel jobs) |
| 152 | feat(tiles): water variants      | 14      | 72   | old job failure ×2 ([0a9e799](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45442001252), [c694c22](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45453073310), 11-24); e2e timeout cancel ×1 (9b2505c); CodeRabbit cancel ×1 |
| 151 | perf(raycast): single pick surface | 3     | 27   | old job timeout cancels ×2 (b94afa7, 07672f7) |
| 150 | feat(levels): bridge over water  | 4       | 36   | old job timeout cancels ×4 |
| 149 | perf(hover): primitive selectors | 3       | 0    | no in-window runs; 1 timeout cancel Nov 19 (pre-window) |
| 148 | feat(path): worn-stone surface   | 3       | 9    | 1 e2e timeout cancel (8349fbf, Nov 22); 1 pre-window failure Nov 19 |

Every in-window `Build`, `Unit tests`, `Commit messages`, and `E2E (Playwright)` run
succeeded (31/31 each; Commit messages 50/50). All 11 in-window failures are PWA (8) or the
retired combined job (3). #158 (closed unmerged) is excluded — green, never reached master.

---

## 2. Failure class A — the PWA e2e flake (current, 8 failures)

The same test every time: `[chromium] › tests/e2e/pwa.spec.ts:299:3 › PWA versioned cache
and updates › a new version mid-run shows a restart banner and reloads on return to the
menu`. Example run [47526725012](https://github.com/ImpendingDoom28/layer-containment/actions/runs/47526725012)
(#164, 9671c61): **Attempt 1** — the `level-picker-level_1` click resolves, then Playwright
waits for the navigation and **never finishes**: `Test timeout of 300000ms exceeded` after
300 s. **Retry #1** — `expect(getByRole("heading", { name: "Deploy" })).toBeVisible()` fails
with `element(s) not found` after **5000 ms** (Playwright's default expect timeout; the PWA
config sets none). **Consistent with a job-level flake** — on all 8 failing commits the main
`E2E` job passed on the *same* commit, and #159/#161/#164 had other commits pass PWA — but a
green main-E2E job is not proof of no regression (same canvas-gated app, different test
files/configs), and #162 / #163 have **no later-passing PWA commit**, so for those two the
flake-vs-regression call rests on the cause analysis. **No CI run captured the update-ready
event and reload**, so the flake is **suspected, not proven**.

### Cause 1 — config drift

`pwa/playwright.config.ts` (from #153) runs the PWA suite on the same GPU-less `ubuntu-latest`
runners but **omits** the CI accommodations the main config has:

| Setting | `playwright.config.ts` (main) | `pwa/playwright.config.ts` |
| ------- | ----------------------------- | -------------------------- |
| Launch args (CI) | `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` | **none** |
| Test timeout (CI) | 300 000 ms | default 30 s, per-test `setTimeout` up to 300 s |
| Expect timeout (CI) | 60 000 ms | **default 5 000 ms** |
| Retries (CI) | 2 | 1 |

The main config's comment: on software-rendering hosts "the default hardware WebGL context
never resolves, so the app stalls at *Preparing graphics…* and every canvas-gated test fails —
CI's ubuntu-latest runners are one of these, so CI always renders in software." The PWA tests
are canvas-gated too (`bootMenu()` at pwa.spec.ts:133). Without SwiftShader the browser may
pick a slow or broken software path non-deterministically, and even when it works the 5 s
expect timeout is far below a software-GL boot (~20 s per canvas) — hence 8 PWA failures vs 16
green PWA runs of the same tests (24 PWA runs, 0 cancellations).

### Cause 2 — an app-side race: the update can become "ready" before the run starts

The test (`pwa.spec.ts:299–318`): boot the menu, deploy v2 with
`deployV2(context, { slowFreshIndexMs: 5_000 })` — the SW fetches the index twice (computeVersion
+ precacheVersion), so the update is "ready" **~16 s after deploy** — then click `Play` (opens the
picker / **Deploy** screen, does **not** start a run), and assert the `Deploy` heading. The test's
comment assumes the 16 s window lands "after the run has started (a mid-run update must not
auto-reload — it waits for the menu)". But the guard is coarser — `GamePage.tsx:131–139`:

```tsx
// A fully-cached new version reloads the page into it as soon as the player is back in
// the main menu — never mid-run, so a run in progress is never lost to an update.
useEffect(() => {
  if (updateStatus === "ready" && gameStatus === "menu") {
    window.location.reload();
  }
}, [updateStatus, gameStatus]);
```

`gameStatus === "menu"` is not "in the main menu" — it is **every state before the run
starts** (`GameStatus = "menu" | "playing" | "paused" | "gameMenu" | "gameOver" | "won"`,
`src/core/types/game.ts`). `GamePage.tsx:195` derives `isMenu = gameStatus === "menu"` and
renders *both* the main-menu scene *and* the level-picker / Deploy HUD (`HUDMainMenu` with
`levelPicker`/`settings`/`almanac` sub-views from `useMenuState`). So pressing `Play` keeps
the game at `gameStatus === "menu"`, and if the update becomes ready before the player picks
a level, `GamePage` **auto-reloads and closes the picker** — the `Deploy` assertion finds
nothing. On a fast runner the boot + `goto` + `Play` click finishes inside the 16 s window and
the run starts before the update lands (test passes); on a slow software-GL runner the window
elapses while the picker is still open — or before `Play` is clicked, on the plain menu — and
the reload wins. The captured retry (5 s `Deploy` timeout) is consistent with *both* the slow
boot and a reload that closed the picker, so the race remains the *suspected* second cause,
established by code reading.

### Fix

All four fixes are implemented here and written up as prevention-checklist items 1–4 in §5.
The guard (item 2) requires
`gameStatus === "menu" && !showSettings && !showAlmanac && !showLevelPicker &&
!session.isRunStarting`, so an update landing in the picker/settings/almanac (or during
run-start) waits — the run starts, the "New version ready" banner (`HUDUpdateNotice`, shown
for `gameStatus !== "menu"`) appears mid-run, and the reload happens on return to the true
main menu. This **narrows** the race to the plain-menu case (an update ready before `Play` is
a legitimate reload) but does not *eliminate* cause 2 — the test fix (item 3) tolerates that
ordering. Items 2+3 together remove the class; neither alone does.

---

## 3. Failure class B — pre-#153 serial job (historical, 3 failures + 8 timeout cancellations)

Before #153, CI ran a single serial `Build, unit, e2e` job with a 30-minute budget.

* **Cancellations — 8 e2e timeout cancellations** (#148 ×1, #150 ×4, #151 ×2, #152 ×1): each
  ran ~30 min (start→end 30:00–30:18), killed by `timeout-minutes`.
* **Failures** — all canvas-boot-gated: the scene did not become ready within the 30 s
  budget on the SwiftShader runner.
  * #152 (runs [45442001252](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45442001252),
    [45453073310](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45453073310)):
    6–7 e2e tests failed — `controlsIntro`, `i18n`, 3 `smoke` tests.
  * #156 (run [45724967545](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45724967545)):
    1 e2e test, `expect(locator).toBeVisible() failed` — same class.

**Log noise (not the cause)**: these logs are full of
`[R3F] Error while unmounting root; ... cancelAnimationFrame` and
`Failed to initialize level "level_main". Error: load failed` — they come from *passing*
unit tests (`LevelSystem.test.tsx` deliberately simulates a load failure; the R3F warning is
its teardown noise).

**Out-of-window (excluded above):** #149's cancellation and #148's one pre-window failure,
both 2026-11-19, same serial-job era — see the Appendix.

**Status: fixed by #153** — split CI into parallel `Build` / `Unit tests` / `E2E` / `PWA`
jobs, serve prebuilt `dist/` via `vite preview`, cache Playwright browsers, verify artifact
layout (fail fast vs a 120 s webServer timeout), raise e2e budget to 45 min. Since Nov 26:
E2E 31/31 green, everything else 100%.

---

## 4. Non-failures worth knowing

* **CodeRabbit "cancelled" on #152** (0a9e799, Nov 24) — the bot cancels its own check when
  a commit is superseded; **not** an e2e cancellation. Kept separate from the 8 e2e timeout
  cancellations.
* **CodeRabbit "neutral"** on several PRs — informational (e.g. no reviewable changes), not
  a failure.
* **PWA E2E is not a required check** — `master` has no branch protection, so #159–#163
  merged with a red PWA E2E on their final commit. It never blocked a merge; it only burned
  ~9 min of runner time per flake and left a misleading red check.

---

## 5. Prevention checklist

Priority order; items 1–3 remove the only still-occurring failure class. Items **1, 2, 3
and 5 are implemented in this PR** (see §2 Fix for the code detail).

1. **Apply SwiftShader args + 300 s test / 60 s expect budgets to
   `pwa/playwright.config.ts`**, shared with the main config via a common module (item 5
   *detects* drift, does not prevent it). *(removes the slow-boot component of the 8 PWA
   failures — not the whole class)* — **done** (`tests/e2e/ciOptions.ts`, imported by both
   configs).
2. **`GamePage.tsx` update-reload guard:** require the plain main-menu *view*, not just
   `gameStatus === "menu"` (which also covers picker/settings/almanac). *(narrows the
   update-before-run race no config change can fix; the plain-menu case, where an early
   reload is correct, remains)* — **done.** The guard reads the sub-view flags from
   `useGameStore` (`showSettings` / `showAlmanac` / `showLevelPicker`), *not*
   `useMenuState()` — that hook used to keep them in local React `useState`, so a second
   call in `GamePage` could not see a picker opened by `HUDMainMenu`'s own instance. It
   also excludes `session.isRunStarting`.
3. **`pwa.spec.ts:299`:** explicit ≥ 60 s timeout on the "Deploy" check and a test tolerant
   of the early-reload ordering; raise PWA `timeout-minutes` 15→~20–25. — **done** (60 s
   timeout; job → 20). The test delays the update with `slowFreshIndexMs` (inside the SW's
   30 s budget) and branches on the `Play` click's outcome: if the early reload fires first,
   the shell is already v2 and the test verifies the v2 boot + plain menu instead of the
   mid-run banner. (A "deploy after the run starts" reorder needs an app change: the app
   checks for updates only once, at boot.)
4. **Gate merges on the PWA job:** make `PWA E2E (Playwright)` a *required* status check on
   `master`, so a flaky/broken PWA run cannot merge silently — #159–#163 merged with PWA red
   because nothing required it. Auto re-runs are only flake-recovery, **not** a substitute
   for the required-check gate. *(repo setting, not code — still open)*
5. **Guard against config regression**: a vitest loading both Playwright configs with
   `CI=1` asserting the SwiftShader args + budgets are present — a future edit that drops
   them fails unit tests, not 5 PRs. — **done** (`tests/ciOptions.test.ts`, picked up by the
   vitest `include` in `vite.config.ts`).
6. **Keep the #153 invariants** (in place): parallel jobs with generous `timeout-minutes`,
   preview-served `dist/`, browser cache, `Verify dist` fail-fast, `forbidOnly` in CI. Any new
   long serial job needs a timeout with ~30% headroom over the worst observed run.
7. **Flake tracking**: keep `retries: 1` on the PWA suite; track per-test flake frequency to
   decide when a test needs structural rework instead of a bigger timeout.
8. **Log hygiene (optional)**: the passing `LevelSystem` unit test emits
   `Failed to initialize level "level_main"` and R3F teardown errors that read like production
   failures. Silencing (or prefixing, e.g. `[test] expected failure:`) its console output would
   stop the next reader chasing a red herring.

---

## Appendix — in-window cancellations

The 8 e2e timeout cancellations (each ran ~30 min, killed by the serial job's
`timeout-minutes`). All 11 in-window failures are already linked in the §1 per-PR table:

* PR #148 — 8349fbf, run [45080839168](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45080839168), 2026-11-22 23:00
* PR #150 — e2c85e2 / 4044a85 / d1d3091 / f29fd67, runs [45089762912](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45089762912), [45093932509](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45093932509), [45094058825](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45094058825), [45171098218](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45171098218), 2026-11-23
* PR #151 — b94afa7 / 07672f7, runs [45360774716](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45360774716), [45398705703](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45398705703), 2026-11-24
* PR #152 — 9b2505c, run [45402676447](https://github.com/ImpendingDoom28/layer-containment/actions/runs/45402676447), 2026-11-24

Plus 1 CodeRabbit self-cancellation (separate from the e2e count): #152, 0a9e799, 2026-11-24.

Out-of-window (historical, not counted): #149 — 464377e, run
[44538867496](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44538867496),
2026-11-19 13:58 (serial-job timeout); #148 — 66b8154, run
[44431112344](https://github.com/ImpendingDoom28/layer-containment/actions/runs/44431112344),
2026-11-19 (serial-job failure).
