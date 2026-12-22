import { useGLTF } from "@react-three/drei";

import type { BuildingShape, EnemyType } from "../core/types/game";

// Served from `public/` at the app root (relative, matching the audio assets in
// `core/audio/gameSoundConfig.ts`). Vite's `base: "./"` keeps this correct under
// both the BrowserRouter (http) and HashRouter (file:// Electron) setups.
// Each enemy is shipped as its own standalone GLB (extracted one node at a time
// from the Tower Defense entities collection) instead of the whole collection,
// so the app only downloads the models it renders.
export type EnemyModelSpec = {
  url: string;
  /** Name of the model root node inside the GLB. */
  node: string;
  /**
   * Pre-baked lower-detail variants (mid and low) of the same model, used by
   * the LOD levels instead of runtime decimation. Each variant keeps the same
   * root node name as `url`, so the runtime-critical pivots survive. Absent =
   * the model falls back to runtime decimation (`buildLod`).
   */
  lod?: { mid: string; low: string };
};

// Versioned queries on the `assets/` URLs: the PWA service worker serves
// cached assets cache-first, so a returning install would keep loading the
// previously-cached file after an in-place replacement. Each re-released model
// bumps its `?v=` so the new bytes are fetched (the stress suite's model-route
// regexes match on the path and ignore the query).
export const ENEMY_MODELS = {
  basic: {
    url: "assets/models/lod-high/troop.glb?v=1",
    node: "Enemy_Basic_ROOT",
    lod: {
      mid: "assets/models/lod-mid/troop.glb?v=1",
      low: "assets/models/lod-low/troop.glb?v=1",
    },
  },
  fast: {
    url: "assets/models/lod-high/wraith.glb?v=1",
    node: "Enemy_Fast_ROOT",
    lod: {
      mid: "assets/models/lod-mid/wraith.glb?v=1",
      low: "assets/models/lod-low/wraith.glb?v=1",
    },
  },
  medic: {
    url: "assets/models/lod-high/medic.glb?v=1",
    node: "Enemy_Medic_ROOT",
    lod: {
      mid: "assets/models/lod-mid/medic.glb?v=1",
      low: "assets/models/lod-low/medic.glb?v=1",
    },
  },
  splitter: {
    url: "assets/models/lod-high/splitter.glb?v=1",
    node: "Enemy_Splitter_ROOT",
    lod: {
      mid: "assets/models/lod-mid/splitter.glb?v=1",
      low: "assets/models/lod-low/splitter.glb?v=1",
    },
  },
  tank: {
    url: "assets/models/lod-high/tankee.glb?v=1",
    node: "Enemy_Tank_ROOT",
    lod: {
      mid: "assets/models/lod-mid/tankee.glb?v=1",
      low: "assets/models/lod-low/tankee.glb?v=1",
    },
  },
  phantom: {
    url: "assets/models/lod-high/phantom.glb?v=1",
    node: "Enemy_Phantom_ROOT",
    lod: {
      mid: "assets/models/lod-mid/phantom.glb?v=1",
      low: "assets/models/lod-low/phantom.glb?v=1",
    },
  },
  corrupter: {
    url: "assets/models/lod-high/corrupter.glb?v=1",
    node: "Enemy_Corrupter_ROOT",
    lod: {
      mid: "assets/models/lod-mid/corrupter.glb?v=1",
      low: "assets/models/lod-low/corrupter.glb?v=1",
    },
  },
} as const satisfies Record<EnemyType, EnemyModelSpec>;

// Every enemy model faces the same way: the nose points along the model's
// local +Z, so rotating PI/2 about Y turns it toward the enemy's local +X
// (its direction of travel).
export const ENEMY_MODEL_ROTATION_Y = Math.PI / 2;

// Terrain decoration props (concrete rubble fragments), each shipped as its
// own standalone GLB like the enemy models. The rest transform is the scene's:
// grounded at y = 0 and centered on x/z, so `PlanetTileDecorations` renders
// them as-is (the randomizer only adds per-instance scale/rotation/offset).
export type RubbleModelSpec = {
  url: string;
  /** Name of the model root node inside the GLB. */
  node: string;
};

