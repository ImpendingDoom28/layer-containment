import { Object3D } from "three";
import { type World } from "koota";
import { beforeEach, describe, expect, it } from "vitest";

import {
  flatCombatPointToWorldPosition,
  getPlanetRadius,
} from "../../utils/planetSurfaceMapping";
import { enemyActions } from "../ecs/actions/enemyActions";
import { levelActions } from "../ecs/actions/levelActions";
import { projectileActions } from "../ecs/actions/projectileActions";
import { publishGameConfigToWorld } from "../ecs/publishGameConfig";
import { runActions } from "../ecs/actions/runActions";
import { towerActions } from "../ecs/actions/towerActions";
import { towerFireReceipt } from "../ecs/traits/event";
import {
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../ecs/traits/projectile";
import {
  FireRate,
  IsDisabled,
  IsTower,
  TowerGrid,
  TowerTargeting as TowerTargetingTrait,
} from "../ecs/traits/tower";
import { testWorld } from "../ecs/world";

const findTowerEntityById = (world: World, towerId: number) =>
  world.query(IsTower).find((e) => e.get(TowerGrid)?.id === towerId);
import { useGameStore } from "../stores/useGameStore";
import type {
  Building,
  Enemy,
  Tower,
  TowerConfig,
} from "../types/game";
import {
  TOWER_TURN_LAMBDA,
  createTowerCombatSystem,
  normalizeAngleDelta,
  type TowerCombatSystem,
} from "./towerCombatSystem";
import { createIdCounter } from "../hooks/utils/useNextId";

const basicConfig: TowerConfig = {
  id: "basic",
  name: "Basic",
  cost: 10,
  damage: 10,
  range: 2,
  fireRate: 1,
  targeting: "nearest",
  projectileType: "single",
  projectileSpeed: 5,
  color: "#fff",
  description: "",
  model: { url: "assets/models/tower_basic.glb", node: "Tower_Basic_ROOT" },
  muzzle: { turretNode: "Azimuth", muzzle: { x: 0, y: 0.3731, z: 1.071 } },
};

const tower: Tower = {
  ...basicConfig,
  id: 1,
  type: "basic",
  lastFireTime: 0,
  gridX: 0,
  gridZ: 0,
  x: 0,
  z: 0,
};

const makeEnemy = (id: number): Enemy => ({
  id,
  type: "basic",
  name: "E",
  health: 100,
  maxHealth: 100,
  speed: 1,
  reward: 1,
  color: "#fff",
  size: 0.4,
  healthLoss: 1,
  pathProgress: 0,
  pathIndex: 0,
  x: 0.5,
  z: 0,
  upgrades: [],
});

let combat: TowerCombatSystem;
const tick = (simulationTimeSeconds: number, canResolveGameplay = true) =>
  combat.tick({
    deltaSeconds: 1,
    simulationTimeSeconds,
    canResolveGameplay,
  });

// The tower combat system spawns its projectiles as entities now (the old
// `fireProjectile` callback is gone), so the tests read the shot state back
// off the projectile entities.
const projectileIds = createIdCounter();
const shots = (): ProjectileStateData[] => {
  const states: ProjectileStateData[] = [];
  testWorld
    .query(IsProjectile, ProjectileState)
    .readEach(([state]) => {
      states.push(state);
    });
  return states;
};

// The combat system reads the level's static data (the planet radius, the LOS
// buildings) from the `IsLevel` entity — the same one the level load spawns.
const spawnLevel = (buildings: Building[] = []) =>
  levelActions(testWorld).spawnLevelEntity({
    run: 1,
    gridSize: 8,
    radius: getPlanetRadius(8, 1),
    gridOffset: 0,
    tileSize: 1,
    pathWaypoints: [],
    totalWaves: 0,
    waveConfigs: [],
    boss: null,
    buildings,
    enemyWeights: null,
    waters: [],
    canyons: [],
    blockage: null,
    projectiles: [],
    quests: [],
  });

beforeEach(() => {
  projectileActions(testWorld).clearProjectiles();
  enemyActions(testWorld).clearAllEnemies();
  // The fire receipt is drained by the event sink (which this isolated test
  // never runs), so clear it manually to keep the world between tests.
  for (const entity of testWorld.query(towerFireReceipt)) entity.destroy();
  // The projectiles are entities now: sweep them so a leaked shot from an
  // earlier test does not skew the shot counts.
  projectileActions(testWorld).clearProjectiles();
  // The run's live status is world state now: the combat system gates on the
  // `IsRun` entity's `RunStatus`, so a leaked run from an earlier test would
  // change the gate. Sweep it (the spawn below re-seeds nothing; the "menu"
  // fallback is what these tests exercise).
  runActions(testWorld).endRun();
  spawnLevel();
  useGameStore.setState({
    isPageVisible: true,
    towerTypes: { basic: basicConfig } as Record<Tower["type"], TowerConfig>,
    tileSize: 1,
    pathWidth: 1,
    towerHeight: 1,
  });
  // The simulation reads the tower catalog from the world, so the fixture
  // publishes it after the store change (the config is a parameter now).
  publishGameConfigToWorld(testWorld, {
    towerTypes: { basic: basicConfig } as Record<Tower["type"], TowerConfig>,
    enemyTypes: null,
    enemyUpgrades: null,
    tileSize: 1,
    towerSellPriceMultiplier: 1,
    towerHeight: 1,
    fullRefund: true,
  });
  // The tower is an ECS entity now: spawn it through the tower actions
  // (the spawn recomputes the relay-adjusted effective stats).
  towerActions(testWorld).spawnTower(
    tower.id,
    tower.type,
    tower.gridX,
    tower.gridZ,
    tower.x,
    tower.z
  );
  combat = createTowerCombatSystem(testWorld, projectileIds.getNextId);
});

describe("createTowerCombatSystem fire timing", () => {
  it("keeps firing at its fire rate while playing", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    tick(1);
    expect(shots()).toHaveLength(1);
    tick(2);
    expect(shots()).toHaveLength(2);
    tick(2.4);
    expect(shots()).toHaveLength(2);
    tick(3);
    expect(shots()).toHaveLength(3);
  });

  it("freezes cooldowns while gameplay resolution is stopped", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    tick(1);
    expect(shots()).toHaveLength(1);

    tick(6, false);
    tick(1);
    expect(shots()).toHaveLength(1);
    tick(2);
    expect(shots()).toHaveLength(2);
  });

  it("resets fire and focused-target state between runs", () => {
    // Overrides a live entity's targeting strategy (the ECS equivalent of the
    // old `setTowers` overrides).
    const entity = findTowerEntityById(testWorld, tower.id);
    entity?.set(TowerTargetingTrait, { value: "focused" });
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));
    tick(1);
    combat.reset();

    enemyActions(testWorld).clearAllEnemies();
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(2), x: 1, z: 1 });
    tick(1.1);
    expect(shots()).toHaveLength(2);
    expect(shots()[1].targetId).toBe(2);
  });
});

