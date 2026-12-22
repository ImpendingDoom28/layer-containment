# Tower Defense Game

A 3D tower defense game built with React, Tailwind CSS, and React Three Fiber.

## Features

### Gameplay

- **Tile-based tower placement** — click tiles to place towers; invalid path placement shows a red tower preview, and while a tower is selected the hovered tile also shows a range ring
- **Tower placement effect** — placed towers drop in from above on an ease-in fall, take one hard push on landing (compress once, no rebound), and kick up a dust burst; the tower is inert (cannot fire or track) until the drop settles. Runs by `useFrame` mutation on the pause-aware simulation clock, freezes on pause, and is skipped under `prefers-reduced-motion` (the tower simply appears landed). Dust is driven by the `TOWER_PLACED` event, delayed by the drop duration
- **Comet portal reveal** — when a level loads, a comet streaks in and strikes the planet where each spawn portal sits; each comet descends from its own random bearing. The portal is hidden during the flight, then grows out of the scorch on impact (flat crack → ring over ~1 s) with an expanding scorch ring, fireball, and rock shards. The comet is a flat-shaded, jittered low-poly rock that tumbles as it falls, with a flickering white-hot fire at its leading tip. Orchestrated by `src/components/entities/effects/CometStrike.tsx` on the `LEVEL_ENTERED` event; a stale id from a previous level load is ignored
- **Living energy veins** — one-shot vein pulses at randomised surface positions light the planet's crack network (`planetCrackField`, the same field the regolith shaders carve) as a wave sweeps outward from the centre, then the light drains back out. The pulse field is a JS port (`src/utils/planetVeins.ts`) of the same world-space shader field, so the glow rides through the surface's recesses; burst positions/sizes/timings are re-rolled per level load. Rendered by one always-mounted additive shader sphere (`src/components/entities/effects/PlanetVeins.tsx`)
- **Combat juice** — `+$N` floats on kills, enemies flash white when hit (per-enemy overlay so same-colored units don't light up together), and a dual-ring burst plays on death. Pooled camera-facing sprites and a capped burst list keep it cheap at peak counts
- **Rocket explosion AoE** — a BRL rocket detonates with a quick fireball plus a faint additive shockwave ring that expands exactly to the blast radius (`aoeRadius`), so the visible splash matches the damage area. Driven by the `PROJECTILE_HIT` event; the fireball is skipped under `prefers-reduced-motion`
- **Enemy locomotion** — enemy bodies animate via ECS: `src/constants/enemyLocomotion.ts` maps each type to a recipe (bob amplitude, phase seeded by enemy id), resolved onto the `EnemyLocomotion` trait and rendered by the wrapper on the sim clock. Troop and medic walk by swinging their GLB hip pivots; the Wraith hover-bobs; the Splitter's colony breathes on a ±3% loop and gets a squash-stretch death anticipation (~0.28 s window, `requestEnemyDeath.requestedAt`) so the split lands on the pop. Freezes on pause, rest pose under `prefers-reduced-motion`
- **Tower firing feedback** — each shot plays an additive muzzle flash at the barrel tip and a one-shot barrel recoil (barrel node kicks back along the muzzle axis, then springs back), driven by `TOWER_FIRE`. Skipped under `prefers-reduced-motion`
- **Tower idle animation** — between shots the turret (or the relay's pulse array) sweeps a slow ±16° scan around its last aim, bobs gently, and breathes its emissive accents. Slow sines on the sim clock with a per-tower golden-angle phase offset, driven by one shared `useFrame` over a registry filled on model load. The scan holds while a target is live and fades in ~1.2 s after a tower goes idle. Per-tower emissive material clones keep the breathing independent; the animated subtrees are excluded from the culling staleness snapshot. Freezes on pause, skipped under `prefers-reduced-motion`
- **Projectile trails** — in-flight projectiles leave a fading streak: one extra instanced slot per projectile (stretched sphere along travel direction, speed-scaled), tinted with the tower color. The head-to-tail fade is a shader patch (`src/utils/instancedTrailFadePatch.ts`); beams and chain bolts get no trail. Skipped under `prefers-reduced-motion`
- **Chain lightning** — the Chain tower fires a slow, creeping bolt drawn as a real jagged branching arc (fat-line core + additive glow via `LineSegments2`, from a small fixed pool). Segment endpoints re-roll every sim frame so the channel crackles. The head homes on the target's current position at the tower's projectile speed; each struck enemy extends the channel with a new leg (tower → e1 → e2 → …) in real time. On the last enemy the channel holds a short end flash and vanishes; damage is unchanged. The bolt carries a small real `THREE.PointLight` from a fixed pool (lights can't be instanced)
- **ECS-backed visual effects** — spawn and end-of-path ring bursts are koota entities (`IsEffect` tag + `Effect` trait + `Position`); callers raise a short-lived `spawnEffectRequest` via `effectActions.requestSpawnEffect`, an apply system creates the entity, `EffectSystem` renders via `useQuery`, and the entity is destroyed when the animation ends — the world is the single source of truth
- **Denied-action feedback** — an invalid placement (unaffordable or blocked tile) shakes the camera and the shop row and plays a short noise cue; the shop row also shakes when an unaffordable card is tapped. Skipped under `prefers-reduced-motion`
- **Denied placement "X"** — a blocked-tile rejection stamps a bright red "X" above the tile for ~0.5 s, lifted above whatever occupies the tile. One additive shader plane (two rounded strokes from `uProgress`) mounted only for the effect's duration, raycast-disabled, driven by the sim clock and the `UI_ACTION_DENIED` event (which carries the tile's flat-field `worldPosition` for `blocked_tile` denials). Under `prefers-reduced-motion` it holds a static pose
- **Micro camera punch** — a tiny kick toward the blast on AoE/BRL detonation and a stronger kick when the base takes damage (paired with a red screen-edge vignette, `HUDBaseDamageFlash`), reusing the denied-action shake machinery. Driven by `PROJECTILE_EXPLOSION` / `BASE_DAMAGE_TAKEN` events; skipped under `prefers-reduced-motion`
- **Money counter tween** — the HUD money number eases to its new value over ~250 ms (cubic ease-out, retargets when interrupted) and briefly recolors gold/red via a pure-DOM CSS filter animation driven by the `MONEY_CHANGED` event. The card reads money straight from the level store. Snaps under `prefers-reduced-motion`
- **Generic toast pill** — `UIPillToast` (`src/components/ui`): icon + one line, optional dismiss button; desktop bottom-right, mobile top-center. Presentational only, one slot at a time. `HUDUpdateNotice` maps the update store onto it ("Updating...", "couldn't update", "new version ready")
- **Six tower types**:
  - Basic: fast single-target (nearest enemy)
  - Slow: slows enemies on hit
  - BRL (Ballistic Rocket Launcher): ballistic arc from a rotating launcher tube, area damage on impact; long-range with a minimum effective range — only fires at targets 2.5–5 tiles away, and the no-fire inner disc is shaded when the tower is selected or hovered
  - Laser: piercing beam hitting multiple enemies in a line (furthest enemy)
  - Relay: buffs edge-adjacent combat towers (+damage, +range; stacks with diminishing returns); does not attack, and the placement preview highlights neighbor tiles holding a combat tower
  - Chain Lightning: first hit on the primary target, then up to three more enemies in order, each hop dealing 15% less damage than the previous
- **Seven enemy types**:
  - Troop: balanced stats
  - Wraith: fast, lower health
  - Tankee: slow, heavily armored, causes more health loss
  - R&H drone (formerly "Medic"): periodically heals nearby allies (not itself); pause-aware; a ring burst plays on heal
  - Splitter: on death bursts into 2–4 weaker shrapnel (no gold) spawned at a small random offset along the path, so the cluster spreads instead of stacking. ECS-backed (`splitRequest` → `EnemySplitSystem`); children never carry the `split` config, so the swarm is bounded to one generation. Only in in-game levels, not the menu scene
  - Phantom: cycles between solid (vulnerable, slow) and phased (invulnerable, faster) windows on a timer (3 s / 2 s, configurable); `damageEnemy` drops every hit while phased. Koota `EnemyPhase` trait toggled by `PhaseSystem`; telegraph is a breathing purple glow shell plus body fade. A boss carrying the behavior gets its state and a flip countdown on the boss bar via a DOM-side bridge
  - Corrupter: projects a radius-2.5 field (configurable) that disables any tower inside it — it neither fires nor tracks. Pure ECS: `runCorrupterAuraSystem` (wired after enemy movement, deliberately outside the `canResolveGameplay` gate) sets/clears an `IsDisabled` tag; the combat system's disabled gate does the rest. The ring is a running fat-line current with a tapered tail and forks, flickering at 36 Hz; disabled towers render dimmed with blue discharge arcs (`TowerDischargeFX`) off a shared `useQuery(IsTower, IsDisabled)`. Appears in Sector 4 (waves 5–7)
- **Enemy wave system** — 7+ waves of increasing difficulty with configurable compositions
- **Per-portal enemy assignment** — a wave's enemy group can be pinned to a portal (`pathIndex` in the level JSON, editable in the Level Creator); unpinned groups split evenly (remainder to earlier portals). The next-wave preview above each portal lists exactly what will emerge from it
- **Portal spawn-in animation** — portal-born enemies scale up from a point at the portal's mouth (0.25 s, cubic ease-out) and fade in, shifted along the surface normal by `(1 − scale) · (0.5 − size/2)` so the enemy materializes at the portal center and eases to its walking rest. Runs on the sim clock (a sim-time stamp per enemy, no React state); the fade rides on per-instance material clones, restored and disposed on settle. Only portal-born enemies pop (splitter children spawn mid-path); `prefers-reduced-motion` users get the rest pose
- **Enemy-sized portals** — each portal sizes itself to the *next* enemy queued for it (bosses excluded, via `runPortalNextEnemySizeSystem`). The wave system pre-builds the next wave's spawn queue during the build phase and reuses it when the wave starts, so preview and spawns always agree. The size mapping (`enemySize * 3 - 0.2`, clamped 0.7–1.35) scales the portal group uniformly, eased per frame, composed with the comet reveal; a portal with no upcoming enemy sits at default size
- **Level creator** — `/editor` route with a mode rail, contextual inspector, and unified publish flow: place buildings, draw paths, paint water bodies and canyon tiles, configure waves, export schema-compatible JSON. WYSIWYG sphere preview on the same planet as the game, with editable tiles as a thin slab layer (canyon slabs keep an invisible surface-level hitbox)
- **Level locking** — levels unlock in order; beating one records it in localStorage (`containment-layer-levels-unlocked`, highest registry index cleared; the record only advances). Locked levels render dimmed with a padlock and a `disabled` card. The flag is read on every picker open; missing/throwing localStorage keeps only the first level unlocked. The victory screen's Next Level button still starts the following level directly
- **Economy** — earn money by killing enemies, spend it on towers
- **Tower management** — click placed towers to view info and sell. A tower placed during the current build phase refunds its full price; once a wave starts (or for pre-placed towers) the standard 75% (`towerSellPriceMultiplier`) applies. Selling plays a poof burst and a green `+$N` refund float via the `TOWER_SOLD` event
- **Tower selection focus dim** — selecting a tower dims everything outside its range via one fullscreen overlay (`src/components/entities/effects/FocusDim.tsx`) whose shader reconstructs the camera ray and tests it against the tower's real range disc, so the dim tracks the ring at any tilt. Soft-edged, ~250 ms fade; purely view-side (works while paused); re-reads the effective range so relay buffs apply. Skipped under `prefers-reduced-motion` (snaps)
- **Range ring light wall** — the range marker's top edge is an animated light wall: a traveling swell made of two counter-rotating sine components (3-crest swell + 7-crest ripple), sharpened to pointy crests, flowing on the sim clock. One merged `BufferGeometry` per distinct range (`src/components/entities/effects/RangeFadeWall.tsx`), RGBA vertex colors, additive material, mutated in place per frame; phases and shimmer are deterministic per range. `GamePage` mounts hidden prewarm stand-ins so the shaders compile during the loading screen
- **Audio** — adjustable master/SFX/music/ambient volume; gameplay SFX use Web Audio spatialization, UI sounds stay non-spatial
- **Rebindable controls** — Settings → Controls lists the player-facing bindings; click a row and press a key (or chord) to rebind, Escape cancels, Reset restores defaults. Physical key codes (layout-independent), persisted to localStorage
- **Control schemes** — Keyboard (WASD) and Touch (mobile) presets; switching a scheme resets the binding set to that preset. On a mobile viewport with the Touch scheme, an on-screen D-pad (bottom-right) drives the camera and a two-finger pinch zooms
- **Fixed top-down camera** — fixed tilted top-down view (45° pitch, 150° yaw); Q/E are gone. Scroll wheel / trackpad pinch / touch pinch ease the camera height between 5 and 15 units; cursor-to-screen-border panning with a 40 px ramp (diagonals normalized, horizontal component sped up). Pan and zoom stay live while paused and off over HUD camera-block areas. Zoom inherits the radial motion blur; under `prefers-reduced-motion` the zoom snaps. Constants in `src/constants/cameraControls.ts`
- **First-run controls intro** — a "How to play" modal on first level start (shows current bindings); remembered in localStorage
- **Game over / victory animation** — the result modal fades/slides in with a subtle zoom and slides back out on restart/menu; final stats stay frozen during the exit and interaction is blocked while it animates
- **Next Level button** — on victory, the primary action starts the next level in `PLAYABLE_LEVEL_IDS` with its own starting health, clearing upgrades and wave-readiness state. Hidden on defeat and on the final level
- **End-of-run stats** — the result screen reports Total Earned (kill rewards only) and a per-tower-type table (`UITable`) with Damage, Spent, and Kills (per-enemy breakdown). ECS-backed: actions raise short-lived receipt entities that a `StatsSystem` folds into one per-run `IsStats` entity; `RunEnded` is tagged and folded before the result screen reads its snapshot. The stats entity spawns on run start and is destroyed on returning to the menu
- **Wave controls** — start waves early or wait for automatic progression
- **Quest system** — levels declare main objectives and bonus quests in their JSON (`quests`), tracked live by one generic engine. A quest is a `labelKey`/`labelParams` plus `counters` built from live counters (`wavesStarted`, `towersPlaced`, `towersSold`, `kills`, `killsByType.<type>`, `totalGoldEarned`, a `leaks` cap, `victory`, `runOver`), accumulated from game events by `useQuestStore`; `getQuestProgress` (`src/core/quests/evaluateQuests.ts`) resolves `current/target/complete/failed`. A `deferred` quest settles only at the end of the run (holds while the condition is met, fails immediately if broken) — covering "let no more than N enemies through" on a win. The HUD shows a quest card under the game stats card, and the enlarged result modal shows the final verdict from a frozen snapshot
- **Time-dilation pause** — pausing eases the world to stillness over ~200 ms and resumes with a matching ramp; game logic still freezes hard instantly, and projectile hits / end-of-path damage are deferred until resume. `prefers-reduced-motion` snaps
- **Last-enemy slow-mo beat** — when the last enemy of a wave dies, the world eases to 0.3× for ~500 ms wall time before the upgrade gate opens, reusing the pause time-dilation machinery (a `WAVE_CLEARED` event opens a rate-limited segment). The wave completion delay is extended by the beat's sim-time budget so the gate opens as the beat ends; a real pause owns the clock from the instant it starts. Under `prefers-reduced-motion` the scale snaps

### Graphics & rendering

- **3D graphics** — React Three Fiber throughout
- **Planet-surface regolith texture** — land tiles and the ground sphere share one procedural regolith field (`src/utils/terrainNoise.ts`), sampled in world-space XZ, so tile tops, slab sides, the exposed planet ring, and the path read as one continuous surface with no seams and no texture asset. The field paints tonal mottling, grain, mineral specks, grit, and a subtle tile-edge seam; it modulates roughness and bumps the fragment normal against the FBM's analytic gradient plus a coarse relief height field (gentle dunes under the directional light). Purely shading — the gameplay surface stays flat. The shared field also carries the planet's crack lines (`planetCrackField`), a thresholded FBM used by the veins effect
- **Worn-stone path surface** — the path's two materials carry a procedural worn-stone surface (`src/utils/pathMaterial.ts`): tonal mottling, FBM grain, specks, grit — all in world-space XZ, shared across chunks with no seams. The grain modulates roughness and the normal is perturbed against the field's analytic gradient (tested against finite differences); speck masks are band-limited so they don't flicker. Tint extremes derive from the base gray tokens; one GLSL program is shared (`customProgramCacheKey`)
- **Terrain** — buildable land tiles use the procedural regolith surface plus sparse 3D rubble props (six concrete-fragment GLB variants, deterministic per-tile randomizer from `hashGrid2D`, one instanced mesh per variant; the old box props are the load-failure fallback); the level editor matches
- **Animated water** — water ripples as real geometry: an `onBeforeCompile` patch modulates the standard material with an organic wave field (4 sines + drifting FBM, world-space XZ), animating emissive, tint, roughness, and the surface normal (central differences of the height field). The vertex shader displaces the top surface along the tile's radial normal, and `isWater` tiles sit recessed below the land plane (mid-swell 0.025 under the flush shore) with subdivided top faces (8×8) so the swell has real parallax; `Water` body meshes swell too. Only the top face and side top ring move, keeping the mesh watertight
- **Water tile variants (9-tile scheme)** — a water tile can be the full tile, four straight halves (N/E/S/W), or four corner triangles (NW/NE/SE/SW), stored as an optional `variant` (`full` default, no migration). Render-only: occupancy and blockage rules are unchanged. A partial tile renders as two slabs partitioning the tile (recessed animated water + shore-level land) with a full-tile pointer target; geometries cached per (variant, size). The editor's Water tool gains a 3×3 footprint palette with R-to-rotate. `level_testing.json` showcases all nine
- **Canyons and bridges** — levels can define non-buildable canyon tiles (`canyons` in the level JSON). A canyon renders as a real carved basin: a rectangle over the canyon is cut out of the ground sphere and filled by `CanyonBasin` — a vertex grid whose height drops to a flat bottom (`CANON_BASIN_DEPTH`) inside the canyon, eased back over a one-tile bank, plus a vertical cliff wall (lighter rock over the dark floor for legibility). A few bedrock boulders sit on the floor. The same bridge mechanic spans open water: the deck is flush with the path, and at level load waypoints over a bridgeable tile are baked to deck height, which enemy movement, tower aiming, and the path render all read
- **Flush board + recessed water basins** — land tiles sit flush with the ground sphere (the slab's top face is the sphere surface), so board and planet ring are one continuous plane; only the path keeps its slight raise. Each contiguous pool gets a recessed basin (`WaterBasin`, sharing the canyon bowl builders in `src/utils/basinMeshes.ts`): flat floor `WATER_BASIN_DEPTH` (0.08) below the surface, easing back over a `WATER_BASIN_RIM_FADE` (0.15) bank that hides under the neighboring tiles. The animated surface sits mid-swell at 0.025 below the shore. Basins are opt-in via the `waters` prop, so the level editor keeps its raised-slab water
- **Bloom post-processing** — a single `Bloom` pass (`src/components/scenes/shared/PostFX.tsx`) with a modest luminance threshold (~0.7 linear) at half resolution; on by default, toggleable in Settings → Quality (persists). Auto-disabled on software WebGL renderers (`isSoftwareRenderer` probe), where the composer unmounts entirely
- **Radial blur on camera moves** — a streak blur smears the view along rays from the screen center while the camera moves (pan or zoom), easing strength up fast and down slower; a 9-tap `CONVOLUTION` effect (`src/components/scenes/shared/RadialBlurEffect.ts`) runs before Bloom and passes pixels through untouched at rest. Toggleable in Settings → Quality; skipped under `prefers-reduced-motion` and on software renderers
- **Shader skybox** — `src/components/scenes/shared/Skybox.tsx`: one gradient-shader sphere (lighter cyan-tinted horizon, darker overhead) and all stars in one `THREE.Points` draw call with per-star twinkle and slow parallax drift (single `uTime` uniform, matrix-frozen subtree). Star sizes scale from camera fov and pixel ratio
- **Real-time shadows** — the key light casts shadows (`src/components/scenes/shared/Light.tsx`): towers, enemies, rock props, buildings, and live projectiles `castShadow`; ground, tiles, water, and path `receiveShadow`. One 2048px map from an ortho camera sized to the level grid (PCF soft). Toggleable in Settings → Quality; auto-disabled on software renderers. Toggling flips `gl.shadowMap.enabled` at runtime
- **Hemisphere fill + rim lighting** — a cyan-tinted hemisphere light replaces the flat ambient fill (sky term above, neutral ground term below), plus a dim cool-blue directional rim light on the far side (no shadow) that silhouettes towers and enemies against the sky
- **Environment light bridge** — `Light.tsx` mounts a virtual light stage (drei `Environment` + four `Lightformer` panels) baked once into a cube map (`frames={1}`) as the scene's environment map, so the kit's metallic materials reflect the world's light instead of reading black. The same pass lifted the kit's near-black base colors into the cool-gray regolith family (`scripts/retune-kit-materials.py`); emissive accents and the phantom's phase-glow extras are untouched. Each retuned model bumps its `?v=` cache-buster
- **Horizon haze + contact grounding** — a faint `FogExp2` (dimmed toward the sky's cyan) softens the planet's far rim; every unit sits on a soft contact-shadow disc (`src/components/entities/effects/ContactShadow.tsx`, one shared texture + geometry, counter-scaled with the enemy's body)
- **Quality settings section** — graphics options (Bloom, Shadows) live in their own Settings → Quality section (`HUDSettingsQualitySection.tsx`), persisting to the same `containment-layer-settings-v1` store
- **3D model bodies for every enemy type** — all seven enemies render as GLB models under `public/assets/models/` (five extracted from the Tower Defense entities collection; the Phantom and Corrupter are generated by `scripts/generate-phantom-model.py` / `scripts/generate-corrupter-model.py`). Each is recentered, rescaled, and yawed along travel direction; rendered through the generic `ModelLoader` with per-enemy `HitFlash`. All GLBs preload at boot (`useGLTF.preload` in `src/constants/models.ts`); `ModelLoader` isolates each in its own Suspense + error boundary (fallback = colored sphere) so a failed load degrades only that enemy. All enemies of a type share one cached parse
- **3D model bodies for every tower type** — all six towers render as GLB models (`tower_basic` … `tower_chain`, ~890 KB total). The model's base is fitted to the tile footprint and recentered; the turret is a separate rotating node (see turret rotation below). The translucent placement preview is the model itself (50% ghost material; invalid drops tint red). The model URL lives in `public/configs/game.json` (`towerTypes.<type>.model`) and is preloaded once the config loads; the loading screen waits on both. The old primitive body is the load-failure fallback
- **3D model body for the player base** — `player_base.glb` (walled fortress with corner bastions, keep, and emissive health core), grounded at y=0, scaled to `BASE_MODEL_SCALE` (0.75×), yawed so the gate faces the path's approach. Preloaded at boot; frozen subtree (`freezeSubtree`) so its ~50 nodes skip per-frame matrix work. The primitive house is the load-failure fallback
- **3D model bodies for level buildings** — the level's `buildings` render as three procedural KIT-aesthetic GLBs (`building_box`, `building_cylinder`, `building_rubble`, baked by `scripts/generate-building-models.py`) with a deliberately dim breathing emissive accent (per-building phase via shared `BuildingIdleAnimation`). Each building is yawed up to ±15° (hashed from its id) and tinted deterministically; non-uniformly scaled to its `width`/`depth`/`height` so one model per shape fits every size. Preloaded at boot (`BUILDING_MODELS`)
- **Turret rotation and aim-gated firing** — the model's turret node (per-type name in the game config; the relay is excluded) rotates by a per-frame eased swing (`1 - exp(-8 · dt)`). A tower fires only when the barrel is within 15° (`TOWER_AIM_TOLERANCE`) of the target direction; with no enemy in range the turret holds its last aim. Shots, beam starts, and fire sounds leave the barrel tip (the muzzle point from the game config, transformed by the live node's `localToWorld`). With no turret node (loading or fallback), firing is gated by the logical yaw and the shot uses the centre emitter
- **`ModelLoader` (generic GLB loader)** — loads a GLB by URL through the shared `useGLTF` cache, extracts a named node, optionally applies a per-model `prepare` transform, and renders it as a `<primitive>` in its own Suspense boundary. Without `prepare` the node is cloned so instances never share a scene-graph parent. Adding a new model entity: point a `ModelLoader` at URL + node, pass its `prepare`, and (for enemies) wrap it in `HitFlash`
- **Model-derived hit marker** — the hit-flash is a copy of the enemy's own body re-pointed at a per-enemy transparent flash material, so the shape always matches the body. A generic `HitFlash` wrapper renders the body once, keeps a hidden deep-clone re-pointed at the flash material, and hands the marker to `Enemy` via a ref (rebuilt only when the rendered node changes; `dispose={null}` keeps shared buffers alive). Scale and peak opacity are per-enemy configurable (`hitFlash: { markerScale, peakOpacity }` in `game.json` or on a level's `boss` — the boss's override wins); default is a full-body shell at 0.65 peak opacity. Sector 2's Ferryman uses `{ markerScale: 1, peakOpacity: 0.28 }`
- **Frustum culling for entities** — enemy and tower groups are culled against the camera each frame (2-unit hysteresis margin); `visible` toggling doesn't remount or affect raycasting. The bounding sphere is measured once per group and re-measured when a descendant's transform changes (cheap per-group transform snapshot comparison). The view frustum is shared across culled objects and rebuilt only when the camera moves. The preview tower is exempt. The board's pick surface (`src/components/scenes/shared/BoardPickSurface.tsx`) drops clicks whose pointer travelled more than 2 px, and a pinch-zoom arms a self-clearing one-shot suppression so the pinch's pointerup never places a tower

### App & infrastructure

- **JSON-based configuration** — game settings, tower stats, and level data in JSON files
- **Explicit loading flow** — the full-screen loading HUD stays up until configs load, shaders compile, and every 3D model GLB is loaded ("Loading models…"), so the first visible frame is fully populated. Model readiness is tracked in `src/constants/models.ts` (`getAreModelsLoaded`) with a 15 s cap and per-model fallback on failure; a shared `useLoadingTransition` hook keeps the overlay mounted until its exit finishes
- **Simulation vs React frame order** — wave spawning, tower combat, and instanced projectiles read `useGameStore.getState()` inside `useFrame` so gameplay matches Zustand immediately after tab visibility changes
- **Desktop app (Electron)** — packaged for Windows (NSIS/portable), macOS (dmg/app), and Linux (AppImage/deb). The packaged app serves the built `dist/` from a loopback HTTP server (`http://127.0.0.1`, random port) instead of `file://`, so Web Workers, config fetches, and WebGL behave like the web build. The renderer stays fully sandboxed; links open in the OS browser
- **PWA** — `public/manifest.webmanifest` declares the app identity and 192/512px icons; `index.html` links the manifest plus `apple-touch-icon` and `theme-color`. A service worker (`public/sw.js`) gives a versioned, always-bootable offline shell: it precaches the whole build into versioned caches (a version is a FNV-1a hash of the deploy's URL set) and serves only fully-cached current-version shells, with cache-first assets and a network fallback that back-fills. A new deploy is adopted only once fully precached, so a broken deploy can't leave a dead page. On every boot the app pings the worker (`check-for-update`); a differing version is precached in the background under a 30 s hard timeout, with the reply delivered on the `ServiceWorkerContainer` and handled by `src/core/pwa/updateCheck.ts`: menu → auto-reload; mid-run → "new version ready" toast, reload on return to menu; timeout/abort → dismissible "couldn't update" toast, retry next launch (an unreachable network reads as up-to-date). The main E2E suite stands this boot check down under automation
- **Playwright smoke coverage** — canvas-aware E2E tests cover menu-to-game flow, first-tower placement, first-wave start, and editor route loading; a separate PWA suite (`npm run test:e2e:pwa`, run against `vite preview` because service workers need a production build) verifies the manifest, icon delivery, and service worker registration
- **Difficulty selection** — Easy / Normal / Hard tiers shift the whole experience at level-load time, not just damage. A segmented control in the level picker (and a select in Settings → General) picks the tier; global and persisted. Level JSONs stay difficulty-agnostic: a load-time transform (`src/core/configs/difficultyTransform.ts`, driven by `public/configs/difficulty.json`) applies the tier's multipliers to starting gold and HQ health, enemy health/speed/reward, boss base health, leak-cap quests (Easy +2 loose, Hard −1 strict, min 1), and the Empower gold bonus (disabled on Easy). Easy keeps the build-phase full refund; Hard turns it off. Changing the tier mid-run applies to the next level load. Multiplier table in `docs/difficulty-design.md`
- **Localization (i18next)** — all in-game UI text goes through locale keys; a language selector in Settings → General switches live. English is the default, Russian the first alternate; the choice persists and is applied before first render. Locales live in `src/core/i18n/locales/` — `en` is the reference shape (`as const`) driving TypeScript-checked `t()` keys, and locale parity tests validate new languages against it. Plurals follow i18next suffix rules. React components use `useTranslation`; R3F canvas components use `useTranslationInCanvas`; non-React code uses the `i18n` singleton
- **Mobile support** — below the 768px `md` breakpoint: the shop becomes a horizontally scrollable bottom bar of compact 3D-preview buttons, the money/health/wave HUD collapses into a compact top strip (start-wave and game-menu buttons inside it), side panels go full-width, and the game-over stats wrap. `useIsMobile` (`src/core/hooks/useIsMobile.ts`) mirrors the `md` breakpoint; the page tracks mobile chrome via `100dvh`
- **Main menu** — editorial-style start screen with left-rail navigation, large typography, slide-in transitions, and optional GitHub icon (`VITE_REPOSITORY_URL` in `.env`). Behind the ambient enemies it renders the same `level_main` planet tiles as the in-game scene (purely visual)
- **Logo** — SVG mark (`public/logo.svg` full tile, `public/logo-mark.svg` transparent mark): a containment reticle with four hourglass-shaped layer plates pinching toward an orange core, matching `--primary-hex`. Set as the favicon in `index.html`
- **Menu parallax** — in the main menu and pause menu, the tilted panels follow the cursor with an eased rotation/shift and their canvas-side edge lifts toward the viewer. Off during gameplay, on mobile (below `md`), and under `prefers-reduced-motion`
- **Almanac** — reference panel with three tabs: Enemies (bestiary tracking discovered types, persisting to localStorage), Towers (cost, damage, range, fire rate, targeting, traits), and Upgrades (effect + gold bonus). Discovery also drives the in-game next-wave preview (undiscovered enemies show as masked "???" entries); a boss wave shows the boss as a distinct red row with its upgrade-scaled HP
- **3D asset showcase (`/testing-level`)** — a non-playable route displaying the whole 3D roster at once (every enemy, tower + projectile, buildings, water bodies, path with portal and end building) laid out on a 20×20 board. Loads through the same `LevelSystem` pipeline (`level_testing.json`) but skips `EntitiesSystem`, so everything renders as a frozen snapshot. Static projectiles are drawn by `StaticProjectiles` mirroring the in-game pool shapes. Every enemy upgrade is showcased at all its tiers, plus a reinforcements row of showcase portals (tiers 1–3). The Corrupter stands inside its own aura field next to a Chain tower in its disabled state (`runCorrupterAuraSystem` runs once at load). A `PerspectiveCamera` + drei `OrbitControls` frame the board. Reachable via `/testing-level`; a "Testing Level" button also appears in the main menu, but only in dev builds

## Getting Started

### Installation

```bash
npm install
```

### Development

```bash
npm run dev
```

The game will be available at `http://localhost:5173`

### Desktop (Electron)

The game also runs as a desktop application via Electron.

```bash
# Dev: Vite dev server + Electron window (hot reload)
npm run dev:desktop

# Package for the current platform (produces an unpacked app in release/)
npm run build:desktop

# Build installers for the current platform / a specific platform
npm run dist        # current platform
npm run dist:win    # Windows NSIS installer + portable
npm run dist:mac    # macOS dmg + app (must run on macOS)
npm run dist:linux  # Linux AppImage + deb

# Test the packaged build without installing it
npm run run:desktop             # build (if missing) + launch the packaged binary
npm run run:desktop -- --rebuild
npm run smoke:desktop           # boots the app (repo build, `electron .`)
                                # and plays through menu -> tower -> first wave
npm run smoke:desktop -- --unpacked --no-sandbox
                                # smoke the *packaged* executable from release/.
                                # On headless machines add chromium flags, e.g.
                                # `--disable-gpu --use-angle=swiftshader` (CI does this)
```

Notes:

- The packaged app serves the built `dist/` from a loopback HTTP server (`http://127.0.0.1`, random port) rather than `file://`. This gives the renderer a real origin, which is required for Web Workers (the background game loop mounts on the main menu) — under `file://` they cannot start and the game is stuck on the "Preparing graphics" loading screen. The server is loopback-only and needs no `webSecurity` relaxation.
- `npm run dev:desktop` starts the Vite dev server itself if one is not already running at `http://localhost:5173` (reusing an existing one), so the game hot-reloads while you develop.
- F12 toggles the DevTools in the desktop app.
- **Crash diagnostics**: every renderer console message, failed load, and uncaught error is appended to `game.log` in the app's user-data folder — macOS: `~/Library/Application Support/Layer Containment/game.log`, Windows: `%APPDATA%/Layer Containment/game.log`, Linux: `~/.config/Layer Containment/game.log` (with `dev:desktop` the folder is `containment-layer`). Uncaught renderer errors and renderer-process crashes also pop up a dialog with the error and the log path.
- The desktop app icon is `public/logo.svg` — electron-builder converts it into the per-platform app icons at build time (macOS `.icns`, Windows `.ico`, Linux freedesktop `scalable/`). No separate icon asset to maintain.
- CI (`.github/workflows/desktop.yml`) builds the web app and typechecks the Electron main process on every PR; the full installer packaging for Windows, macOS, and Linux (plus `smoke:desktop` against the packaged app) runs on pushes to `master` and manual dispatches.
- Distributing through Steam: publish the per-platform installer builds as a Steam app via the Steamworks SDK. No signing/notarization is configured yet — add code-signing certificates to CI before publishing to notarized macOS builds or Steam.

### Playwright E2E

```bash
npm run test:e2e
```

The Playwright config targets `http://localhost:5173`, reuses an existing local dev server when one is running, and otherwise starts `npm run dev` automatically. In CI it serves the built `dist/` with `vite preview` (no dev-server transforms, no second build for the PWA suite). CI runs a single worker with one retry: two Chromium instances on the GPU-less runner (SwiftShader) starve each other, so parallelism buys nothing there. Canvas interactions use a fixed `1280x720` viewport with shared coordinate fixtures from `tests/e2e/fixtures/canvasPoints.ts`.

In CI the suite is split across a 4-way matrix (`--shard i/4`), each shard its own single-worker job, so the serial run drops to roughly a quarter of the wall time while every test still runs exactly once. Each shard emits a Playwright **blob** report (the HTML reporter can't be merged across shards); an `e2e-report` job then runs `playwright merge-reports --reporter html` over the shard blobs into one combined HTML artifact.

Every spec imports `test`/`expect` from `tests/e2e/test.ts`, which injects `window.__SIM_SPEED__ = 20` before page scripts run: the session then advances simulation time 20× per wall second (sub-ticked in `GameSessionSystem` so nothing tunnels), which keeps the wave-completion tests — bound by simulation time on the SwiftShader runner — fast. The production path is untouched when the flag is absent (`SIM_SPEED = 1`). The navigation fixture (`tests/e2e/fixtures/navigation.ts`) waits for the real "menu is ready" state (loading overlay gone, Play button visible, 30 s timeouts) instead of a fixed 2-second sleep.

A separate PWA suite verifies the manifest, icon delivery, service worker registration, and the versioned offline cache + background update flow:

```bash
npm run test:e2e:pwa
```

It runs against a production build (`vite preview` on port 5198, built and started automatically) because the service worker only registers in production builds on secure origins — the dev-server suite excludes `pwa.spec.ts` for the same reason.

The update tests simulate a deploy by swapping the served `index.html` (via a Playwright route) for one with a new asset URL, so its version differs from the installed shell. They then assert the real behavior: a navigation still boots the fully-cached old shell; a background update precaches the new version and auto-reloads into it in the menu; a slow update (fresh index fetch delayed past the 30 s budget) aborts and shows a dismissible "couldn't update" toast that re-appears on the next launch; and an update completing mid-run shows a "new version ready" toast and only reloads once the player returns to the menu.

### Vitest + RTTR Unit Tests

```bash
npm run test:unit
```

Vitest runs React Three Fiber unit tests with `@react-three/test-renderer` without a real browser or WebGL context. Use these tests for focused scene-graph and `useFrame` behavior; keep Playwright for full app, routing, HUD, and canvas interaction flows.

### Build

```bash
npm run build
```

### Commit Conventions

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) — `type(scope): subject`, e.g. `feat(towers): add slow tower` or `fix(levels): stop wave counter drifting`.

- **Type**: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`.
- **Scope** (optional): the affected area, kebab-case — `levels`, `towers`, `hud`, `ecs`, `stats`, `main-menu`, …
- **Subject**: imperative mood, no trailing period, ~72 chars (the hook enforces a 100-char header limit).

Enforcement is two-tiered:

1. **Local** — a [`husky`](https://typicode.github.io/husky/) `commit-msg` hook runs [commitlint](https://commitlint.js.org/) (`npm run lint:commit`) on every commit. The rules live in [`commitlint.config.mjs`](commitlint.config.mjs).
2. **CI** — a [GitHub Actions](.github/workflows/ci.yml) job re-checks every PR's commit messages with commitlint as a backstop.

To lint a single commit by hand: `npx commitlint --last`, or pipe a message: `echo "feat: x" | npx commitlint`.

### Branch Naming

All branches must start with `feature/`, `bugfix/`, `ci/`, `refactor/` or `chore/` — e.g. `feature/slow-tower` (note `feature/`, not `feat/`). The mainline `master` is the only exception. Enforced locally by the `husky` `pre-push` hook; ref deletions, tags, and pushes to `master` are not affected.

### Pre-push Verification (husky)

The `pre-push` hook validates the branch names being pushed, then runs `npm run verify` (build + unit + e2e) before a push, but only when the push could affect the app. It diffs the refs you push against their previous remote state (for a new branch, against the merge base with `master`) and skips verify when every changed file is non-code: all `*.md` files, `docs/`, `package-lock.json` (alone), and other generated/log files. Any change to source or app config (`.ts`, `.tsx`, `.js`, `.css`, `.html`, …) runs the full verify. Ref deletions skip too. When the hook cannot determine the changed files, it verifies.

```bash
# docs-only push: verify is skipped
git commit -am "docs: update README" && git push   # → skip message
```

### Live Browser Checks (for AI agents)

Agents can verify the app in a browser (any browser MCP works, or Playwright for scripted checks):

1. Assume the dev server is already started
2. Open `http://localhost:5173`
3. Wait for the main menu or game HUD to render
4. Perform smoke checks (e.g. click Play, place a tower, start a wave)

The dev server uses a fixed port (`5173`) and `strictPort: true`, so the URL is always predictable.

## How to Play

1. **Start the game**: Click "Play" on the main menu to enter the game
2. **View the almanac**: Click "Almanac" — the Enemies tab shows discovered enemies (undiscovered show as silhouettes); the Towers and Upgrades tabs list every tower and upgrade with their stats
3. **Select a tower**: Click a tower in the shop (bottom-left panel; each button shows the tower's 3D model with its price)
4. **Place towers**: Click a tile to place the selected tower (cannot place on paths or occupied tiles)
5. **Manage towers**: Click a placed tower to view its stats and sell it if needed
6. **Start the first wave**: Click "Start next wave" to begin (gives you time to place towers first)
7. **Defend**: Towers automatically target and shoot at enemies based on their targeting mode
8. **Continue waves**: After each wave is cleared, click "Start next wave" when you're ready
9. **Survive**: Defend against the waves without losing all your health
10. **Win**: Complete all waves to win the game

## Controls

- **Mouse**:
  - Click tiles to place selected towers
  - Click placed towers to select/view info
  - Scroll wheel / trackpad pinch (macOS): zoom the camera in and out
  - Move the cursor to a screen edge or corner: pan the camera in that direction (diagonals included)
- **WASD** (and arrow keys): Move the camera
- **ESC**: Deselect tower or open game menu
- **Space**: Pause/Resume game
- **1–6**: Select the corresponding tower from the shop (press the same key again to deselect). The mapping follows the shop's cost order; each shop button shows its hotkey badge. All six bindings are rebindable in **Settings → Controls**
- All keyboard controls are rebindable in **Settings → Controls** (defaults listed above; changes persist across sessions)
- **Control schemes**: **Settings → Controls** has a scheme switcher — **Keyboard** (WASD) and **Touch (mobile)** (numpad-style number row: 8/2 = forward/backward, 4/6 = left/right). On touch screens with the Touch scheme, a **D-pad** (bottom-right) drives the same camera moves (hold to move, release to stop) and a two-finger pinch on the board zooms. Switching schemes resets the bindings to that preset; per-key rebinding still works afterwards

## Game Mechanics

- **Money**: Start with $10,000, earn more by killing enemies (rewards vary by enemy type)
- **Health**: Start with 20 health, lose health when enemies reach the end (amount varies by enemy type)
- **Waves**: multiple waves with increasing difficulty, each containing multiple enemy types
  - Every wave is started manually: the "Start next wave" button appears before the first wave and after each wave is fully cleared
- **Tower Types**: each tower has unique stats:
  - **Basic Tower**: $50, 20 damage, 2.5 range, 1s fire rate
  - **Slow Tower**: $80, 10 damage, 3 range, 0.8s fire rate, slows enemies by 60% for 2s
  - **BRL (Ballistic Rocket Launcher)**: $125, 50 damage, 5 range (2.5–5, minimum effective range), 4s fire rate, 1.5 radius area damage
  - **Laser Tower**: $150, 30 damage, 4.5 range, 2s fire rate, pierces up to 5 enemies
- **Tower Selling**: towers placed in the current build phase (no wave active when placed, and no wave started since) sell for their full purchase price; once a wave starts they — like towers placed during an active wave and level pre-placed towers — sell for the configured fraction of their cost (`towerSellPriceMultiplier`, 75%)
- **Targeting**: each attacking tower has a targeting strategy — **Nearest**, **Furthest**, **Lowest HP**, **Highest HP**, or **Focused** (keeps firing its last target while it stays in range and in line of sight, falling back to the nearest candidate otherwise). The default per tower comes from the game config; you can change any placed tower's strategy from its info panel (select the tower, then use the Targeting carousel)
- **Projectile Types**: single-target, area-of-effect, and piercing beam projectiles
- **Audio**: adjustable volume controls for master, SFX, music, and ambient sounds
- **Almanac**:
  - Accessed from the main menu, with a tab selector for the three sections
  - **Enemies** tab: undiscovered enemies appear as silhouettes with "???" names, revealed when you encounter them; discovery persists via localStorage
  - **Towers** tab: lists every tower with cost, damage, range, fire rate, targeting, and type-specific traits (slow, area, pierce, neighbor buff, chain)
  - **Upgrades** tab: lists every enemy upgrade with its effect and gold bonus
- **Enemy Upgrades** (Risk/Reward System):
  - Between waves (starting from wave 4), you can optionally "empower" the next wave: pick upgrades that make enemies stronger in exchange for bonus gold
  - Upgrades unlock progressively:
    - Waves 4-6: Tier 1 upgrades (Armored, Swift), max 1 upgrade
    - Waves 7-10: Tier 1-2 upgrades (adds Unstoppable, Regenerating), max 2 upgrades
    - Waves 11+: All tiers, max 3 upgrades
  - Upgrade effects are absolute per tier (defined in `public/configs/game.json`): a higher tier replaces the previous tier's value instead of adding to it. Gold rewards still multiply per pick
  - Unstoppable enemies resist slows: 25% / 65% / 100% slow resistance per tier, fully negating Slow Tower effects at tier 3
  - Regenerating enemies heal over time — a percent of their max health every few seconds (can be countered with burst damage)
  - Missing Out enemies roll their dodge chance on every tower hit (7.5% / 15% / 25% per tier): a dodged hit deals no damage (the slow still applies, since a slow is a status, not damage) and floats a "MISS" over the enemy
- **Enemy Facing**: every enemy spawns facing along the path and its facing refreshes each frame with a smooth turn, so all enemy types — including splitter children — always face down the path, around corners, and from any spawn point
- **Boss waves**: every `4`th wave (4, 8, 12, ...) a **boss** joins the wave *alongside* the regular units — the regular wave is unchanged. The boss is a normal enemy spawned with the rest of the wave, so it **inherits the player's full current upgrade stack** exactly like any other enemy of that wave. Each level defines its own boss in the level config (`boss`: name, `everyNthWave`, base stats, `hpGrowthPerAppearance`):
  - **Boss bar**: a big boss bar (name + wide health bar) appears at the top of the screen while the boss is on the field and hides when it dies
  - **Boss-wave banner**: when a boss wave starts, a centered "BOSS WAVE" flash plays once (fade-in → hold → fade-out)
  - **Boss in the next-wave preview**: the preview shows the boss as a distinct red row (skull icon, boss name, upgrade-scaled HP) above the per-portal enemy list on boss waves
  - **Front-crossing bosses** (Sector 2 **The Ferryman**): a boss can carry a `pathSwap` rule list — when its `pathProgress` crosses a rule's `atProgress`, the cross is telegraphed: the boss stands still for ~1 s while a wind-up plays around its body (pulsing double ring plus rising particles, anchored to the enemy and scaled with its size), then it is re-assigned to the rule's `targetPathIndex` while keeping its current `pathProgress`, and an arrival burst plays at the new position. Both visuals run on the pause-aware simulation clock. The generic `PathSwap` trait + `PathSwapSystem` (in `src/core/ecs/`) power this for *any* enemy: each rule fires at most once, invalid/no-op targets are consumed without moving, and the trait is dropped once the last rule is consumed and the burst has played (or the enemy reaches the end of its path). On Sector 2's mirror-symmetric fronts, keeping the same progress fraction lands the boss on the other front's corresponding row. Sector 2's Ferryman spawns on the left front and crosses to the right once on wave 4; from wave 8 (`minAppearance: 2`) it crosses twice per walk (left → right → left), so a wall on one front is not enough
  - **Boss body models**: a boss can carry its own `model` (`{ url, node }`) — the GLB its body renders instead of the tank type's default tankee. The override flows through the same spawn pipeline as the boss's other stats (`BossSpawnStats` → `PendingSpawn` → `spawnLevelEnemy` overrides → `EnemyState` → `EnemyModel`, which picks `model ?? ENEMY_MODELS[type]`), so a boss keeps its type's behavior and stats while wearing a distinct silhouette. Sector 3's **The Coil Runner**: a coiled spring-runner machine (helical steel coil around a horizontal amber energy axle, graphite chassis with steel skids, tapered nose prong, rear exhaust cap where the speed-ramp straps dock). Sector 2's **The Ferryman**: a machine ferryman that punts across the front (wide shallow hull, raised pointed prow with figurehead light, steel deck with indigo rails, twin side pontoons with indigo energy float strips — the two mirror-symmetric approaches, a hooded cabin with an indigo visor, a punt-pole with its lantern overhanging the stern — the mechanism the path-swap ability reads as, and a hover glow keel). The showcase level renders both next to the tankee they override. Generated by `scripts/generate-coil-runner-model.py` and `scripts/generate-ferryman-model.py`
  - **Speed-ramp bosses** (Sector 3 **The Coil Runner**): a boss can carry a `speedRamp` config (`tilesPerStep`, `baseMultiplier`, `multiplierGrowth`, `maxMultiplier`) — every `tilesPerStep` tiles of path distance it covers, its speed tier rises **permanently**: the movement system multiplies its speed by the current tier's factor for the rest of the round (never decays), and each step compounds (`baseMultiplier × multiplierGrowth^(steps−1)`, clamped at `maxMultiplier`), so the boss keeps speeding up the more of its path it covers. On the Coil's 124-tile spiral the steps keep firing to the cap (×2.5) and the capped speed holds for the rest of the walk. The step count is tracked from the enemy's covered path distance (`EnemyMotion.speedRampDistance`, accumulated by the movement system), so nothing advances while its progress is frozen (a path-swap telegraph) and a long frame can never double-fire a step. The visual is a one-shot expanding dual ring on each step plus flat white speed straps trailing behind the body (the same ribbon look as the Swift upgrade straps, `getStrapMaterial` in `src/components/entities/effects/primitives/sharedEffectAssets.ts`) — **every step adds one more strap at a random spot** (up to 24), so the trail grows line by line (rendered as a child of the enemy `<group>`, `src/components/entities/effects/SpeedRampFX.tsx`), driven in `useFrame` on the pause-aware simulation clock. The generic `SpeedRamp` trait + `SpeedRampSystem` (in `src/core/ecs/`) power this for *any* enemy

## Levels

Level data lives in `public/configs/levels/` as JSON files and is validated by the `levelConfigSchema` (zod). `PLAYABLE_LEVEL_IDS` (`src/constants/playableLevels.ts`) drives the level picker — only those ids are listed in the menu; `level_main` is the menu background scene, `level_testing` is the non-playable 3D asset showcase (the `/testing-level` route), and `stress` is wired only through the dedicated stress-test entry. A unit test (`src/core/configs/levelFiles.test.ts`) validates every playable level file against the schema and geometry (no building on the path — water is allowed, the path bridges over it — and cells in bounds), and `level_testing.json` is separately checked for schema validity and a full asset roster.

- **Sector 1** (`level_1.json`) — the opening sector: a single containment line. One serpentine front of 7 waves across a 20×20 grid.
- **Sector 2: The Convergence** (`level_2.json`) — the breach fractures into **two gates** (top-left and top-right) that each snake down and **converge into a shared final corridor** leading to a single core at the bottom-center. A deliberate progression from Sector 1's single front:
  - **Two simultaneous fronts** force you to split your economy and towers across both gates.
  - **Enemies are split across the two gates** — each wave's enemy groups are assigned to a portal, and the next-wave preview above each gate shows exactly who will come out of it (see [Per-portal enemy assignment](#features)).
  - The **shared final approach** is a chokepoint where both fronts merge — AOE, laser and chain lightning shine here.
  - **Ruins** (buildings) in the mid-field and **contamination pools** (water) in the bottom corners are unbuildable, splitting the map so the core can't be cheaply walled off.
  - 8 waves, 20×20 grid, $200 starting funds (a bit more than Sector 1 to cover two fronts).
  - **The Ferryman boss** (every 4th wave) is the first front-crossing boss (see [Front-crossing bosses](#game-mechanics)).
  - Hand-authored in `public/configs/levels/` (JSON) and checked by `src/core/configs/levelFiles.test.ts` in CI.
- **Sector 3: The Coil** (`level_3.json`) — the vein is a spiral: a **single channel** enters at top-left and winds inward in concentric loops around a **central lake**, ending at a core in the **map's center** (grid (10,11)). It changes the shape of the problem instead of adding fronts:
  - **Concentric coverage**: the loops are 2 tiles apart, so a tower placed between two rings reaches **multiple path segments at once**.
  - **Bridges over the lake**: the spiral's mid and inner rings run straight across the lake (columns 6, 10, and 12), so the path **crosses the water three times on flush bridges** (the deck stays level with the path, with struts dropping to the water at each span's ends). The lake is the largest open water body of any sector.
  - The **124-tile single gauntlet** is the longest path of any sector (Sector 1: 26, Sector 2: 33/34): enemies spend a long time in range, and the nested loops leave far fewer dead zones than the far corners of multi-front maps.
  - The **lake** (8×2, the map's center) is unbuildable and pins the spiral's inner rings so the core can't be walled off.
  - **The Coil Runner boss** (every 4th wave) is the first speed-ramp boss: it permanently speeds up (×1.5, compounding ×1.15 per step up to ×2.5) every 5 path tiles it covers — the long spiral is exactly what feeds it (see [Speed-ramp bosses](#game-mechanics)).
  - 9 waves, 20×20 grid, $250 starting funds.
  - Hand-authored in `public/configs/levels/` (JSON) and checked by `src/core/configs/levelFiles.test.ts` in CI.
- **Sector 4: The Gorge** (`level_4.json`) — a **canyon** is the centerpiece: a deep rocky gorge (an 8×4 basin across the grid's middle) with a **river** running through its floor. The single path enters top-left, runs down, and **crosses the gorge once on a bridge**, then continues to the core at bottom-right:
  - **Bridge over the canyon**: the path's segment over the gorge sits at the bridge height (with a one-tile ramp each side); the `Bridge` component adds the rail, posts, and anchor piers at the span's ends.
  - **River in the gorge**: water occupies the canyon tiles along the gorge's long axis, so the basin floor shows the animated water surface under the bridge (the water-on-path rule is relaxed for canyon tiles). Two small pools sit in the far corners as unbuildable cover.
  - The **8×4 basin** is the largest unbuildable region of any sector, carving the map into three bands so tower placement is forced to concentrate around the single bridge crossing.
  - **Corrupter**: from wave 5, corrupters (the EM disruptor that projects a radius-2 tower-disabling field) join the single front — 2, 3, then 4 per wave (waves 5, 6, 7). Their field covers the bridge crossing while they pass, so the concentrated defensive towers there go dark for a stretch.
  - 8 waves, 20×20 grid, $250 starting funds.
  - Hand-authored in `public/configs/levels/` (JSON) and checked by `src/core/configs/levelFiles.test.ts` in CI.
- **Sector 5: The Salt Wastes** (`level_5.json`) — a **basin of brine** is the centerpiece — the same 8×4 canyon shape as Sector 4, now holding a **river along its whole length**, with the map framed by **four brine pools** in the corners and **spring pools** flanking the gorge. Two fronts (top-left and top-right) each **cross the salt river once on their own bridge** (columns 7 and 12) before converging on a shared base at the bottom-center:
  - **New theme**: brine pools in deep teal (`#155e75` river `#164e63`, distinct from the cyan `#0e7490` of the earlier sectors) and **pale mineral outcrops** as buildings (stone/slate `#a8a294` / `#94a3b8`, a mix of box and cylinder shapes).
  - **Pre-placed starter towers**: the level begins with ten starter towers (basics, slows, and relays) seeded around both bridge mouths and the shared approach.
  - **Harder**: 10 waves, ~435 total enemies (Sector 4: 8 waves / ~295), **lower base health (16 vs 20)**, **more starting funds ($300)**, splitter and fast units throughout, per-portal assignments on every group, and a bigger, faster **The Salt Colossus** boss (2000 HP, ×1.7 growth, 8 health on leak) every 4th wave.
  - Hand-authored in `public/configs/levels/` (JSON) and checked by `src/core/configs/levelFiles.test.ts` in CI.
- **Sector 6: The Nexus** (`level_6.json`) — the final sector, and the hardest of the six: **three corridors converge on a single base**. A center lane drops straight from the top (grid 10), and the left and right lanes run down the far columns (grids 0 and 19) before turning into the same base at bottom-center (grid (10,17)). Every corridor crosses the **same three full-width obstacles** stacked across the grid — a northern water shallows band (row 4), a mid **canyon trench** (row 7), and a southern water deeps band (row 10) — so the map is a symmetric **nine-bridge lattice**:
  - **Three simultaneous fronts**: no other level has three paths. Each wave's groups are assigned to the center, left, or right portal (and the next-wave preview shows each gate's queue), so a tower must be placed on every front.
  - **Nine flush bridges**: each lane crosses the shallows, the trench, and the deeps exactly once, concentrating the action on the nine spans.
  - **Phantom raiders**: from wave 5, phantoms (the periodic-invisibility enemy used by no other level) press all three fronts, pairing with fasts, tanks, medics, and splitters.
  - **The Nexus Warden boss** (every 4th wave) is a two-crossing front-crossing boss: it spawns on the center lane, **swaps to the left lane at 30% progress, then to the right lane at 55%** from its second appearance — so no single wall on one corridor stops it (see [Front-crossing bosses](#game-mechanics)).
  - **Harder than Sector 5**: 12 waves, ~1,080 total enemies (Sector 5: 10 waves / ~435), **lower base health (14 vs 16)**, **more starting funds ($320)**, a thin pre-placed starter push (5 towers), and a bigger, faster **Warden** boss (2600 HP, ×1.8 growth, 10 health on leak).
  - Hand-authored in `public/configs/levels/` (JSON) and checked by `src/core/configs/levelFiles.test.ts` in CI.

### Adding a level

Levels are hand-authored JSON files in `public/configs/levels/` (`LevelConfigData` from `src/core/configs/levelConfig.ts`): `pathWaypoints` in world coordinates (grid cell `(gX, gZ)` maps to `(-gridSize/2 + gX + tileSize/2, 0, -gridSize/2 + gZ + tileSize/2)` with the game's `tileSize`), `buildings`/`waters`/`canyons` in `gridX`/`gridZ` (their world `x`/`z` are recomputed from the grid at load; `canyons` are the non-buildable gorge tiles a path bridges over), `waveConfigs` with `totalEnemies` as the per-wave spawn cap. Register the id in **one place** — the level registry in `src/constants/playableLevels.ts` (`PLAYABLE_LEVEL_IDS` for a menu-reachable sector, `NON_PLAYABLE_LEVEL_IDS` for the menu scene / showcase / stress level). Everything else inherits from it: the `LevelConfigFiles` union in `src/core/configs/levelConfig.ts` is derived from the registry, and the service worker's level precache list is generated from it at build time (the `vite:inject-sw-level-ids` plugin rewrites the `__LEVEL_CONFIG_FILE_IDS__` marker in the emitted `public/sw.js`), so `sw.js` never needs a manual edit.

Each level also carries **display metadata** and its own **base health**:

- `label` — a short human-facing name shown as the card title in the level picker (falls back to `name`, then the level id). Defaults to `""`.
- `description` — a one-line blurb shown under the label in the level picker. Defaults to `""`.
- `startingHealth` — the player base's max health for that level (each level can have its own). Defaults to `20`. Previously a single `startingHealth` lived in `game.json`; it is now per-level, so the base spawned at run start uses the selected level's value.
- `boss` — an optional per-level boss definition (see [Boss waves](#game-mechanics)): `name`, `everyNthWave` (default `4`), `baseStats` (`health`, `speed`, `size`, `healthLoss`, `reward`), `hpGrowthPerAppearance` (per-later-appearance HP multiplier), an optional `pathSwap` array of front-crossing rules (`atProgress`, `targetPathIndex`, and an optional 1-based `minAppearance` gate — Sector 2's Ferryman uses one rule on appearance 1 and a second from appearance 2), an optional `speedRamp` object (`tilesPerStep`, `baseMultiplier`, `multiplierGrowth`, `maxMultiplier`; Sector 3's Coil Runner is 5/1.5/1.15/2.5), and an optional `model` (`{ url, node }` — absent = the tankee model). Absent `boss` = no boss waves; absent `pathSwap` = one front; absent `speedRamp` = base speed; absent `model` = tankee.

All of these are editable in the Level Creator (`/editor`, Level panel). The level picker shows `label` as the title and `description` (with the wave count) as the subtitle; the menu scene (`level_main`), the 3D showcase (`level_testing`) and the stress entry still validate against the same schema but do not spawn a base from these values.

Every playable level is checked in CI by `src/core/configs/levelFiles.test.ts`, which enforces: schema validity, at least one path (≥2 waypoints) and one wave (≥1 enemy per wave), no building on the path (water on the path is allowed — the path bridges over it), no building on a canyon tile, no duplicate canyon tiles, no two paths crossing the same bridgeable tile (overlapping bridges), everything within grid bounds, path segments axis-aligned (the editor's path tool is orthogonal), and no duplicate or overlapping building/water tiles. Run `npm run test:unit` before committing. (The stress level is generated separately by `scripts/generate-stress-level.py`.)

## UI & HUD Architecture

- **UI primitives**: reusable components under `src/components/ui` (`UIButton`, `UICard`, `UISlider`, `UITypography`, `UIMoney`, `UIModal`, `UIConfirmModal`) provide a consistent design system (variants, sizes, spacing) used across all HUD screens. `UIModal` is the shared centered dialog (Radix `Dialog` + `UICard`) that `UIConfirmModal` builds on.
- **HUD layout**: HUD screens use structured wrappers in `src/components/hud`:
  - `HUDWrapper` as the root HUD overlay container on top of the 3D canvas.
  - `HUDOverlay` for centered modal-style overlays (game menu, game over).
  - `HUDSidePanel` for right-side panels (main menu, almanac) with responsive widths and scrollable content.
- **Best practices**: prefer these primitives and layout components when adding new HUD elements to keep visuals consistent, responsive, and easy to extend.

## Other

- [threejs](https://threejs.org/docs/)
- [react-three-fiber](https://r3f.docs.pmnd.rs/)
- [react-three-drei](https://drei.docs.pmnd.rs/)