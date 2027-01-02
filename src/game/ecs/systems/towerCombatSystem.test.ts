import { type World } from "koota";
import { beforeEach, describe, expect, it } from "vitest";

import {
  flatCombatPointToWorldPosition,
  getPlanetRadius,
} from "../../level/planetSurfaceMapping";
import { enemyActions } from "../actions/enemyActions";
import { levelActions } from "../actions/levelActions";
import { projectileActions } from "../actions/projectileActions";
import { publishGameConfigToWorld } from "../publishGameConfig";
import { runActions } from "../actions/runActions";
import { towerActions } from "../actions/towerActions";
import { towerFireReceipt } from "../traits/event";
import { GameConfigTowerTypes } from "../traits/gameConfig";
import {
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../traits/projectile";
import {
  Deployment,
  FireRate,
  IsDisabled,
  IsTower,
  TowerGrid,
  TowerTargeting as TowerTargetingTrait,
} from "../traits/tower";
import { testWorld } from "../world";
import { runProjectiles } from "./projectileSystem";
import { LASER_DISCHARGE_DURATION } from "../../constants/laserCharge";

const findTowerEntityById = (world: World, towerId: number) =>
  world.query(IsTower).find((e) => e.get(TowerGrid)?.id === towerId);
import { useGameStore } from "../../../app/stores/useGameStore";
import type { Building, Enemy, Tower, TowerConfig } from "../../types/game";
import {
  TOWER_TURN_LAMBDA,
  createTowerCombatSystem,
  type TowerCombatSystem,
} from "./towerCombatSystem";
import { createIdCounter } from "../../../shared/idCounter";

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

const projectileIds = createIdCounter();
const shots = (): ProjectileStateData[] => {
  const states: ProjectileStateData[] = [];
  testWorld.query(IsProjectile, ProjectileState).readEach(([state]) => {
    states.push(state);
  });
  return states;
};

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
  for (const entity of testWorld.query(towerFireReceipt)) entity.destroy();
  projectileActions(testWorld).clearProjectiles();
  runActions(testWorld).endRun();
  spawnLevel();
  useGameStore.setState({
    isPageVisible: true,
    towerTypes: { basic: basicConfig } as Record<Tower["type"], TowerConfig>,
    tileSize: 1,
    pathWidth: 1,
    towerHeight: 1,
  });
  publishGameConfigToWorld(testWorld, {
    towerTypes: { basic: basicConfig } as Record<Tower["type"], TowerConfig>,
    enemyTypes: null,
    enemyUpgrades: null,
    tileSize: 1,
    towerSellPriceMultiplier: 1,
    towerHeight: 1,
    fullRefund: true,
  });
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
    // Overrides a live entity's targeting strategy.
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
  // The default `tick`'s delta of 1 fully converges the ease.
  const tickWithDelta = (deltaSeconds: number, simulationTimeSeconds: number) =>
    combat.tick({
      deltaSeconds,
      simulationTimeSeconds,
      canResolveGameplay: true,
    });

  it("holds its aim instead of swinging back to rest when the target leaves", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    tick(1);
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(Math.PI / 2, 2);

    enemyActions(testWorld).removeEnemy(1);
    tick(2);
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(Math.PI / 2, 2);
  });

  it("reports the picked target for the idle-animation scan", () => {
    expect(combat.hasTowerTarget(tower.id)).toBe(false);
    expect(combat.hasTowerTarget(999)).toBe(false);

    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): in range
    tick(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(true);

    enemyActions(testWorld).removeEnemy(1);
    tick(2);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);
  });

  it("eases the turret toward the target across frames", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    for (let i = 1; i <= 5; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    const expectedYaw =
      (Math.PI / 2) * (1 - Math.exp(-TOWER_TURN_LAMBDA * 5 * 0.016));
    expect(combat.getTurretYaw(tower.id)).toBeCloseTo(expectedYaw, 6);
  });

  it("does not fire until the barrel is aimed at the target", () => {
    // A fast fire rate keeps the cooldown from binding.
    findTowerEntityById(testWorld, tower.id)?.set(FireRate, { value: 0.01 });
    enemyActions(testWorld).spawnEnemy(makeEnemy(1)); // (0.5, 0): 90 deg from rest

    for (let i = 1; i <= 10; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    expect(shots()).toHaveLength(0);

    for (let i = 11; i <= 16; i += 1) {
      tickWithDelta(0.016, i * 0.016);
    }
    const fired = shots();
    expect(fired.length).toBeGreaterThan(0);
    expect(fired[0].targetId).toBe(1);
  });

  it("fires from the fitted barrel without a scene or a model", () => {
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 0.5 });
    tick(1);
    const shot = shots()[0];
    const expected = flatCombatPointToWorldPosition(
      0,
      0,
      0.342 + 0.9 * 0.3731,
      getPlanetRadius(8, 1)
    );
    expect(shot.startY).toBeCloseTo(expected.y, 5);
    expect(shot.startZ).toBeCloseTo(0.9 * 1.071, 5);
    expect(
      testWorld.queryFirst(towerFireReceipt)?.get(towerFireReceipt)
        ?.worldPosition
    ).toEqual({ x: shot.startX, y: shot.startY, z: shot.startZ });
  });
});