describe("createTowerCombatSystem line of sight", () => {
  const makeBuilding = (gridX: number, gridZ: number): Building => ({
    id: 1,
    gridX,
    gridZ,
    x: gridX,
    z: gridZ,
    shape: "box",
    width: 0.4,
    depth: 0.4,
    height: 1,
    color: "#fff",
  });
  const enemyA = (): Enemy => ({ ...makeEnemy(1), x: 1, z: 0 });
  const enemyB = (): Enemy => ({ ...makeEnemy(2), x: 0, z: 1 });

  it("skips a hidden enemy and fires at a visible target", () => {
    spawnLevel([makeBuilding(0.5, 0)]);
    enemyActions(testWorld).spawnEnemy(enemyA());
    enemyActions(testWorld).spawnEnemy(enemyB());
    tick(1);

    expect(shots()).toHaveLength(1);
    expect(shots()[0].targetId).toBe(2);
  });

  it("fires at the nearest enemy when a building is off the sight line", () => {
    spawnLevel([makeBuilding(0, 0.5)]);
    enemyActions(testWorld).spawnEnemy(enemyA());
    enemyActions(testWorld).spawnEnemy(enemyB());
    tick(1);

    expect(shots()[0].targetId).toBe(1);
  });

  it("does not fire when every in-range enemy is hidden", () => {
    spawnLevel([makeBuilding(0.5, 0)]);
    enemyActions(testWorld).spawnEnemy(enemyA());
    tick(1);

    expect(shots()).toHaveLength(0);
  });

  it("checks every building independently", () => {
    spawnLevel([makeBuilding(0.5, 0.5), makeBuilding(0.5, 0)]);
    enemyActions(testWorld).spawnEnemy(enemyA());
    enemyActions(testWorld).spawnEnemy(enemyB());
    tick(1);

    expect(shots()[0].targetId).toBe(2);
  });
});

