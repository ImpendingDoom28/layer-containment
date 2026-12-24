# AGENTS.md

## Git conventions
- Follow Conventional Commits: `type(scope): subject` — e.g. `feat(towers): add slow tower`, `fix(levels): stop wave counter drifting`.
- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- Scope (optional) is the affected area in kebab-case: `levels`, `towers`, `hud`, `ecs`, `stats`, `main-menu`, …
- Subject in imperative mood, no trailing period; keep it under ~72 chars (the hook enforces a 100-char header limit).
- One commit per logical change; PR titles follow the same format (squash-merge inherits it).
- Branch names must start with `feature/`, `bugfix/`, `ci/`, `refactor/` or `chore/` (e.g. `feature/slow-tower` — note `feature/`, not `feat/`); the mainline `master` is the only exception. Enforced by the `pre-push` hook.
- Commit messages are enforced locally by the `commit-msg` hook (commitlint) and re-checked in CI; branch names are enforced locally by the `pre-push` hook. Never bypass these hooks with `--no-verify`.

## Workflow
- Before planning, skim `README.md` for existing functionality and library links.
- After finishing a task (unless it's a code review):
  - Run a browser smoke test with Playwright — reuse the known flow from `.agents/smoke-test-handoff.md` before re-exploring.
  - Run unit tests with RTTR: `npm run test:unit`.
  - Run TypeScript checks: `npm run typecheck` (the Vite dev server does not type-check — always verify types after changing code). When touching `electron/`, also run `npm run typecheck:desktop`. Fix all reported errors before considering the task done.
- New features (not bugfixes): document them briefly in `README.md`.
- Any new 3D model or asset (enemy/tower/base/rubble GLB, or any other visual asset) must be added to the 3D asset showcase level (`public/configs/levels/level_testing.json`, the `/testing-level` route) so it can be inspected visually, and the showcase roster test in `src/core/configs/levelFiles.test.ts` must be extended to cover it.

## Code style (TypeScript)
- Always write TypeScript; prefer arrow functions (incl. React components) and named exports.
- Prefer `type` declarations over `interface`; separate props into their own type per component.
- No file extensions in imports; group imports (libraries first, relative second, blank line between). No barrel (`index.ts`) files.
- No comments that just restate the code — comment only hacky workarounds.
- Custom event handlers: `on`-prefix naming (e.g. `onSelectTower`).
- Don't read/write `ref.current` during render; prefer atomic store selectors; DRY — reuse existing code over duplicating.
- Remove unused imports after changes.
- Do NOT run build commands (assume the dev server is running) — but always run `npm run typecheck` to verify types after changes (`npm run typecheck:desktop` when touching `electron/`).

## Icons
- Icons are static `.svg` assets in `src/components/ui/assets/icons`, rendered through `<img>` via `src/components/ui/Icon.tsx` — never React icon components or `lucide-react` (inline SVGs cost the browser real rendering work; `<img>` icons are pre-rasterized, inlined as data URLs, and skip React reconciliation).
- To add or change an icon, edit the `ICONS`/`COLOR_VARIANTS` maps in `scripts/generate-icon-svgs.mjs` and run `node scripts/generate-icon-svgs.mjs` (it needs `lucide-react` installed). `<img>`-loaded SVGs cannot inherit CSS `color`, so each color is a pre-colored variant file (`Icon name="Zap" color="yellow"`) — never `currentColor`.
- Sizes go through the `size` prop (px); inside `UIButton`, an `<img>` without an explicit `size-*` class gets the button's default icon size (the CSS targets `_img`, not `_svg`).

## React Three Fiber
- When working on three.js/R3F features, follow `.agents/rules/react-three-fiber.md` (share geometries/materials, avoid unnecessary mounts).

## Effects & assets
- When designing or changing a visual effect or 3D asset, follow `.agents/rules/effects-and-assets.md`: judge it in the rendered app before shipping — zoomed-in Playwright stills (SwiftShader) for shape/placement, an `ffmpeg` GIF for motion, Blender for new models. The `/testing-level` showcase is frozen-clock (static simulation effects), so motion must be judged in a live game.
- **Baking a pre-baked LOD variant for a model** (towers, enemies, and the player base ship these; see the LOD bullet in `README.md`). Per model, after the source GLB is in `public/assets/models/`:
  1. Copy the original to `public/assets/models/lod-high/<name>.glb` (the high level IS the original file, moved under the folder).
  2. Bake the two lower levels with the script: `Blender --background --python scripts/blender-lodbake.py -- public/assets/models/lod-high/<name>.glb public/assets/models/lod-mid/<name>.glb 0.5` and the same with `lod-low/... 0.22` (Blender lives at `/Applications/Blender.app/Contents/MacOS/Blender`). The script welds + decimates and prints per-mesh boundary counts — every mesh must report `boundary=0` (a torn bake is visible immediately; never ship one). The GLB export re-splits vertices by normal, so a re-import in Blender shows boundary edges again — that is expected, the in-session count is the truth.
  3. Confirm the baked files keep the same root node name (`*_ROOT`) and every runtime-critical pivot name (`Azimuth`/`Elevation`/`Field_Array`/`Pulse_Array` for towers, `Leg_L`/`Leg_R` for walk-rig enemies) — the runtime looks these up by name.
  4. Wire the URLs: towers via `model.lod` in `public/configs/game.json`, enemies and the base via `lod: { mid, low }` on their spec in `src/constants/models.ts` (`?v=1` cache-bust on every variant URL). The loader picks the baked path automatically when the variants are present; preloads pick them up from the same specs.
  5. Verify in the live game (place/spawn the model, zoom out past the 12/20-unit LOD thresholds) — shapes must hold at distance with no holes; then `npm run test:unit` + `npm run typecheck`.
   Ratios are a floor, not a mandate: if a model's silhouette mangles at 0.22 (the player base does — its corner pillars collapse), render a ratio sweep and ship the lowest ratio that still reads as itself (the base ships low at 0.35).

## koota
- When using entity actions (e.g. `enemyActions`), use them through koota's `useActions` hook so the code looks cleaner.
