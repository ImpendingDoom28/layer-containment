import { Seconds } from "./utils";

export type GameStatus =
  "menu" | "playing" | "paused" | "gameMenu" | "gameOver" | "won";

export type TowerType =
  | "basic"
  | "slow"
  | "brl"
  | "laser"
  | "relay"
  | "chain"
  | "sniper";
export type TowerTargeting =
  | "nearest"
  | "furthest"
  | "lowest"
  | "highest"
  | "focused";

/** `UI_ACTION_DENIED` payload. `elementId` (a `data-hud-animation-id`) names the HUD element that plays the denial shake; `worldPosition` is the rejected flat-field (x, z, 0) point, set only for `blocked_tile` (red "X" ripple) — the unaffordable case denies on the shop row. */
export type UiActionDeniedData = {
  reason: "insufficient_funds" | "blocked_tile";
  towerType: TowerType;
  elementId?: string;
  worldPosition?: { x: number; z: number };
};

/** `MONEY_CHANGED` payload: the resulting balance and whether it went up or down. */
export type MoneyChangedData = {
  amount: number;
  direction: "increase" | "decrease";
};

/** `MONEY_EARNED` payload: the change itself (a gain only), not the resulting balance. */
export type MoneyEarnedData = {
  amount: number;
};

export type EnemyType =
  | "basic"
  | "fast"
  | "tank"
  | "medic"
  | "splitter"
  | "phantom"
  | "corrupter";

export type HealPulseConfig = {
  radius: number;
  intervalSeconds: number;
  healAmount: number;
};

/** Phantom phase cycling: alternates `solid` (vulnerable) and `phase` (invulnerable, `phaseSpeedMultiplier`× faster) windows, in simulation seconds; starts solid at spawn. */
export type PhaseConfig = {
  solidSeconds: number;
  phaseSeconds: number;
  phaseSpeedMultiplier: number;
};

/** Splitter death: spawns `minChildren`–`maxChildren` (inclusive) weaker children with zero gold reward. */
export type SplitConfig = {
  minChildren: number;
  maxChildren: number;
};

/** Corrupter aura: disables every tower within `radius` (flat-field world units) while the enemy lives. */
export type CorrupterAuraConfig = {
  radius: number;
};

/** Speed-ramp rule set: every `tilesPerStep` path tiles covered permanently raises speed; the multiplier compounds by `multiplierGrowth` per step up to `maxMultiplier`. */
export type SpeedRampConfig = {
  /** Path tiles per ramp step (threshold scales with the level's `tileSize`). */
  tilesPerStep: number;
  baseMultiplier: number;
  /** Compounding factor: step N = `baseMultiplier * multiplierGrowth^N`. */
  multiplierGrowth: number;
  maxMultiplier: number;
};

export type EnemyUpgradeId =
  | "armored"
  | "swift"
  | "slowResistance"
  | "regenerating"
  | "reinforcements"
  | "missingOut";

export type EnemyUpgradeStackTier = 1 | 2 | 3;

/** One upgrade carried by an enemy; `tier` is the pick count (1-3), shown as that many glyphs on the enemy. */
export type EnemyUpgradeStack = {
  id: EnemyUpgradeId;
  tier: EnemyUpgradeStackTier;
};

/**
 * Absolute effect of one upgrade tier — a higher tier replaces, never stacks on,
 * the previous tier's value (edit tier values in `public/configs/game.json` to
 * balance). Absent field = the tier grants nothing of that kind.
 */
export type EnemyUpgradeTier = {
  /** Gold multiplier applied on that pick (picks still stack multiplicatively). */
  rewardMultiplier?: number;
  healthMultiplier?: number;
  speedMultiplier?: number;
  /** Reinforcements: fraction of extra enemies per wave (0.2 = +20%). */
  countGrowth?: number;
  /** Reinforcements: seconds shaved off the wave's spawn interval (shared by all the wave's groups). */
  spawnIntervalReduction?: number;
  /** Slow resistance (0-1; 1 = immune). */
  slowResistance?: number;
  /** Regenerating: flat HP healed per second. */
  regenFlat?: number;
  /** Missing out: per-hit dodge chance (0-1), rolled independently. */
  dodgeChance?: number;
};

export type EnemyUpgradeConfig = {
  id: EnemyUpgradeId;
  name: string;
  description: string;
  displayRank: 1 | 2 | 3;
  tiers: [EnemyUpgradeTier, EnemyUpgradeTier, EnemyUpgradeTier];
  indicatorColor: string;
};

export type ProjectileType = "aoe" | "single" | "beam" | "chain" | "rocket";

export type PathWaypoint = {
  x: number;
  y: number;
  z: number;
};

