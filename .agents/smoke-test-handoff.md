# Smoke Test Handoff

## Playwright Coverage

- Command: `npm run test:e2e`
- Base URL: `http://localhost:5173/`
- Config reuses an existing dev server when available and otherwise starts one through Playwright `webServer`
- USE THIS COMMAND TO DO TESTING AND UPDATE TESTS ACCORDINGLY
- Covered flows:
  - **`tests/e2e/smoke.spec.ts`**: main menu (`Play`, `Level Creator`); in-game HUD (`Tower Shop`, `Wave:`, `Start next wave`, Empower panel not shown before wave 1); main-menu `Enemy Almanac` open/close; main-menu `Audio Settings` open/close; tower shop lists Slow/AOE/Laser/Relay/Chain (plus Basic); `Escape` → game menu → `Resume`; `Play` → **profile screen** (`profile-screen`, four `profile-slot-*` slots, `profile-new`) → create form (`profile-create-form`, `profile-difficulty-option-*` radio rows, `profile-create-continue`) → `Deploy` level picker + `level-picker-level_1`; two Basic towers placed via canvas fixtures → first wave → **Empower Next Wave** modal → pick an upgrade → modal closes → the picked upgrade is listed in the game stats panel as a "Selected upgrades" button that opens a modal (with the picked entry) closed via **Got it**
  - **`tests/e2e/controlsIntro.spec.ts`**: first-run **How to play** modal (mouse + keyboard controls, rebind-aware keys, "watch controls later in Settings/Controls" note) appears when a run starts with a clean localStorage flag, closes via `Got it` and sets `containment-layer-controls-intro-seen`; a returning player (flag preset via `onOpenGame`, which skips the intro by default) never sees it
  - **`tests/e2e/gameplay.spec.ts`**: Basic Tower placement via fixed canvas coordinates, first wave start (`1 / 7`)
  - **`tests/e2e/editor.spec.ts`**: `/editor` route (`editor-canvas`, `Level`, `Waves`, `Publish`)
  - **`tests/e2e/mobile.spec.ts`**: mobile layout at a 375x667 viewport — main menu fits the viewport, in-game HUD uses a bottom shop bar (scrollbar hidden) + top stats strip (card background) with the mobile menu button inside the strip, a tower can be selected and deselected from the bottom bar (placement is not covered at this viewport — the fixed camera does not frame the game field), and the game menu opens from the mobile menu button
  - **`tests/e2e/controlSchemes.spec.ts`**: Settings → Controls scheme switcher (`control-scheme-select`) — switching Keyboard ↔ Touch (mobile) applies each preset to the binding rows and persists the scheme to `containment-layer-settings-v1`; per-key rebinding survives a scheme switch and Reset returns to the *active scheme's* preset; on a 375x667 viewport with the Touch scheme the in-game D-pad (`mobile-dpad`, four `mobile-dpad-*` buttons, bottom-right above the shop bar) appears, and it disappears with the Keyboard scheme (the camera is a fixed top-down rig — no rotation joystick; zoom is the wheel / two-finger pinch)
- Shared placement helpers: `tests/e2e/fixtures/towerPlacement.ts` (`onPlaceBasicTower`, `onPlaceMultipleBasicTowers`); coordinates in `tests/e2e/fixtures/canvasPoints.ts` (`1280x720` viewport)
- The Empower smoke test uses `test.setTimeout(180_000)` and a 120s wait for the modal after wave 1 ends

## Known baseline (updated 2026-11-17)

> **CI e2e skips (2026-12-27):** `playwright.config.ts` excludes `gameplay`,
> `controlSchemes`, `controlsIntro`, and `difficulty` specs when `CI=1` —
> these are the canvas-gated tests that stall on the SwiftShader runners,
> burn every CI retry, and red the shard job (20–30 min per shard). They
> still run locally; re-enable them in the config once their stalls are
> fixed. `known-failures.json` lists the individual tests in this class.

- In this headless Chromium environment the WebGL game scene does not render, and the **main-menu tests fail too** — the page stalls at the final "Preparing graphics..." loading stage (`ShaderReadyGate` never resolves), so every test that waits for the menu (`smoke`, `controlsIntro`, `i18n`, `mobile`, `shaders`, `testingLevel`, `controlSchemes`) **fails on a clean `master` as well**. Re-verified against `master` on 2026-11-17 (retries=1: 8 failed, 1 flaky, 27 passed — the same failure class). The 2025-10-09 note that main-menu tests pass is stale.
- Full-suite runs under 50% workers are flaky on top of that (GPU stalls from concurrent Chromium instances): the exact failure set churns between runs. To assess a branch, run the suite with `--retries=1` and re-run any branch-specific failures **in isolation** (`npx playwright test <file> -g "<name>"`); failures that pass in isolation are contention flakes, not regressions. Only flag a regression if a test fails in isolation on the branch but passes in isolation on `master`.
- The base-health ECS refactor (`feature/ecs-health-component`) left this baseline unchanged: same 8 pre-existing failures on `master` and on the branch.
- The ECS request refactor (no action→action calls) kept the baseline unchanged too: enemy death is a `requestEnemyDeath` trait consumed by `EnemyDeathSystem` (one-frame delay at 0 HP before the kill is settled — targeting/AoE/medic skip 0-HP enemies); the system settles the kill by calling the domain's own `removeEnemy` action (actions never call actions, and no action internals are exported). End-of-path base damage is a generic `damageRequest` trait (in `src/core/ecs/traits/damage.ts`) on the base consumed by `ApplyDamageSystem` (generic damage authority, works on any entity with `HealthInfo`); `ApplyBaseDefeatSystem` raises `requestBaseDefeat` when the base is dead and `GameProcessSystem` (`runBaseDefeatSystem`) consumes it. Unit tests: 96 passing, `tsc` shows only the 6 pre-existing errors, build OK.
