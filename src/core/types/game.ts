import { Seconds } from "./utils";

// Game status types
export type GameStatus =
  "menu" | "playing" | "paused" | "gameMenu" | "gameOver" | "won";

// Tower types
export type TowerType = "basic" | "slow" | "brl" | "laser" | "relay" | "chain";
export type TowerTargeting =
  | "nearest"
  | "furthest"
  | "lowest"
  | "highest"
  | "focused";

/**
 * Payload of the `UI_ACTION_DENIED` event. `elementId` names the HUD element
 * (its `data-hud-animation-id` attribute) that should play the denial shake;
 * omitted when the denied action has no targetable element. `worldPosition`
 * is the flat-field (x, z, 0) point of the rejected action — set for a
 * `blocked_tile` placement denial, where the scene plays the red "X" ripple
 * on the blocked tile; omitted when there is no on-field position (the
 * unaffordable case denies on the shop row, not on a tile).
 */
export type UiActionDeniedData = {
  reason: "insufficient_funds" | "blocked_tile";
  towerType: TowerType;
  elementId?: string;
  worldPosition?: { x: number; z: number };
};

// Enemy types
/**
 * Payload of the `MONEY_CHANGED` event: the money after the change and
 * whether it went up (a gain, e.g. a kill reward or a tower sell) or down
 * (a spend, e.g. a tower purchase).
 */
export type MoneyChangedData = {
  amount: number;
  direction: "increase" | "decrease";
};

/**
 * Payload of the `MONEY_EARNED` event: the amount of gold just gained (a gain
 * only — a kill reward or a tower sell). Unlike `MoneyChangedData.amount`,
 * this is the change itself, not the resulting balance.
 */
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

/**
 * Phantom phase cycling: the enemy alternates between a `solid` window
 * (vulnerable, full speed) and a `phase` window (invulnerable — every damage
 * hit is dropped — and `phaseSpeedMultiplier`× faster). `solidSeconds` /
 * `phaseSeconds` are the window lengths in simulation seconds; the cycle
 * starts solid at spawn.
 */
export type PhaseConfig = {
  solidSeconds: number;
  phaseSeconds: number;
  phaseSpeedMultiplier: number;
};

/**
 * Splitter death behavior: on death the enemy spawns a random number of
 * weaker children (between `minChildren` and `maxChildren` inclusive) with
 * zero gold reward.
 */
export type SplitConfig = {
  minChildren: number;
  maxChildren: number;
};

/**
 * Corrupter corruption field: while the enemy lives, every tower within
 * `radius` (flat-field world units) is disabled — it stops firing and tracking
 * and crackles with blue discharge. The field is the enemy's own static aura
 * (not a wave mechanic): the `CorrupterAuraSystem` reads the `corrupterAura`
 * trait to disable every tower inside the radius.
 */
export type CorrupterAuraConfig = {
  radius: number;
};

/**
 * Speed-ramp rule set (the generic "accelerates as it goes" ability): every
 * `tilesPerStep` path tiles the enemy covers permanently raises its speed to
 * the current tier's speed multiplier, which compounds by `multiplierGrowth`
 * per step until it hits `maxMultiplier`. See `src/core/ecs/traits/speedRamp`
 * for the trait that carries this on an entity and the system that advances it.
 */
export type SpeedRampConfig = {
  /** Path tiles one ramp step covers (the threshold scales with the level's `tileSize`). */
  tilesPerStep: number;
  /** First step's speed multiplier. */
  baseMultiplier: number;
  /** Compounding factor between steps (step N: `baseMultiplier * multiplierGrowth^N`). */
  multiplierGrowth: number;
  /** The multiplier a ramp never exceeds. */
  maxMultiplier: number;
};

// Enemy upgrade types
export type EnemyUpgradeId =
  | "armored"
  | "swift"
  | "slowResistance"
  | "regenerating"
  | "reinforcements"
  | "missingOut";

export type EnemyUpgradeStackTier = 1 | 2 | 3;

/**
 * One upgrade the enemy carries, with how many times it was picked (1-3).
 * The pick count is the glyph count shown on the enemy (1 pick = 1 glyph,
 * 3 picks = 3 glyphs).
 */
export type EnemyUpgradeStack = {
  id: EnemyUpgradeId;
  tier: EnemyUpgradeStackTier;
};

/**
 * Absolute effect of one upgrade tier. Each tier fully describes its effect
 * (no cumulative stacking): picking a higher tier replaces the previous
 * tier's value, so balancing is a matter of editing the tier values in
 * `public/configs/game.json`. All fields are optional; an absent field means
 * the tier grants nothing of that kind. `rewardMultiplier` is the gold
 * multiplier applied on that pick (picks still stack multiplicatively).
 */