describe("createTowerCombatSystem targeting", () => {
  const enemyA = (): Enemy => ({
    ...makeEnemy(1),
    x: 1,
    z: 0,
    health: 10,
    maxHealth: 10,
  });
  const enemyB = (): Enemy => ({
    ...makeEnemy(2),
    x: 1,
    z: 1,
    health: 80,
    maxHealth: 80,
  });

  it.each([
    ["lowest", 1],
    ["highest", 2],
  ] as const)("supports the %s strategy", (targeting, targetId) => {
    findTowerEntityById(testWorld, tower.id)?.set(TowerTargetingTrait, {
      value: targeting,
    });
    enemyActions(testWorld).spawnEnemy(enemyA());
    enemyActions(testWorld).spawnEnemy(enemyB());
    tick(1);

    expect(shots()[0].targetId).toBe(targetId);
  });

  it("keeps a focused target and falls back when it dies", () => {
    findTowerEntityById(testWorld, tower.id)?.set(TowerTargetingTrait, {
      value: "focused",
    });
    enemyActions(testWorld).spawnEnemy(enemyA());
    enemyActions(testWorld).spawnEnemy(enemyB());

    tick(1);
    expect(shots()[0].targetId).toBe(1);
    tick(2);
    expect(shots()[1].targetId).toBe(1);

    enemyActions(testWorld).updateEnemy(1, { health: 0 });
    tick(3);
    expect(shots()[2].targetId).toBe(2);
  });
});

