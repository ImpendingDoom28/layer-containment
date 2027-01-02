# Layer Containment

A 3D tower defense game built with React, TypeScript and React Three Fiber. Build defenses on a tile grid, manage your economy and targeting, and defend the core through manually started waves. Between waves, enemy upgrades trade tougher enemies for rewards. Six playable sectors offer different layouts and bosses; the game also includes a level editor, an almanac, settings and a desktop shell.

See the [feature reference](docs/features.md) for detailed mechanics and sector descriptions. Weathered rock beds run across the battlefield, with pale tracks and darker shoulders marking the enemy route. Drifting clouds dim direct light across the planet. Reflected sky and ground light keep armor and moving parts visible in shade. Game and level configuration are in `public/configs/`.

Sniper, Laser and BRL share the stepped chassis and machined finishes of Basic Tower. Twin rails, spaced optics and four tall launch canisters distinguish them at board scale. The Sniper fires a pointed round from between its rails and drops a spent casing with a puff of smoke. See the [weapon tower Blender recipe](docs/model-refresh.md#weapon-towers).

Each sector opens with a comet strike at every entrance. Segmented gates rise from the impact sites and face down the paths, with one orange crown segment per Reinforcements pick.

Combat bursts give portal arrivals, deaths, tower sales, and core breaches distinct shapes. They follow the pause-aware simulation clock and share a bounded particle batch. Distance detail and reduced motion keep the primary signals visible. See [combat effects](docs/features.md#combat-effects).

## Get started

Install Node.js and npm, then run:

```sh
npm ci
npm run dev
```

Open the Vite URL printed in the terminal. On Windows, use `npm.cmd` if PowerShell cannot run npm scripts. The main menu is at `/`, the level editor at `/editor`, and the asset showcase at `/testing-level`.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run verify:fast` | Check application TypeScript with a local cache and validate game and level configs |
| `npm run test:changed` | Run unit tests related to staged, unstaged and untracked files |
| `npm run test:unit` | Run Vitest and React Three Test Renderer tests |
| `npm run test:e2e` | Run Playwright browser tests; starts a dev server if needed |
| `npm run typecheck` | Check application TypeScript |
| `npm run lint` | Check source lint rules |
| `npm run lint:configs` | Validate configuration files |
| `npm run dev:desktop` | Start the Electron development app |
| `npm run typecheck:desktop` | Check Electron TypeScript |

GitHub Actions runs the build, unit tests, browser suites, and web and Electron TypeScript checks on pull requests. The commands above are available for targeted local troubleshooting.

For a quick iteration, run `npm run verify:fast` and `npm run test:changed`.
Use `npm run test:changed -- origin/master` to include branch commits since the merge base.
Vitest follows module imports. For inputs read directly from disk or fetched at runtime, run the relevant test file explicitly or run the full unit suite.

For browser setup and known environment limitations, see the [smoke-test handoff](.agents/smoke-test-handoff.md). Playwright uses port 5173 by default; set `PLAYWRIGHT_BASE_URL` to use another port.

For reproducible gameplay rolls, pass a 32-bit seed to `createGameSession(...).startRun(levelId, seed)` and replay the same inputs and simulation timing. Restarting an explicitly seeded run reuses that seed. Visual randomness uses its own source. The session advances portal readiness and placement timing on the pause-aware clock. Tower shots use logical yaw and chassis-relative barrel positions. If a tower model changes, check the muzzle parity test against its fitted GLB and update the mount dimensions in the simulation.

## Documentation

- [Contributor and agent guide](AGENTS.md): architecture, invariants and verification
- [Task recipes](docs/task-recipes.md): towers, enemies, levels, effects and upgrades
- [Feature reference](docs/features.md): detailed behavior and sectors
- [Model and texture refresh](docs/model-refresh.md) with the roster, triangle targets and [Basic Tower and Troop Blender recipe](docs/model-refresh.md#pilot-reference)
- [Effects and assets](.agents/rules/effects-and-assets.md), [React Three Fiber rules](.agents/rules/react-three-fiber.md), and [LOD baking](docs/lod-baking.md)
- [Difficulty design](docs/difficulty-design.md) and [Sector 2 boss design](docs/level-2-boss-design.md)

The project uses [React Three Fiber](https://r3f.docs.pmnd.rs/), [three.js](https://threejs.org/), [koota](https://github.com/pmndrs/koota), [Zustand](https://zustand.docs.pmnd.rs/), [Zod](https://zod.dev/), [Vitest](https://vitest.dev/) and [Playwright](https://playwright.dev/).

The Vite build derives model groups and the offline manifest from the model and audio catalogs, game configuration and registered levels. It fingerprints public content and includes emitted fonts, styles, workers and lazy chunks. Restart Vite after changing catalog inputs.

The menu warms its ambient roster (36 GLBs, 2,917,504 uncompressed bytes at introduction). Opening the sector picker warms standard gameplay models, and selecting a sector loads its overrides, including boss LODs. The editor and showcase wait for the full catalog. Offline installation still caches all 60 GLBs.

### Visual regression tests

Run `npx playwright install chromium` once and `npm run test:visual` to compare the armored troop and comet impact against [reviewed images](tests/visual/baselines). The suite starts an isolated Vite server on port 5388 (override with `VISUAL_PORT`). Chromium uses SwiftShader, sRGB, a fixed viewport and no text. The fixtures seed randomness, wait for the GLB, and advance the scene clock manually. A difference above 0.2% of pixels at Playwright threshold 0.12 fails the test.

Review the expected, actual and difference images in `test-results/visual` or the CI artifact. For intentional changes, run `npm run test:visual -- --update-snapshots=all`, inspect both PNGs, rerun without the flag and commit approved images with the change. The fixtures are development pages outside the production entry.

### Dead code and bundle size

Run `npm run build` and then `npm run check:quality`. CI reuses the web build. Knip compares unused files, exported values and runtime dependencies with the [reviewed baseline](scripts/quality-baseline.json). Check the [entry points](knip.json) for tooling, tests, desktop preload and workers before removing code. A new finding fails even when an old finding disappears.

The check gzips each JavaScript and CSS file separately, including lazy routes and workers. Total JavaScript and the largest script allow 3% growth. CSS and the raw size of other shipped files (including models, fonts and generated assets) allow 5%. Source maps are excluded. Inspect the chunk table and the contents of `dist` for regressions.

For intentional changes, build again, run `npm run check:quality -- --update`, inspect the baseline diff for unexpected findings or growth, and commit the reviewed baseline with the change.

### Headless simulation

Run `npm run simulate` from the project root for a seeded Sector 1 wave, or `npm run simulate -- scenario.json` to replay a command file. No browser, save profile or graphics context is required.

```json
{
  "level": "level_1", "difficulty": "normal", "seed": 91,
  "commands": [
    {"type":"place","tower":"basic","x":0,"z":0},
    {"type":"sell","id":2},
    {"type":"step","count":90},
    {"type":"wave"},
    {"type":"step","count":1000},
    {"type":"pick","upgrade":"regenerating"}
  ]
}
```

Use `createHeadlessRun` in [the runner](src/testing/headless.ts) for tests. Step at 1/30 second by default or set `stepSeconds` up to 0.1. Keep timing and content identical for replay. Use `advanceUntil(predicate, maxSteps)` to bound a wait, `snapshot()` for a detached result, and `commands()` for replay inputs. A rejected action returns false. Restart clears time and commands and reuses the seed. Call `dispose()` in a finally block.

### Balance scenarios

Run `npm run balance` for one JSON line per shipped sector and difficulty, or add `-- --waves` for per-wave health, balance, kills and step counts. The policy uses seed 91, 15 simulation ticks per second, path coverage, a fixed purchase order and a preferred upgrade order. Each wave has a four-minute simulation budget. The suite checks the economy, wave and quest counters, terminal outcomes, and an undefended loss. Seeded wins must still win. Losses set minimum progress for this policy only and do not establish that a sector is unwinnable.

Editor draft operations in `src/editor/draft/` return immutable patches. The Zustand adapter resolves theme colors and applies the patches. Wave edits preserve explicit spawn caps and leave omitted caps implicit for legacy files.