export type EnemyUpgradeTier = {
  rewardMultiplier?: number;
  healthMultiplier?: number;
  speedMultiplier?: number;
  /** Reinforcements: fraction of extra enemies per wave (e.g. 0.2 = +20%). */
  countGrowth?: number;
  /**
   * Reinforcements: seconds this tier shaves off the wave's spawn interval.
   * Applied per wave (the wave's groups all share the same reduction).
   */
  spawnIntervalReduction?: number;
  /** Slow resistance for this tier (0-1; 1 = immune). */
  slowResistance?: number;
  /**
   * Regenerating: fraction of the enemy's max health healed per tick
   * (e.g. 0.05 = 5% of max HP). The heal lands every `regenInterval` seconds.
   */
  regenPercent?: number;
  /** Regenerating: seconds between heals (the tick period). */
  regenInterval?: number;
  /** Regenerating: flat HP/sec healed on top of the percent pulse. */
  regenFlat?: number;
  /**
   * Missing out: chance (0-1) to dodge an incoming tower damage hit at this
   * tier. Each hit rolls independently.
   */
  dodgeChance?: number;
};

export type EnemyUpgradeConfig = {
  id: EnemyUpgradeId;
  name: string;
  description: string;
  displayRank: 1 | 2 | 3;
  /**
   * One absolute effect per tier (index 0 = tier I, index 2 = tier III).
   * Higher tiers replace — not add to — the previous tier's effect.
   */
  tiers: [EnemyUpgradeTier, EnemyUpgradeTier, EnemyUpgradeTier];
  indicatorColor: string;
};

export type ProjectileType = "aoe" | "single" | "beam" | "chain" | "rocket";

// Path waypoint
export type PathWaypoint = {
  x: number;
  y: number;
  z: number;
};

// The 3D model a tower type renders, referenced from the game config
// (`public/configs/game.json`).
export type TowerModelSpec = {
  /** Relative GLB URL, served from `public/` at the app root. */
  url: string;
  /** Name of the model root node inside the GLB. */
  node: string;
};

// The rotating part of a tower model and where its barrel tip sits at rest
// (the muzzle the shot, beam, and fire sound leave). `turretNode` is the node
// rotated toward the target at runtime; `muzzle` is the barrel tip in the
// turret node's local frame at rest, or `null` for a tower that never fires
// (the relay, whose "Azimuth003" is an empty pivot). `barrelNode` is the
// turret's barrel subtree (a node name relative to the turret node) that the
// firing feedback's recoil punch animates.
export type TowerMuzzleSpec = {
  turretNode?: string;
  barrelNode?: string;
  muzzle: { x: number; y: number; z: number } | null;
  /**
   * Multiple muzzle points in the turret node's local rest frame, cycled per
   * shot (the BRL fires from each of its launcher tubes in turn). When present
   * it takes precedence over the single `muzzle` point.
   */
  muzzleOffsets?: Array<{ x: number; y: number; z: number }>;
};

// Tower configuration
export type TowerConfig = {
  id: TowerType;
  name: string;
  cost: number;

  damage: number;
  range: number;
  /**
   * Minimum effective range (the artillery dead-zone): the tower refuses to
   * target enemies closer than this. Absent for towers that can engage at any
   * distance.
   */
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

  /** The 3D model body this tower type renders. */
  model: TowerModelSpec;
  /** The rotating turret node and its rest muzzle (the shot origin). */
  muzzle: TowerMuzzleSpec;
  /**
   * The decorative top node the idle animation scans and bobs for a tower
   * without a firing turret (the relay's "Pulse_Array"). Towers with a
   * `muzzle.turretNode` animate that node instead.
   */
  idleNode?: string;

  topShape?: "cone" | "sphere" | "cylinder" | "flat" | "coil";
  bodyWidthScale?: number;
  topScale?: number;

  /** Relay: fraction added to neighbor damage per source before diminishing (e.g. 0.15 = +15% first relay). */
  relayNeighborDamageBonusFraction?: number;
  /** Relay: fraction added to neighbor range per source before diminishing. */
  relayNeighborRangeBonusFraction?: number;
  /** Relay: multiplier for each additional adjacent relay (default 0.5). */
  relayDiminishingFactor?: number;

  /** Chain: max hops after first hit (default 3). */
  maxChainHops?: number;
  /** Chain: damage multiplier per hop after first hit (default 0.85). */
  chainDamageMultiplierPerHop?: number;
};