export const RUBBLE_MODELS: readonly RubbleModelSpec[] = [
  { url: "assets/models/rubble_1.glb", node: "Rubble_01_ROOT" },
  { url: "assets/models/rubble_2.glb", node: "Rubble_02_ROOT" },
  { url: "assets/models/rubble_3.glb", node: "Rubble_03_ROOT" },
  { url: "assets/models/rubble_4.glb", node: "Rubble_04_ROOT" },
  { url: "assets/models/rubble_5.glb", node: "Rubble_05_ROOT" },
  { url: "assets/models/rubble_6.glb", node: "Rubble_06_ROOT" },
] as const;

// The player base (the end building at the end of every path), extracted from
// the Tower Defense entities collection as its own standalone GLB. Its rest
// transform is already the one the scene wants (grounded at y = 0, centered
// on x/z), so `EndBuilding` renders it as-is (see `prepareBaseModel`).
export const BASE_MODEL: EnemyModelSpec = {
  url: "assets/models/lod-high/player_base.glb?v=1",
  node: "Player_Base_ROOT",
  lod: {
    mid: "assets/models/lod-mid/player_base.glb?v=1",
    low: "assets/models/lod-low/player_base.glb?v=1",
  },
};

// The static level buildings (the obstacles that block placement and block
// line of sight). Each `shape` has a default GLB in the shared game-kit style
// (graphite machinery, machined edges, near-black armor, a green energy accent
// — the same kit the towers, the base and the enemies use), generated by
// `scripts/generate-building-models.py`. Both are grounded at y = 0 and
// centered on x/z at a 0.93 × 1.0 footprint, so `Building` scales them by the
// building's height and places them as-is. A building's optional `model`
// override (level JSON) replaces the default for that shape.
export type BuildingModelSpec = {
  url: string;
  /** Name of the model root node inside the GLB. */
  node: string;
};

export const BUILDING_MODELS: Record<BuildingShape, BuildingModelSpec> = {
  box: { url: "assets/models/building_box.glb?v=4", node: "Building_Box_ROOT" },
  cylinder: {
    url: "assets/models/building_cylinder.glb?v=4",
    node: "Building_Cylinder_ROOT",
  },
  rubble: {
    url: "assets/models/building_rubble.glb?v=4",
    node: "Building_Rubble_ROOT",
  },
};

// Tower model URLs live in the game config (`public/configs/game.json`,
// `towerTypes.<type>.model`), so they are not known at module load: the enemy
// and base models are preloaded at boot (below), and the tower models are
// preloaded once the config has loaded — `GamePage` awaits them via
// `getAreModelsLoaded`, which receives their URLs at that point.

// Boss body models are level-config-driven (`boss.model`), so their URLs are
// not known at module load. They are shipped as a fixed set, so they preload
// at boot — but they are deliberately NOT part of the readiness gate: a boss
// only spawns at wave 4, long after the loading screen dismisses, so it is
// never on the board at the first visible frame and gating on it would only
// delay the loading screen (and a stalled boss download would hold every
// level, even ones with no boss). The boot preload caches the GLB well before
// the first boss render, so the boss never shows its fallback sphere.
const BOSS_MODEL_URLS = [
  "assets/models/ferryman.glb?v=2",
  "assets/models/coil_runner.glb?v=1",
] as const;

// The models the readiness gate waits on: every enemy, the player base, the
// rubble props, and the building kits (all static — no config lookup — so they
// also keep the level editor, which has no loading gate, from ever showing the
// base's primitive fallback or the props' box fallback for long). The boss
// models are preloaded but not gated (see above).
const BOOT_MODEL_URLS = [
  ...Object.values(ENEMY_MODELS).flatMap((model) =>
    model.lod ? [model.url, model.lod.mid, model.lod.low] : [model.url]
  ),
  ...(BASE_MODEL.lod
    ? [BASE_MODEL.url, BASE_MODEL.lod.mid, BASE_MODEL.lod.low]
    : [BASE_MODEL.url]),
  ...RUBBLE_MODELS.map((model) => model.url),
  ...Object.values(BUILDING_MODELS).map((model) => model.url),
];

