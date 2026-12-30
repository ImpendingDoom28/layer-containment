# Contributor and agent guide

Before planning, skim [README.md](README.md). For common changes use [task recipes](docs/task-recipes.md); the [feature reference](docs/features.md) describes existing behavior. Source and schemas are authoritative when docs differ.

## Architecture and ownership

- `src/main.tsx` and `src/App.tsx` start the app and routes (`/`, `/editor`, `/testing-level`, `/stress`). Scene and HUD components live under `src/components/`.
- `public/configs/game.json` defines game content; `public/configs/levels/` defines levels. Zod schemas and loaders live in `src/core/configs/`; `src/constants/playableLevels.ts` registers shipped level IDs.
- `src/core/ecs/` owns the koota world, traits, actions and systems. `src/core/session/gameSession.ts` and `simulationPipeline.ts` coordinate simulation and system ordering; preserve order and the pause-aware simulation clock when changing gameplay. Use koota's `useActions` hook for entity actions.
- Zustand stores in `src/core/stores/` own UI, session and persisted state as appropriate; inspect the relevant store and ECS traits before adding state. Rendering in `src/components/entities/` and systems should reflect authoritative simulation state rather than duplicate it. Game events connect simulation to view feedback and audio.
- ESLint keeps presentation imports out of ECS, session, and config modules. ECS reads from world traits. The app session supplies persistence callbacks, the browser clock and load indicators. The run entity owns live status (absent means menu), upgrade offers, picks and money. The level entity and world config traits own current content including difficulty adjustments. Zustand retains the unscaled catalog for loading, editor and almanac, plus UI selection, navigation, settings and profile data. React owns transient presentation such as exit animations. Mount browser bootstrap once above the routes.
- Model specs and preloading are in `src/constants/models.ts`; static UI icons use `src/components/ui/Icon.tsx`.

## Invariants and style

- Write TypeScript; prefer arrow functions, named exports, `type` over `interface`, and separate component props types. Group library imports before relative imports with a blank line; omit extensions and do not add barrel `index.ts` files. Remove unused imports. Comments explain workarounds, not the obvious. Name custom event handlers with an `on` prefix.
- Do not read or write `ref.current` during render; prefer atomic store selectors and reuse existing code.
- For three.js/R3F work follow [R3F rules](.agents/rules/react-three-fiber.md). For effects and assets follow the required rendered-app review in [effects and assets](.agents/rules/effects-and-assets.md), including zoomed Playwright stills, motion GIFs and Blender for new models; the showcase's simulation clock is frozen, so inspect motion in a live game.
- Add every new 3D model or visual asset to `public/configs/levels/level_testing.json` and extend the showcase roster test in `src/core/configs/levelFiles.test.ts`. Follow [LOD baking](docs/lod-baking.md) when adding baked variants.
- Icons are pre-colored static SVGs rendered via `<img>` in `Icon.tsx`, not inline React icons or `lucide-react` components. Edit `ICONS`/`COLOR_VARIANTS` in `scripts/generate-icon-svgs.mjs`, then run `node scripts/generate-icon-svgs.mjs`. Use the `size` prop; `UIButton` supplies a default for images without a `size-*` class. SVGs cannot inherit `currentColor`.

## Workflow and verification

- Document new features briefly in README; link detailed behavior from the feature reference where appropriate.
- Agents use GitHub Actions on the pull request for routine verification: the web build and TypeScript check, RTTR unit tests, Playwright browser and PWA suites, and the Electron TypeScript check. Skip duplicate local runs unless the user requests them or a targeted local run is needed to diagnose a CI failure. Check results on the latest PR head, fix failures caused by the change, and report any pending or unrelated failing checks.
- Conventional Commits: `type(scope): imperative subject`, no trailing period, preferably under 72 characters (hook limit 100). Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`; optional scope is kebab-case. One commit per logical change; PR titles follow the same format. Branches start with `feature/`, `bugfix/`, `ci/`, `refactor/`, or `chore/`; `master` is the exception. Hooks enforce messages and branch names; never bypass them with `--no-verify`.