// Tower instance
export type Tower = Omit<TowerConfig, "id"> & {
  id: number;
  type: TowerType;
  lastFireTime: number;
  gridX: number;
  gridZ: number;
  x: number;
  z: number;
  /**
   * Whether the tower was placed in the *current* build phase (no wave active
   * when it was placed) and no wave has started since. Such towers are fully
   * refundable (see `getTowerSellPrice`). The wave system clears the flag the
   * moment the next wave starts, so a tower from an earlier build phase, a
   * tower placed during an active wave, and level pre-placed towers (absent
   * here) all sell at the standard fraction.
   */
  placedBetweenWaves?: boolean;
  /**
   * True while a corrupter's field (or any other disable source) holds the
   * tower: it neither fires nor tracks. The `IsDisabled` tag on the tower
   * entity is the source of truth; this snapshot field lets the render layer
   * dim the body and run the discharge effect.
   */
  disabled?: boolean;
};

// Enemy configuration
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
  /** Present on the Splitter: on death, spawns 2-4 weaker zero-reward children. */
  split?: SplitConfig;
  /** Present on the Phantom: solid/phase cycling (periodic invulnerability). */
  phase?: PhaseConfig;
  /** Present on the Corrupter: disables every tower within the radius. */
  corrupterAura?: CorrupterAuraConfig;
  /** Present on speed-ramp enemies: permanently faster every N tiles of path covered. */
  speedRamp?: SpeedRampConfig;
  /**
   * Optional GLB override for this enemy's body (the level boss carries its
   * own; absent = the type's default model from `ENEMY_MODELS`).
   */
  model?: { url: string; node: string };
  /**
   * Optional hit-flash tuning for this enemy type (the generic per-enemy flash
   * override; the level boss can carry its own on top of the type's). Absent =
   * the shared defaults (a full-body white overlay).
   */
  hitFlash?: HitFlashConfig;
};

/**
 * Per-enemy tuning of the hit-flash overlay (the marker `HitFlash` builds from
 * the body). Absent = the shared defaults (a full-body white overlay at the
 * marker's default scale and peak opacity). A level boss (or any spawn
 * override) can carry its own to soften the flash on a large body: the full-body
 * white shell reads as a solid white block on a big dark hull, where a thin
 * rim (a smaller `markerScale`) or a fainter `peakOpacity` reads as a hit
 * highlight instead.
 */
export type HitFlashConfig = {
  /**
   * Multiplier on the flash marker's size about the body center (the marker is
   * a copy of the body's own meshes). `1` = a shell flush with the body surface
   * (reads as a thin rim); the default is slightly larger than the body so the
   * shell is visible from every angle.
   */
  markerScale?: number;
  /**
   * Peak opacity of the flash overlay (the decay curve is unchanged: the flash
   * ramps to this value on a hit and decays from it). Lower = a fainter flash.
   */
  peakOpacity?: number;
};

// Enemy instance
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
  /**
   * Regenerating: the heal amount for this enemy (fraction of `maxHealth`
   * per tick; the cold `EnemyState` stores it as a 0-1 fraction).
   */
  regenPercent?: number;
  /** Regenerating: seconds between heals (the tick period). */
  regenInterval?: number;
  /** Regenerating: flat HP/sec healed on top of the percent pulse. */
  regenFlat?: number;
  slowResistance?: number;
  /** Missing-out: chance (0-1) to dodge an incoming tower damage hit. */
  dodgeChance?: number;
  nextHealPulseAt?: number;
  /** Present on the Phantom: solid/phase cycling (periodic invulnerability). */
  phase?: PhaseConfig;
  /** Present on the Corrupter: disables every tower within the radius. */
  corrupterAura?: CorrupterAuraConfig;
};

// Projectile instance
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
  /** Chain lightning: ordered extra hops; each hop applies when the bolt reaches that enemy. */
  chainAdditionalHits?: Array<{ enemyId: number; damage: number }>;
};

// Wave enemy group
export type WaveEnemyGroup = {
  type: EnemyType;
  count: number;
  spawnInterval: Seconds;
  /**
   * Portal (path index) the enemies of this group emerge from. When omitted,
   * the group's enemies are distributed evenly across all portals; when set,
   * every enemy of the group spawns only from that portal.
   */
  pathIndex?: number;
};

/**
 * One path-swap rule for a boss: when the boss's `pathProgress` first crosses
 * `atProgress`, it is re-assigned onto `targetPathIndex` (keeping its
 * progress — on mirror-symmetric approaches that is the mirrored lane).
 */
export type BossPathSwapRule = {
  atProgress: number;
  targetPathIndex: number;
  /**
   * 1-based boss appearance (wave number / everyNthWave) from which this rule
   * is active; earlier appearances skip it. Lets the boss gain extra crosses
   * as it scales (Sector 2: one cross on appearance 1, two on appearance 2).
   * Defaults to 1 (active from the first appearance).
   */
  minAppearance?: number;
};