// Everything preloaded at boot: the gated set plus the boss models.
const PRELOAD_MODEL_URLS = [...BOOT_MODEL_URLS, ...BOSS_MODEL_URLS];

// Kick off the enemy, base, and boss GLB downloads the moment the module is
// first evaluated (app boot, outside the Canvas) so the first wave of any
// enemy type, the base at every path end, and the first boss render never
// suspend the whole scene into the loading screen. Guarded for the node test
// environment, which has no network and never mounts the game scene.
if (!import.meta.env["VITEST"]) {
  for (const url of PRELOAD_MODEL_URLS) {
    useGLTF.preload(url);
  }
}

// Hard cap on how long the loading screen waits for models, so a stalled or
// unreachable download can never hang the overlay (a failed 404 settles on its
// own and is handled by the per-model error boundary, degrading that one model
// to its fallback).
const MODEL_LOAD_TIMEOUT_MS = 15_000;

let modelLoad: Promise<void> | null = null;

/**
 * Resolves once every model load has settled — loaded, failed, or hit the
 * timeout cap. `lookups` are called like `useGLTF(url)` outside React: each
 * either returns its cached parse (already loaded) or throws the in-flight
 * load's promise (still loading). A settled error (a 404, a parse failure) is
 * thrown synchronously instead. `Promise.allSettled` absorbs failures, so one
 * broken model degrades to its fallback rather than hanging the whole screen,
 * and the timeout guarantees the promise always resolves even if a load stalls
 * forever.
 */
export const settleModelLoads = (
  lookups: Array<() => unknown>,
  timeoutMs: number,
): Promise<void> => {
  const loads: Promise<unknown>[] = lookups.map((lookup) => {
    try {
      lookup(); // cached: returns the parse synchronously
      return Promise.resolve();
    } catch (error) {
      // Not cached yet: the throw is either the in-flight load's promise (wait
      // on it) or a settled error (surface it as a rejection, not a hang).
      if (error && typeof (error as Promise<unknown>).then === "function") {
        return error as Promise<unknown>;
      }
      return Promise.reject(error);
    }
  });

  const timeout = new Promise<void>((resolve) =>
    setTimeout(resolve, timeoutMs),
  );

  return Promise.race([
    Promise.allSettled(loads).then(() => undefined),
    timeout,
  ]);
};

/**
 * Resolves once every model GLB has finished loading (or failed, or hit the
 * timeout). The loading screen waits on this (see `GamePage`) so the first
 * visible frame shows a fully-populated scene instead of an empty board that
 * fills in as the models stream in.
 *
 * `towerModelUrls` are the tower model URLs from the game config, which are
 * only known once the config has loaded — so this is called with them at that
 * point (see `GamePage`), while the enemy and base models are already
 * preloaded at boot.
 * `useGLTF` is fire-and-forget for preloading, so readiness is tracked here
 * instead, via the same `useGLTF` call the scene will make: outside React it
 * returns the cached parse or throws the in-flight load's promise, which
 * `settleModelLoads` captures and settles on.
 */
export const getAreModelsLoaded = (towerModelUrls: string[]): Promise<void> => {
  if (modelLoad) return modelLoad;

  if (import.meta.env["VITEST"]) {
    // Node test environment: no network, the game scene never mounts, and the
    // unit tests never render models — treat as immediately ready.
    modelLoad = Promise.resolve();
    return modelLoad;
  }

  const allModelUrls = [...BOOT_MODEL_URLS, ...towerModelUrls];
  modelLoad = settleModelLoads(
    allModelUrls.map((url) => () => useGLTF(url)),
    MODEL_LOAD_TIMEOUT_MS,
  );
  return modelLoad;
};