describe("Laser charge", () => {
  beforeEach(() => {
    const laser: TowerConfig = {
      ...basicConfig,
      id: "laser",
      fireRate: 2,
      projectileType: "beam",
      projectileSpeed: 0,
      muzzle: {
        turretNode: "Azimuth002",
        muzzle: { x: 0, y: 0.3761, z: 1.109 },
      },
    };
    testWorld.set(GameConfigTowerTypes, {
      ...testWorld.get(GameConfigTowerTypes)!,
      laser,
    });
    towerActions(testWorld).spawnTower(tower.id, "laser", 0, 0, 0, 0);
  });

  it("charges before the first shot and uses the cooldown to charge subsequent shots", () => {
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 1.5 });
    tick(3);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(3);
    tick(3.3);
    expect(shots()).toHaveLength(0);

    tick(3.33);
    expect(shots()).toHaveLength(1);
    expect(shots()[0].startZ).toBeCloseTo(0.9 * 1.109, 5);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(-1);

    tick(5.02);
    expect(
      towerActions(testWorld).getLaserChargeStartedAt(tower.id)
    ).toBeCloseTo(5.01);
    expect(shots()).toHaveLength(1);
    tick(5.34);
    expect(shots()).toHaveLength(2);
  });

  it("drops the charge when the target leaves or the tower is disabled", () => {
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 1.5 });
    tick(3);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(3);
    enemyActions(testWorld).removeEnemy(1);
    tick(3.2);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(-1);

    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(2), x: 0, z: 1.5 });
    tick(3.25);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(
      3.25
    );
    findTowerEntityById(testWorld, tower.id)!.add(IsDisabled);
    tick(3.65);
    expect(towerActions(testWorld).getLaserChargeStartedAt(tower.id)).toBe(-1);
    expect(shots()).toHaveLength(0);
  });

  it("holds its firing yaw until the beam expires, even if its target dies", () => {
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(1), x: 0, z: 1.5 });
    tick(3);
    const firedAt = 3.33;
    tick(firedAt);
    const shotYaw = combat.getTurretYaw(tower.id);
    expect(shots()).toHaveLength(1);
    const expiresAt = firedAt + LASER_DISCHARGE_DURATION;
    expect(shots()[0].beamExpiresAt).toBe(expiresAt);
    enemyActions(testWorld).removeEnemy(1);
    enemyActions(testWorld).spawnEnemy({ ...makeEnemy(2), x: 1.5, z: 0 });
    const advance = (time: number) => {
      tick(time);
      runProjectiles(
        testWorld,
        {
          deltaSeconds: 0.1,
          simulationTimeSeconds: time,
          canResolveGameplay: true,
        },
        { beamDuration: LASER_DISCHARGE_DURATION, hitThreshold: 0.3 }
      );
    };
    advance(firedAt);
    advance(expiresAt - 0.01);
    expect(combat.getTurretYaw(tower.id)).toBe(shotYaw);
    expect(shots()).toHaveLength(1);
    advance(expiresAt);
    expect(combat.getTurretYaw(tower.id)).not.toBe(shotYaw);
    expect(shots()).toHaveLength(0);
  });
});

describe("createTowerCombatSystem disabled gate", () => {
  it("does not fire or track while a tower is disabled, and resumes when re-enabled", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    const entity = findTowerEntityById(testWorld, tower.id);
    entity?.add(IsDisabled());
    tick(1);
    expect(shots()).toHaveLength(0);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

    entity?.remove(IsDisabled);
    tick(2);
    expect(shots()).toHaveLength(1);
  });

  it("releases the picked target the moment a tower that already has one is disabled", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    tick(1);
    expect(shots()).toHaveLength(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(true);

    const entity = findTowerEntityById(testWorld, tower.id);
    entity?.add(IsDisabled());
    tick(2);
    expect(shots()).toHaveLength(1);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

    entity?.remove(IsDisabled);
    tick(3);
    expect(shots()).toHaveLength(2);
  });
});

describe("createTowerCombatSystem deploy gate", () => {
  it("does not fire or track while a tower is deploying, and resumes when it settles", () => {
    enemyActions(testWorld).spawnEnemy(makeEnemy(1));

    findTowerEntityById(testWorld, tower.id)!.add(Deployment);
    tick(1);
    expect(shots()).toHaveLength(0);
    expect(combat.hasTowerTarget(tower.id)).toBe(false);

    // The drop settles: the gate clears and the tower can fire again.
    tick(1.59);
    expect(shots()).toHaveLength(0);
    tick(2);
    expect(shots()).toHaveLength(1);
  });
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
    muzzle: {
      turretNode: "Field_Array",
      muzzle: { x: -0.0092, y: 0.764, z: 1.0387 },
    },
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