describe("createTowerCombatSystem turret aim", () => {
  // A frame driven with an explicit per-frame delta, so the turret's eased
  // turn step is exercised at a real per-frame rate instead of the
  // fully-converging delta of 1 the default `tick` uses.
  const tickWithDelta = (deltaSeconds: number, simulationTimeSeconds: number) =>
    combat.tick({
      deltaSeconds,
      simulationTimeSeconds,
      canResolveGameplay: true,
    });

  // Registers a bare turret node (at the given world position, identity
  // rotation) the same way the model would once it loads, so the sim's aim
  // pass can mirror the yaw onto it and read the muzzle from its matrix.
  // The bridge is the `TurretNodeRef` trait, written through the tower
  // actions (the old `combat.registerTurretNode` method is gone).
  const registerTurretNode = (
    position: [number, number, number] = [0, 0, 0]
  ): Object3D => {
    const node = new Object3D();
    node.position.set(position[0], position[1], position[2]);
    towerActions(testWorld).registerTurretNode(tower.id, node);
    return node;
  };

  it("holds its aim instead of swinging back to rest when the target leaves", () => {
    const node = registerTurretNode();
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    // Fire once: the barrel swings to the enemy and stays there.
    tick(1);
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(Math.PI / 2, 2);
    expect(node.rotation.y).toBeCloseTo(Math.PI / 2, 2);

    // The enemy dies; with nothing in range the turret holds its last aim
    // (it does not swing back to the rest muzzle).
    enemyActions(testWorld).removeEnemy(1);
    tick(2);
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(Math.PI / 2, 2);
    expect(node.rotation.y).toBeCloseTo(Math.PI / 2, 2);
  });

  it("reports the picked target for the idle-animation scan", () => {
    // No enemy in range: the idle scan may take over the turret's yaw.
    expect(combat.hasTowerTarget(tower.id)).toBe(false);
    expect(combat.hasTowerTarget(999)).toBe(false);

    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): in range
    tick(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(true);

    // Once the target is gone the sim releases the turret to the idle scan.
    enemyActions(testWorld).removeEnemy(1);
    tick(2);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);
  });

  it("starts a fresh aim from the node's visible yaw when an idle scan has drifted it", () => {
    // The stored logical yaw is 0 (no target yet), but the view layer's idle
    // scan has drifted the visible turret node's yaw in the meantime.
    const node = registerTurretNode();
    node.rotation.y = 0.4;

    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg away
    tick(1);

    // The first aim step must start from the visible yaw (0.4), not the
    // stored logical yaw (0) — stepping from 0.4 eases a shorter remaining
    // arc toward the 90 deg target, so the result sits closer to 0.4 than a
    // step from 0 would. The mesh never snaps on target acquisition.
    const expectedFromVisible =
      0.4 +
      normalizeAngleDelta(Math.PI / 2 - 0.4) *
        (1 - Math.exp(-TOWER_TURN_LAMBDA * 1));
    expect(node.rotation.y).toBeCloseTo(expectedFromVisible, 6);
    const expectedFromStored =
      0 +
      normalizeAngleDelta(Math.PI / 2) * (1 - Math.exp(-TOWER_TURN_LAMBDA * 1));
    expect(Math.abs(node.rotation.y - expectedFromVisible)).toBeLessThan(
      Math.abs(node.rotation.y - expectedFromStored)
    );
    // The fire gate reads the same stepped value, so gate and mesh agree.
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(node.rotation.y, 6);
  });

  it("eases the turret toward the target across frames", () => {
    const node = registerTurretNode();
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    // Five small frames: the swing is the geometric ease 1 - exp(-8 * t).
    for (let i = 1; i <= 5; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    const expectedYaw =
      (Math.PI / 2) * (1 - Math.exp(-TOWER_TURN_LAMBDA * 5 * 0.016));
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(expectedYaw, 6);
    expect(node.rotation.y).toBeCloseTo(expectedYaw, 6);
  });

  it("does not fire until the barrel is aimed at the target", () => {
    // A fast fire rate (0.01) keeps the cooldown from binding, so the only
    // thing delaying the first shot is the aim tolerance — the barrel must
    // actually swing onto the 90-deg-away enemy before a projectile leaves.
    findTowerEntityById(testWorld, tower.id)?.set(FireRate, { value: 0.01 });
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    // Ten small frames: the swing is still well outside the 15 deg tolerance,
    // so the tower is in range and off cooldown but must not fire.
    for (let i = 1; i <= 10; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    expect(shots()).toHaveLength(0);

    // Six more frames: the barrel has swung within the tolerance and the
    // first shot goes out at the enemy.
    for (let i = 11; i <= 16; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    // The fast fire rate (0.01) lets the tower fire every frame once aimed,
    // so the shot count is the number of frames since the aim settled — the
    // first shot's target is what the gate is about.
    const fired = shots();
    expect(fired.length).toBeGreaterThan(0);
    expect(fired[0].targetId).toBe(1);
  });

  it("spawns the projectile at the barrel tip once the turret node is registered", () => {
    const node = registerTurretNode(); // identity, at the origin
    // Target straight ahead on the rest muzzle axis (+Z), so the barrel does
    // not swing and the node stays at identity — the tip is the rest muzzle.
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 0.5 });

    tick(1);
    expect(shots()).toHaveLength(1);

    const muzzle = basicConfig.muzzle.muzzle!;
    const shot = shots()[0];
    // The node is at the origin with identity orientation, so the world
    // barrel tip is the local rest muzzle.
    expect(shot.startX).toBeCloseTo(muzzle.x, 5);
    expect(shot.startY).toBeCloseTo(muzzle.y, 5);
    expect(shot.startZ).toBeCloseTo(muzzle.z, 5);
    // The fire receipt carries the same world position the sound reads.
    const fireWorld = testWorld
      .queryFirst(towerFireReceipt)
      ?.get(towerFireReceipt)?.worldPosition;
    expect(fireWorld).not.toBeNull();
    expect(fireWorld!.x).toBeCloseTo(muzzle.x, 5);
    expect(fireWorld!.y).toBeCloseTo(muzzle.y, 5);
    expect(fireWorld!.z).toBeCloseTo(muzzle.z, 5);
    // The node mirrors the logical aim (here the rest direction, yaw 0).
    expect(node.rotation.y).toBeCloseTo(0, 5);
  });

  it("bakes the muzzle through the turret node's world transform", () => {
    // The node carries a rotated, translated world transform (the footing's
    // surface pose plus the model's fit scale in the live scene). The shot
    // must spawn at the tip the node's matrix maps the local muzzle to — the
    // same point the fire flash is parented to.
    const node = registerTurretNode();
    node.position.set(3, 7, -2);
    node.rotation.y = Math.PI / 3;
    node.updateMatrixWorld(true);
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 0.5 });

    // Let the barrel swing onto the target first (the fire gate holds off
    // until the aim settles), then fire.
    tick(0.5);
    tick(1);
    expect(shots()).toHaveLength(1);

    const muzzle = basicConfig.muzzle.muzzle!;
    const shot = shots()[0];
    // The tip rotated by the node's yaw at fire time (the aim pass swung the
    // barrel onto the target before firing) and lifted by its position: the
    // exact world point `localToWorld` maps the local muzzle to.
    const yaw = node.rotation.y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const expected = {
      x: cos * muzzle.x + sin * muzzle.z + 3,
      y: muzzle.y + 7,
      z: -sin * muzzle.x + cos * muzzle.z - 2,
    };
    expect(shot.startX).toBeCloseTo(expected.x, 5);
    expect(shot.startY).toBeCloseTo(expected.y, 5);
    expect(shot.startZ).toBeCloseTo(expected.z, 5);
  });

  it("cancels the menu planet-spin rotation when baking the muzzle tip", () => {
    // The menu ticks combat with ambient towers inside the `PlanetSpin`
    // group, whose spin is re-applied by the view when the pools render — a
    // spin-baked muzzle would leave the barrel tip at a stale angle. The
    // bake must strip the spin and stay in the flat planet frame.
    const spin = new Object3D();
    spin.name = "planet-spin";
    spin.rotation.y = 0.7;
    const node = registerTurretNode();
    spin.add(node);
    node.position.set(3, 7, -2);
    node.rotation.y = Math.PI / 3;
    spin.updateMatrixWorld(true);
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 0.5 });

    // Let the barrel swing onto the target first (the fire gate holds off
    // until the aim settles), then fire.
    tick(0.5);
    tick(1);
    expect(shots()).toHaveLength(1);

    const muzzle = basicConfig.muzzle.muzzle!;
    const shot = shots()[0];
    // Same tip as without the spin group: the footing pose and the mirrored
    // aim yaw, with the spin cancelled out.
    const yaw = node.rotation.y;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const expected = {
      x: cos * muzzle.x + sin * muzzle.z + 3,
      y: muzzle.y + 7,
      z: -sin * muzzle.x + cos * muzzle.z - 2,
    };
    expect(shot.startX).toBeCloseTo(expected.x, 5);
    expect(shot.startY).toBeCloseTo(expected.y, 5);
    expect(shot.startZ).toBeCloseTo(expected.z, 5);
  });

  it("falls back to the tower-centre emitter while the turret node is missing", () => {
    // No `registerTurretNode` call: the model is still "loading", so the shot
    // leaves the old centre emitter (surface + 0.7 * normal), not the barrel.
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0)

    tick(1);
    expect(shots()).toHaveLength(1);

    const shot = shots()[0];
    const expected = flatCombatPointToWorldPosition(
      tower.x,
      tower.z,
      0.7, // towerHeight (1) * 0.7
      getPlanetRadius(8, 1)
    );
    expect(shot.startX).toBeCloseTo(expected.x, 5);
    expect(shot.startY).toBeCloseTo(expected.y, 5);
    expect(shot.startZ).toBeCloseTo(expected.z, 5);
  });
});

