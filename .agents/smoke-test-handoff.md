# Smoke Test Handoff

## Playwright Coverage

- Command: `npm run test:e2e`
- Base URL: `http://localhost:5173/`
- Config reuses an existing dev server when available and otherwise starts one through Playwright `webServer`
- The shared page fixture fails tests on uncaught page errors and error-level console messages, including failed game event listeners.
- USE THIS COMMAND TO DO TESTING AND UPDATE TESTS ACCORDINGLY
- Covered flows:
  - **`tests/e2e/smoke.spec.ts`**: main menu (`Play`, `Level Creator`); in-game HUD (`Tower Shop`, `Wave:`, `Start next wave`, Empower panel not shown before wave 1); main-menu `Enemy Almanac` open/close; main-menu `Audio Settings` open/close; tower shop lists Slow/AOE/Laser/Relay/Chain (plus Basic); selected-tower info panel; `Escape` → game menu → `Resume`; `Play` → **profile screen** (`profile-screen`, four `profile-slot-*` slots, `profile-new`) → create form (`profile-create-form`, `profile-difficulty-option-*` radio rows, `profile-create-continue`) → `Deploy` level picker + `level-picker-level_1`
  - **`tests/e2e/smokeIngame.spec.ts`**: in-game HUD after starting a run; main-menu `Enemy Almanac` tabs; tower shop lists all tower types; selected-tower info panel; `Escape` → game menu → `Resume`; Settings Controls key rebind + persistence (split out of `smoke.spec.ts` so no single spec file dominates a CI shard)
  - **`tests/e2e/smokeGameplay.spec.ts`**: two Basic towers placed via canvas fixtures → first wave → **Empower Next Wave** modal → pick an upgrade → modal closes → the picked upgrade is listed in the game stats panel as a "Selected upgrades" button that opens a modal (with the picked entry) closed via **Got it** (split out of `smoke.spec.ts` so the two heaviest tests form their own CI shard)
  - **`tests/e2e/editor.spec.ts`**: `/editor` route (`editor-canvas`, `Level`, `Waves`, `Publish`)
  - **`tests/e2e/mobile.spec.ts`**: mobile layout at a 375x667 viewport — main menu fits the viewport, in-game HUD uses a bottom shop bar (scrollbar hidden) + top stats strip (card background) with the mobile menu button inside the strip, a tower can be selected and deselected from the bottom bar (placement is not covered at this viewport — the fixed camera does not frame the game field), and the game menu opens from the mobile menu button
- Shared placement helpers: `tests/e2e/fixtures/towerPlacement.ts` (`onPlaceBasicTower`, `onPlaceMultipleBasicTowers`); coordinates in `tests/e2e/fixtures/canvasPoints.ts` (`1280x720` viewport)
- The Empower smoke tests (`smokeGameplay.spec.ts`) use `test.setTimeout(300_000)` and a 240s wait for the modal after wave 1 ends

## Known baseline (updated 2026-11-17)

- In this headless Chromium environment the WebGL game scene does not render, and the **main-menu tests fail too** — the page stalls at the final "Preparing graphics..." loading stage (`ShaderReadyGate` never resolves), so every test that waits for the menu (`smoke`, `i18n`, `mobile`, `shaders`, `testingLevel`) **fails on a clean `master` as well**. Re-verified against `master` on 2026-11-17 (retries=1: 8 failed, 1 flaky, 27 passed — the same failure class). The 2025-10-09 note that main-menu tests pass is stale.
- **Deleted 2026-12-27:** `gameplay`, `controlSchemes`, `controlsIntro`, and `difficulty` specs were removed — they stalled on the GPU-less CI runners, burned every retry, and red the shard jobs without catching real bugs.
- Full-suite runs under 50% workers are flaky on top of that (GPU stalls from concurrent Chromium instances): the exact failure set churns between runs. To assess a branch, run the suite with `--retries=1` and re-run any branch-specific failures **in isolation** (`npx playwright test <file> -g "<name>"`); failures that pass in isolation are contention flakes, not regressions. Only flag a regression if a test fails in isolation on the branch but passes in isolation on `master`.
- The base-health ECS refactor (`feature/ecs-health-component`) left this baseline unchanged: same 8 pre-existing failures on `master` and on the branch.
- The ECS request refactor (no action→action calls) kept the baseline unchanged too: enemy death is a `requestEnemyDeath` trait consumed by `EnemyDeathSystem` (one-frame delay at 0 HP before the kill is settled — targeting/AoE/medic skip 0-HP enemies); the system settles the kill by calling the domain's own `removeEnemy` action (actions never call actions, and no action internals are exported). End-of-path base damage is a generic `damageRequest` trait (in `src/game/ecs/traits/damage.ts`) on the base consumed by `ApplyDamageSystem` (generic damage authority, works on any entity with `HealthInfo`); `ApplyBaseDefeatSystem` raises `requestBaseDefeat` when the base is dead and `GameProcessSystem` (`runBaseDefeatSystem`) consumes it. Unit tests: 96 passing, `tsc` shows only the 6 pre-existing errors, build OK.