export type TowerModelSpec = {
  /** Relative GLB URL, served from `public/`. */
  url: string;
  node: string;
  /**
   * Pre-baked lower-detail variants (mid and low) of the same model, used by
   * the LOD levels instead of runtime decimation. Each variant keeps the same
   * root node name as `url`, so the runtime-critical pivots survive. Absent =
   * the model falls back to runtime decimation (`buildLod`).
   */
  lod?: { mid: string; low: string };
};

/**
 * Turret/muzzle geometry: `turretNode` is rotated toward the target at runtime;
 * `muzzle` is the barrel tip in the turret's local rest frame, or `null` for a
 * tower that never fires (the relay). `barrelNode` (relative to the turret) is
 * the barrel subtree the recoil punch animates.
 */
export type TowerMuzzleSpec = {
  turretNode?: string;
  barrelNode?: string;
  muzzle: { x: number; y: number; z: number } | null;
  /** Multiple muzzle points cycled per shot (BRL launcher tubes); takes precedence over `muzzle`. */
  muzzleOffsets?: Array<{ x: number; y: number; z: number }>;
};

export type TowerConfig = {
  id: TowerType;
  name: string;
  cost: number;

  damage: number;
  range: number;
  /** Minimum effective range (artillery dead-zone); absent = can engage at any distance. */
  minRange?: number;
  fireRate: number;
  targeting: TowerTargeting;
  slowAmount?: number;
  slowDuration?: number;
  aoeRadius?: number;
  maxPierce?: number;

  projectileType: ProjectileType;
  projectileSpeed: number;

  color: string;
  description: string;

  model: TowerModelSpec;
  muzzle: TowerMuzzleSpec;
  /** Decorative node the idle animation bobs for towers without a firing turret; towers with `muzzle.turretNode` animate that instead. */
  idleNode?: string;

  topShape?: "cone" | "sphere" | "cylinder" | "flat" | "coil";
  bodyWidthScale?: number;
  topScale?: number;

  /** Relay: fraction added to neighbor damage per source before diminishing (0.15 = +15%). */
  relayNeighborDamageBonusFraction?: number;
  relayNeighborRangeBonusFraction?: number;
  /** Relay: multiplier per additional adjacent relay (default 0.5). */
  relayDiminishingFactor?: number;

  /** Chain: max hops after the first hit (default 3). */
  maxChainHops?: number;
  /** Chain: damage multiplier per hop (default 0.85). */
  chainDamageMultiplierPerHop?: number;
};

export type Tower = Omit<TowerConfig, "id"> & {
  id: number;
  type: TowerType;
  lastFireTime: number;
  gridX: number;
  gridZ: number;
  x: number;
  z: number;
  /** True if placed in the current build phase with no wave started since (fully refundable, see `getTowerSellPrice`); the wave system clears it when the next wave starts. */
  placedBetweenWaves?: boolean;
  /** True while any disable source holds the tower (neither fires nor tracks); the `IsDisabled` ECS tag is the source of truth, this snapshot field drives the render-layer dim/discharge. */
  disabled?: boolean;
};

export type EnemyConfig = {
  id: EnemyType;
  name: string;
  health: number;
  speed: number;
  reward: number;
  color: string;
  size: number;
  healthLoss: number;
  description?: string;
  healPulse?: HealPulseConfig;
  split?: SplitConfig;
  phase?: PhaseConfig;
  corrupterAura?: CorrupterAuraConfig;
  speedRamp?: SpeedRampConfig;
  /** Optional GLB override for this enemy's body; absent = the type's default from `ENEMY_MODELS`. */
  model?: {
    url: string;
    node: string;
    /** Pre-baked lower-detail variants (mid and low), same convention as `TowerModelSpec.lod`. */
    lod?: { mid: string; low: string };
  };
  hitFlash?: HitFlashConfig;
};

/**
 * Hit-flash overlay tuning. Absent = shared defaults (full-body white overlay).
 * A large dark hull reads the full-body shell as a solid white block, so a boss
 * can carry its own: a thinner rim (`markerScale`) or fainter `peakOpacity`.
 */
export type HitFlashConfig = {
  /** Marker size multiplier about the body center (`1` = flush with the surface); default is slightly larger so the shell is visible from every angle. */
  markerScale?: number;
  /** Peak opacity (decay curve unchanged); lower = fainter flash. */
  peakOpacity?: number;
};

export type Enemy = Omit<EnemyConfig, "id"> & {
  id: number;
  type: EnemyType;
  maxHealth: number;
  pathProgress: number;
  pathIndex: number;
  x: number;
  z: number;
  upgrades: EnemyUpgradeId[];
  upgradeStacks?: EnemyUpgradeStack[];
  regenFlat?: number;
  slowResistance?: number;
  /** Missing-out: per-hit dodge chance (0-1). */
  dodgeChance?: number;
  nextHealPulseAt?: number;
  phase?: PhaseConfig;
  corrupterAura?: CorrupterAuraConfig;
};