describe("createTowerCombatSystem disabled gate", () => {
  it("does not fire or track while a tower is disabled, and resumes when re-enabled", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // Inside a corrupter's field: the CorrupterAuraSystem tags the tower.
    const entity = findTowerEntityById(testWorld, tower.id);
    entity?.add(IsDisabled());
    tick(1);
    expect(shots()).toHaveLength(0);
    // And it is inert: the sim is not tracking a target for it.
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

    // The corrupter leaves: the tag is removed and the tower can fire again.
    entity?.remove(IsDisabled);
    tick(2);
    expect(shots()).toHaveLength(1);
  });

  it("releases the picked target the moment a tower that already has one is disabled", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // The tower acquires and fires at a target, so it holds the `Targeting`
    // relation.
    tick(1);
    expect(shots()).toHaveLength(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(true);

    // It enters a corrupter's field while tracking: the gate must drop the
    // `Targeting` relation (not just stop firing), so the view's idle scan
    // resumes instead of being suppressed by a stale pick.
    const entity = findTowerEntityById(testWorld, tower.id);
    entity?.add(IsDisabled());
    tick(2);
    expect(shots()).toHaveLength(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

    // Re-enabled, the tower re-selects a valid target and fires again.
    entity?.remove(IsDisabled);
    tick(3);
    expect(shots()).toHaveLength(2);
  });
});