/**
 * Per-level boss definition (the level JSON's `boss`). Every `N`-th wave
 * (`everyNthWave`, default 4) spawns the boss alongside the regular wave.
 *
 * `baseStats` are the boss's stats at its first appearance: `health`,
 * `speed`, `size`, `healthLoss`, and `reward` (the base values the upgrade
 * stack then multiplies, exactly like a regular enemy of that wave).
 *
 * `hpGrowthPerAppearance` multiplies the boss's health on each later
 * appearance of the same wave (e.g. 1.5: wave 8's boss has 1.5× wave 4's
 * base HP, wave 12's has 2.25×), so the boss keeps scaling without a new
 * mechanic. Absent or 1 = no growth.
 *
 * `name` is the boss's display name (shown on the boss bar and in the
 * almanac); `model` is the GLB the boss body renders (absent = the tankee
 * model).
 *
 * `pathSwap` optionally grants the boss the generic front-crossing ability
 * (the "Ferryman" mechanic); see `BossPathSwapRule`. Absent = the boss walks
 * one front like a plain boss.
 *
 * `speedRamp` optionally grants the boss the generic speed-ramp ability (the
 * "Coil Runner" mechanic, Sector 3): every `tilesPerStep` path tiles the boss
 * covers permanently raises its speed, with the multiplier compounding per
 * step until `maxMultiplier`. Absent = the boss walks at its base speed.
 */
export type BossConfig = {
  name: string;
  /** Every N-th wave spawns the boss (wave 4, 8, 12, ... for N = 4). */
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
  };
  /**
   * Optional path-swap ability for the boss (the "Ferryman" mechanic): a list
   * of one-shot rules, applied in order as the boss's `pathProgress` crosses
   * each rule's `atProgress`. Absent or empty = the boss never crosses paths.
   * The boss always spawns on path 0.
   */
  pathSwap?: BossPathSwapRule[];
  /**
   * Optional speed-ramp ability for the boss (the "Coil Runner" mechanic):
   * the boss permanently speeds up every `tilesPerStep` path tiles it covers (the
   * multiplier compounds per step up to `maxMultiplier`). Absent = the boss
   * walks at its base speed.
   */
  speedRamp?: SpeedRampConfig;
  /**
   * Optional hit-flash tuning for the boss: the full-body white overlay reads
   * as a solid white block on a large dark hull, so a boss can carry its own
   * (a thinner rim via `markerScale`, a fainter flash via `peakOpacity`).
   * Absent = the shared defaults.
   */
  hitFlash?: HitFlashConfig;
};

// Wave configuration
export type WaveConfig = {
  totalEnemies: number;
  enemies: WaveEnemyGroup[];
};

/**
 * The building silhouette shapes. `box` and `cylinder` also describe water
 * bodies (which only ever use these two); buildings additionally support
 * `rubble` (a collapsed ruin kit model).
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
  /**
   * Render style: `"kit"` (default) renders the shared game-kit GLB model for
   * the building's `shape`; `"primitive"` renders the old plain colored
   * box/cylinder. Absent = `"kit"`. Only the renderer reads it — occupancy,
   * line of sight and placement are unaffected.
   */
  style?: "kit" | "primitive";
  /**
   * Optional 3D model override (a `{ url, node }` pair, like the tower and
   * boss models). When present the building renders this GLB instead of the
   * default kit model for its `shape`; when absent it renders the default
   * `BUILDING_MODELS[shape]`.
   */
  model?: TowerModelSpec;
};

export const DEFAULT_WATER_BODY_WIDTH = 1;
export const DEFAULT_WATER_BODY_DEPTH = 1;
export const DEFAULT_WATER_BODY_HEIGHT = 0.03;

/**
 * Footprint of a water pool within its grid tile. `full` (default) covers the
 * whole tile; the other eight are partial footprints — four edge halves and
 * four corners — built from one edge polygon and one corner polygon rotated
 * clockwise, so any partial water still counts the whole tile as water.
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

/** Water pool in level JSON (grid layout; optional footprint — defaults applied in-game). */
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

/** Runtime water with resolved footprint, height, and world-space center. */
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
 * A single canyon tile in level JSON (grid layout only). A canyon is a
 * non-buildable rocky basin: no land tile or rubble renders in its cells, and
 * a path crossing it is automatically bridged (see `canyonBridges.ts`).
 */
export type CanyonConfig = {
  id: number;
  gridX: number;
  gridZ: number;
};
