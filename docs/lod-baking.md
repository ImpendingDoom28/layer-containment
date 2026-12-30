# Baking model LODs

**Baking a pre-baked LOD variant for a model** (towers, enemies, and the player base ship these). For each model:
  1. Keep a single full-detail GLB at `public/assets/models/<name>.glb`. This is the model?s main URL and the source for both lower-detail bakes.
  2. Bake the two lower levels with the script: `Blender --background --python scripts/blender-lodbake.py -- public/assets/models/<name>.glb public/assets/models/lod-mid/<name>.glb 0.5` and the same with `lod-low/... 0.22` (Blender lives at `/Applications/Blender.app/Contents/MacOS/Blender`). The script welds + decimates and prints per-mesh boundary counts — every mesh must report `boundary=0` (a torn bake is visible immediately; never ship one). The GLB export re-splits vertices by normal, so a re-import in Blender shows boundary edges again — that is expected, the in-session count is the truth.
  3. Confirm the baked files keep the same root node name (`*_ROOT`) and every runtime-critical pivot name (`Azimuth`/`Elevation`/`Field_Array`/`Pulse_Array` for towers, `Leg_L`/`Leg_R` for walk-rig enemies) — the runtime looks these up by name.
  4. Wire the URLs: towers via `model.lod` in `public/configs/game.json`, enemies and the base via `lod: { mid, low }` on their spec in `src/constants/models.ts` (`?v=1` cache-bust on every variant URL). The loader picks the baked path automatically when the variants are present; preloads pick them up from the same specs. The build generates offline entries from these same specs and registered levels.
  5. Verify in the live game (place/spawn the model, zoom out past the 12/20-unit LOD thresholds) — shapes must hold at distance with no holes. Use the pull request’s GitHub Actions results for unit tests and type checking.
   Ratios are a floor, not a mandate: if a model's silhouette mangles at 0.22 (the player base does — its corner pillars collapse), render a ratio sweep and ship the lowest ratio that still reads as itself (the base ships low at 0.35).