describe("createTowerCombatSystem deploy gate", () => {
  it("does not fire or track while a tower is deploying, and resumes when it settles", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // A freshly placed tower is marked deploying (its drop is in flight).
    towerActions(testWorld).markTowerDeploying(tower.id, true);
    tick(1);
    expect(shots()).toHaveLength(0);
    // And it is inert: the sim is not tracking a target for it.
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

  // The drop settles: the gate clears and the tower can fire again.
  towerActions(testWorld).markTowerDeploying(tower.id, false);
  tick(2);
  expect(shots()).toHaveLength(1);
});

describe("createTowerCombatSystem chain lightning", () => {
  const chainConfig: TowerConfig = {
    id: "chain",
    name: "Chain Lightning",
    cost: 200,
    damage: 25,
    range: 3.5,
    fireRate: 2,
    targeting: "nearest",
    projectileType: "chain",
    projectileSpeed: 7,
    maxChainHops: 3,
    chainDamageMultiplierPerHop: 0.7,
    color: "#fbbf24",
    description: "",
    model: { url: "assets/models/tower_chain.glb", node: "Tower_Chain_ROOT" },
    muzzle: { turretNode: "Field_Array", muzzle: { x: -0.0092, y: 0.764, z: 1.0387 } },
  };

  const spawnChainTower = () => {
    useGameStore.setState({
      towerTypes: { chain: chainConfig } as Record<Tower["type"], TowerConfig>,
    });
    publishGameConfigToWorld(testWorld, {
      towerTypes: { chain: chainConfig } as Record<Tower["type"], TowerConfig>,
      enemyTypes: null,
      enemyUpgrades: null,
      tileSize: 1,
      towerSellPriceMultiplier: 1,
      towerHeight: 1,
      fullRefund: true,
    });
    towerActions(testWorld).spawnTower(5, "chain", 0, 0, 0, 0);
  };

  it("spawns a chain projectile when it fires", () => {
    spawnChainTower();
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    // The chain tower's fire rate is 2 s between shots; the basic tower's is
    // 1 s, so a single 1 s tick would not be enough for a chain shot.
    tick(2.5);
    const chainShots = shots().filter(
      (shot) => shot.projectileType === "chain"
    );
    expect(chainShots).toHaveLength(1);
    expect(chainShots[0].chainQueue).toBeDefined();
  });
});
});