export type Projectile = {
  id: number;
  towerId: number;
  towerType: TowerType;
  projectileType: ProjectileType;
  startX: number;
  startY: number;
  startZ: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetId: number;
  damage: number;
  speed: number;
  range: number;
  color: string;
  slowAmount?: number;
  slowDuration?: number;
  aoeRadius?: number;
  maxPierce?: number;
  pierceEnemyIds?: number[];
  /** Chain lightning: ordered extra hops; each applies when the bolt reaches that enemy. */
  chainAdditionalHits?: Array<{ enemyId: number; damage: number }>;
};

export type WaveEnemyGroup = {
  type: EnemyType;
  count: number;
  spawnInterval: Seconds;
  /** Portal the group spawns from; omitted = distributed evenly across all portals. */
  pathIndex?: number;
};

/**
 * One boss path-swap rule: when `pathProgress` first crosses `atProgress`, the
 * boss is re-assigned onto `targetPathIndex`, keeping its progress.
 */
export type BossPathSwapRule = {
  atProgress: number;
  targetPathIndex: number;
  /** 1-based appearance (wave / everyNthWave) from which the rule is active; default 1. Lets the boss gain extra crosses as it scales. */
  minAppearance?: number;
};

/**
 * Per-level boss definition (level JSON `boss`). Spawns on every `everyNthWave`-th
 * wave (default 4). `baseStats` are first-appearance stats (the upgrade stack
 * multiplies them like a regular enemy); `hpGrowthPerAppearance` multiplies HP on
 * each later appearance (absent/1 = no growth). `pathSwap`/`speedRamp` optionally
 * grant the Ferryman/Coil Runner mechanics; absent `model` = the tankee model.
 */
export type BossConfig = {
  name: string;
  everyNthWave: number;
  baseStats: {
    health: number;
    speed: number;
    size: number;
    healthLoss: number;
    reward: number;
  };
  hpGrowthPerAppearance?: number;
  model?: {
    url: string;
    node: string;
    /** Pre-baked lower-detail variants (mid and low), same convention as `TowerModelSpec.lod`. */
    lod?: { mid: string; low: string };
  };
  /** One-shot path-swap rules applied in order as `pathProgress` crosses each `atProgress`; empty = never crosses. Boss always spawns on path 0. */
  pathSwap?: BossPathSwapRule[];
  speedRamp?: SpeedRampConfig;
  hitFlash?: HitFlashConfig;
};

export type WaveConfig = {
  totalEnemies: number;
  enemies: WaveEnemyGroup[];
};

/**
 * Building silhouette shapes. `box`/`cylinder` also describe water bodies (the
 * only shapes water uses); `rubble` is a collapsed ruin kit model.
 */
export type BuildingShape = "box" | "cylinder" | "rubble";

export type Building = {
  id: number;
  gridX: number;
  gridZ: number;
  x: number;
  z: number;
  shape: BuildingShape;
  width: number;
  depth: number;
  height: number;
  color: string;
  /** `"kit"` (default) = shared kit GLB; `"primitive"` = plain colored box/cylinder. Renderer-only: occupancy/LoS/placement unaffected. */
  style?: "kit" | "primitive";
  /** Optional GLB override; absent = `BUILDING_MODELS[shape]`. */
  model?: TowerModelSpec;
};

export const DEFAULT_WATER_BODY_WIDTH = 1;
export const DEFAULT_WATER_BODY_DEPTH = 1;
export const DEFAULT_WATER_BODY_HEIGHT = 0.03;

/**
 * Water pool footprint within its grid tile. `full` (default) covers the whole
 * tile; the eight partials (edge halves + corners) are built from one edge and
 * one corner polygon rotated clockwise, so any partial water still counts the
 * whole tile as water.
 */
export type WaterVariant =
  | "full"
  | "half-n"
  | "half-e"
  | "half-s"
  | "half-w"
  | "corner-nw"
  | "corner-ne"
  | "corner-se"
  | "corner-sw";

export type WaterBodyConfig = {
  id: number;
  gridX: number;
  gridZ: number;
  shape: "box" | "cylinder";
  color: string;
  variant?: WaterVariant;
  width?: number;
  depth?: number;
};

export type WaterBody = {
  id: number;
  gridX: number;
  gridZ: number;
  shape: "box" | "cylinder";
  color: string;
  variant: WaterVariant;
  width: number;
  depth: number;
  height: number;
  x: number;
  z: number;
};

/**
 * A canyon tile (level JSON, grid layout): non-buildable rocky basin — no land
 * tile or rubble renders in its cells, and paths crossing it are auto-bridged
 * (see `canyonBridges.ts`).
 */
export type CanyonConfig = {
  id: number;
  gridX: number;
  gridZ: number;
};
