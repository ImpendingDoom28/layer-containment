# Common change recipes

These are navigation checklists for this branch, not a substitute for reading the relevant schema and existing examples. Content definitions are being refactored in parallel: revisit the tower, enemy and upgrade registration steps after integration. Follow [AGENTS.md](../AGENTS.md) for invariants and verification.

## Add a tower

1. Add its definition under `towerTypes` in `public/configs/game.json`, following a similar tower. Check ID unions and Zod enums in `src/game/types/game.ts`, `src/game/configs/gameConfig.ts` and `src/game/configs/levelConfig.ts`; update each affected consumer rather than assuming the config alone registers a new type.
2. Trace placement and combat through `src/game/ecs/actions/towerActions.ts` and `src/game/ecs/systems/towerCombatSystem.ts`. For novel behavior, update the relevant simulation path and tests. Check shop, almanac, translations (`src/app/i18n/locales/`) and targeting UI for type-specific assumptions.
3. Wire model, pivots and muzzle settings using existing examples; inspect `src/render/entities/TowerModel.tsx` and `src/render/assets/models.ts`. Add new assets to the showcase and roster test; use [LOD baking](lod-baking.md) when applicable. Test config, behavior and visible placement/fire in the live game.

## Add an enemy

1. Add an `enemyTypes` entry in `public/configs/game.json`; update ID types and enums in `src/game/types/game.ts`, `src/game/configs/gameConfig.ts` and `src/game/configs/levelConfig.ts`. Add it to appropriate level waves.
2. Trace spawn and traits through `spawnLevelEnemy` in `src/game/ecs/actions/enemyActions.ts`; add systems and tests for new mechanics. Check almanac, editor choices and translations.
3. Wire the model in `src/render/assets/models.ts` and `src/render/entities/EnemyModel.tsx`; use `src/game/constants/enemyLocomotion.ts` for locomotion where applicable. Add assets to the showcase and roster test, and inspect in-game. See [LOD baking](lod-baking.md) for baked variants.

## Add a level

1. Create a JSON file under `public/configs/levels/` using an existing level and `src/game/configs/levelConfig.ts` as references. Define paths, waves, layout, metadata and optional boss; the editor at `/editor` can help author it. Wave caps default to the sum of the group counts. Set `spawnCap` to override the cap.
2. Register its ID in `src/game/configs/playableLevels.ts` (playable or non-playable as appropriate). The loader and service-worker precache derive IDs from that registry. Bump `LEVEL_CONFIG_CACHE_BUST` when changing existing level contents so returning clients receive the update.
3. Run `npm run lint:configs` and the level-file tests. Check path geometry, bounds, obstacles, wave assignments, picker and gameplay. See [sector descriptions](features.md#levels) for examples.

## Add an effect

1. Decide whether the effect is simulation-owned or view-only. For ECS effects, follow `src/game/ecs/actions/effectActions.ts`, `src/game/ecs/systems/applyEffectSystem.ts` and `src/render/systems/EffectSystem.tsx`; for event-driven feedback, follow a similar component in `src/render/entities/effects/`.
2. Use `useSimulationClock().getEffectTime(rawNow)` for gameplay burst lifetimes and `getEffectProgress` for normalized age. Keep completion independent of visibility and of the reduced-motion pose. Use the existing view clock for visuals intentionally paced in view time.
3. Use `sampleEffectDetail` with `useLodMode`. Sample once for short bursts and pass the previous tier for continuous cues. Keep the primary signal readable at every tier and under reduced motion. `BurstEffects` and `Effect` support the four combat silhouettes and their shared debris batch. Pass the event kind and color explicitly.
4. Share immutable geometry and textures. Use `emissiveMaterialProps` for depth-tested transparent meshes and choose alpha or additive blending to match the layer. Own animated opacity and uniforms per effect or store them per instance in a batch. Dispose owned resources at teardown. Follow the [R3F rules](../.agents/rules/react-three-fiber.md).
5. Add tests for behavioral boundaries and inspect stills and motion as required by [effects and assets](../.agents/rules/effects-and-assets.md). Add new visual assets to the showcase and roster test.

## Add an enemy upgrade

1. Add its tier configuration in `public/configs/game.json`; update ID types and schema enums in `src/game/types/game.ts`, `src/game/configs/gameConfig.ts` and `src/game/configs/levelConfig.ts`.
2. Trace choice and application through `src/game/ecs/actions/upgradeActions.ts`, `src/app/hooks/useUpgradesSystem.ts` and `src/game/mechanics/enemyUpgradeTierEffects.ts`. Add the gameplay effect in the appropriate system, preserving tier replacement and reward behavior where relevant.
3. Update upgrade UI, almanac, translations and visuals as applicable (`src/render/entities/effects/UpgradeEffect.tsx`). Test choice, application, stacking and any visual feedback.
