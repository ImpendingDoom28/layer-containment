import { setTestStatus } from "@/testing/status";
import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { beforeEach, describe, expect, it } from "vitest";
import { InstancedMesh, Matrix4, Mesh, Object3D, Sprite, Vector3 } from "three";

import { BEAM_RADIUS } from "../../graphics/beamAppearance";
import { SimulationClockProvider } from "../../contexts/SimulationClockContext";
import { useGameStore } from "../../../app/stores/useGameStore";
import { useSettingsStore } from "../../../app/stores/useSettingsStore";
import { gameEvents } from "../../../shared/eventEmitter";
import { GameEvent } from "../../../game/types/enums/events";
import type { Tower as TowerInstance } from "../../../game/types/game";
import { TowerFireFX } from "./TowerFireFX";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

// The test renderer never advances the clock, so the test drives raw elapsed
// time by writing to the scene clock directly.
let sceneClock: { elapsedTime: number };

const TOWER_ID = 42;
const MUZZLE = { x: 0, y: 0.37, z: 1.07 };
const ORIGIN = { x: 0, y: 0, z: 0 };
const tower: TowerInstance = {
  id: TOWER_ID,
  type: "basic",
  color: "#3b82f6",
  muzzle: { muzzle: MUZZLE },
  fireRate: 1,
} as TowerInstance;

// Mirrored recoil constants so the assertions stay exact.
const PULLBACK_FRACTION = 0.15;
const MIN_SCALE = 0.95;
// Unit direction from the tip (muzzle) toward the rest position.
const kickDirection = (rest: { x: number; y: number; z: number }) =>
  new Vector3(
    rest.x - MUZZLE.x,
    rest.y - MUZZLE.y,
    rest.z - MUZZLE.z
  ).normalize();
// Kick magnitude: a fraction of the tip→base distance scaled by the rest scale.
const kickLength = (rest: { x: number; y: number; z: number }, scale: number) =>
  new Vector3(
    MUZZLE.x - rest.x,
    MUZZLE.y - rest.y,
    MUZZLE.z - rest.z
  ).length() *
  PULLBACK_FRACTION *
  scale;

// Captures the scene clock so a test can drive raw elapsed time directly.
const ClockCapture = () => {
  const clock = useThree((s) => s.clock) as unknown as { elapsedTime: number };
  sceneClock = clock;
  return null;
};

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const createHarness = async (
  modelTower = tower,
  getLaserChargeStartedAt?: (towerId: number) => number
) => {
  // Ref bags keep their identity across re-renders, like the real `Tower`'s
  // `useRef` props.
  const turret = new Object3D();
  const barrel = new Object3D();
  turret.add(barrel);
  // Nullable so a test can detach the nodes.
  const turretRef: { current: Object3D | null } = { current: turret };
  const barrelRef: { current: Object3D | null } = { current: barrel };
  const renderer = await ReactThreeTestRenderer.create(
    <SimulationClockProvider>
      <ClockCapture />
      <TowerFireFX
        tower={modelTower}
        color={modelTower.color}
        turretNodeRef={turretRef}
        barrelNodeRef={barrelRef}
        towerHeight={1}
        getLaserChargeStartedAt={getLaserChargeStartedAt}
      />
    </SimulationClockProvider>
  );
  return { renderer, turret, barrel, turretRef, barrelRef };
};

// Finds the flash Sprite in the scene graph (added imperatively, so RTTR's
// `findAll` doesn't see it).
const findSprite = (renderer: Renderer): Sprite => {
  const scene = renderer.scene.instance as Object3D;
  const found: Sprite[] = [];
  scene.traverse((o) => {
    if (o instanceof Sprite) found.push(o);
  });
  expect(found.length).toBe(1);
  return found[0];
};

const getSprite = (turret: Object3D): Sprite => {
  const sprite = turret.children.find((c) => c instanceof Sprite) as
    Sprite | undefined;
  expect(sprite).toBeDefined();
  return sprite!;
};

const advanceFrame = async (renderer: Renderer, rawTime: number) => {
  await ReactThreeTestRenderer.act(async () => {
    sceneClock.elapsedTime = rawTime;
    await renderer.advanceFrames(1, 1);
  });
};

const emitFire = (towerId: number) =>
  gameEvents.emit(GameEvent.TOWER_FIRE, { towerId });

beforeEach(() => {
  setTestStatus("playing");
  useGameStore.setState({ isPageVisible: true });
  useSettingsStore.setState({ pauseWhenTabHidden: false });
});

describe("TowerFireFX", () => {
  it("flashes the muzzle sprite at the barrel tip on a shot, then hides it", async () => {
    const { renderer, turret } = await createHarness();
    try {
      await advanceFrame(renderer, 0);
      const sprite = getSprite(turret);
      expect(sprite.visible).toBe(false);

      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      await advanceFrame(renderer, 1);
      expect(sprite.visible).toBe(true);
      expect(sprite.material.opacity).toBeGreaterThan(0);
      expect(sprite.position.z).toBeCloseTo(1.07, 5);

      // Past the flash duration the sprite is hidden.
      await advanceFrame(renderer, 1.2);
      expect(sprite.visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });

  it("shows the fallback flash on a shot before the turret node is registered", async () => {
    const { renderer, turretRef, barrelRef } = await createHarness();
    try {
      // Detach the nodes so the FX has no turret to attach the sprite to.
      turretRef.current = null;
      barrelRef.current = null;
      await advanceFrame(renderer, 0);

      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      await advanceFrame(renderer, 1);
      // The sprite must be attached to the fallback group, not skipped.
      const sprite = findSprite(renderer);
      expect(sprite.visible).toBe(true);
      expect(sprite.parent).toBeTruthy();
      expect(sprite.parent?.type).toBe("Group");
      // Fallback height for a non-laser tower.
      expect(sprite.position.y).toBeCloseTo(0.7, 5);
    } finally {
      renderer.unmount();
    }
  });

  it("recoils only the barrel: it kicks back toward the base and shrinks on the shot, then springs back", async () => {
    const { renderer, turret, barrel } = await createHarness();
    try {
      await advanceFrame(renderer, 0);
      expect(barrel.position.length()).toBeCloseTo(0, 5);
      expect(barrel.scale.x).toBeCloseTo(1, 5);
      expect(turret.position.length()).toBeCloseTo(0, 5);
      expect(turret.rotation.x).toBe(0);
      expect(turret.scale.x).toBeCloseTo(1, 5);

      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      // The barrel has kicked back and shrunk to 0.95×.
      await advanceFrame(renderer, 1);
      const displacement = new Vector3().copy(barrel.position);
      expect(displacement.length()).toBeCloseTo(kickLength(ORIGIN, 1), 2);
      expect(
        displacement.normalize().dot(kickDirection(ORIGIN))
      ).toBeGreaterThan(0.999);
      expect(barrel.scale.x).toBeCloseTo(MIN_SCALE, 5);
      expect(turret.position.length()).toBeCloseTo(0, 5);
      expect(turret.rotation.x).toBe(0);
      expect(turret.scale.x).toBeCloseTo(1, 5);

      // By the end of the recoil the barrel is back at rest.
      await advanceFrame(renderer, 1.3);
      expect(barrel.position.length()).toBeCloseTo(0, 5);
      expect(barrel.scale.x).toBeCloseTo(1, 5);
    } finally {
      renderer.unmount();
    }
  });

  it("holds the Sniper rails at full kick, then returns them slowly along the bore", async () => {
    const muzzle = { x: 0, y: 0.56, z: 1.05 };
    const { renderer, barrel } = await createHarness({
      ...tower,
      type: "sniper",
      muzzle: { muzzle },
    });
    try {
      barrel.position.set(0, muzzle.y, 0);
      await advanceFrame(renderer, 0);
      const round = barrel.getObjectByName("SniperLoadedRound");
      expect(round?.visible).toBe(true);
      expect(round?.position.z).toBeCloseTo(0.926);
      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      await advanceFrame(renderer, 1);
      const fullKick = -muzzle.z * PULLBACK_FRACTION;
      expect(barrel.position.toArray()).toEqual([0, muzzle.y, fullKick]);
      expect(round?.visible).toBe(false);
      expect(barrel.scale.toArray()).toEqual([1, 1, 1]);

      await advanceFrame(renderer, 1.08);
      expect(barrel.position.z).toBe(fullKick);

      await advanceFrame(renderer, 1.475);
      expect(barrel.position.x).toBe(0);
      expect(barrel.position.y).toBe(muzzle.y);
      expect(barrel.position.z).toBeCloseTo(fullKick / 2, 5);
      expect(barrel.scale.toArray()).toEqual([1, 1, 1]);

      await advanceFrame(renderer, 1.86);
      expect(barrel.position.toArray()).toEqual([0, muzzle.y, 0]);
      expect(round?.visible).toBe(true);
    } finally {
      renderer.unmount();
    }
  });

  it("connects the spinning core to the muzzle during Laser discharge", async () => {
    const muzzle = { x: 0, y: 0.3761, z: 1.109 };
    let chargeAt = 0.5;
    const { renderer, turret, barrel } = await createHarness(
      { ...tower, type: "laser", muzzle: { muzzle } },
      () => chargeAt
    );
    turret.scale.setScalar(0.9);
    const core = new Object3D();
    core.name = "Laser_CoreLens";
    core.position.set(0, 0.0861, 0.032);
    barrel.add(core);
    const emitter = new Object3D();
    emitter.name = "Laser_CoreEmitter";
    emitter.position.set(0, 0.0861, 0.153);
    barrel.add(emitter);
    try {
      barrel.position.y = 0.29;
      await advanceFrame(renderer, 0.7);
      const motes = turret.getObjectByName(
        "LaserChargeParticles"
      ) as InstancedMesh;
      expect(motes.visible).toBe(true);
      const matrix = new Matrix4();
      motes.getMatrixAt(0, matrix);
      expect(new Vector3().setFromMatrixPosition(matrix).z).toBeCloseTo(0.001);
      chargeAt = -1;
      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      await advanceFrame(renderer, 1);
      expect(barrel.position.toArray()).toEqual([0, 0.29, 0]);
      expect(barrel.scale.toArray()).toEqual([1, 1, 1]);
      const ray = turret.children.find(
        (child) => child instanceof Mesh && child !== motes
      )!;
      expect(ray.visible).toBe(true);
      expect(ray.position.z - ray.scale.z / 2).toBeCloseTo(0.153);
      expect(ray.position.z + ray.scale.z / 2).toBeCloseTo(muzzle.z);
      expect(ray.scale.x * turret.scale.x).toBeCloseTo(BEAM_RADIUS);
      await advanceFrame(renderer, 1.06);
      motes.getMatrixAt(0, matrix);
      expect(new Vector3().setFromMatrixPosition(matrix).z).toBeGreaterThan(
        0.5
      );
      await advanceFrame(renderer, 1.16);
      expect(ray.visible).toBe(false);
      expect(motes.visible).toBe(false);
    } finally {
      renderer.unmount();
    }
  });

  it("recoils relative to the barrel's rest transform, not absolute rest", async () => {
    const { renderer, barrel } = await createHarness();
    try {
      // Non-identity rest pose so the kick must be relative to it.
      const rest = { x: 0.05, y: -0.1, z: 0 };
      barrel.position.set(rest.x, rest.y, rest.z);
      barrel.scale.setScalar(2);
      await advanceFrame(renderer, 0);

      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID);
      });
      // The kick is relative to the barrel's own pivot, scaled by the rest scale.
      await advanceFrame(renderer, 1);
      const displacement = new Vector3()
        .copy(barrel.position)
        .sub(new Vector3(rest.x, rest.y, rest.z));
      expect(displacement.length()).toBeCloseTo(kickLength(rest, 2), 2);
      expect(displacement.normalize().dot(kickDirection(rest))).toBeGreaterThan(
        0.999
      );
      expect(barrel.scale.x).toBeCloseTo(MIN_SCALE * 2, 5);

      // Back at exactly the rest pose when done.
      await advanceFrame(renderer, 1.3);
      expect(barrel.position.x).toBeCloseTo(rest.x, 5);
      expect(barrel.position.y).toBeCloseTo(rest.y, 5);
      expect(barrel.position.z).toBeCloseTo(rest.z, 5);
      expect(barrel.scale.x).toBeCloseTo(2, 5);
    } finally {
      renderer.unmount();
    }
  });

  it("ignores other towers' shots", async () => {
    const { renderer, turret, barrel } = await createHarness();
    try {
      await advanceFrame(renderer, 0);
      const sprite = getSprite(turret);

      await ReactThreeTestRenderer.act(async () => {
        emitFire(TOWER_ID + 1);
      });
      await advanceFrame(renderer, 1);
      expect(sprite.visible).toBe(false);
      expect(barrel.position.length()).toBeCloseTo(0, 5);
      expect(barrel.scale.x).toBeCloseTo(1, 5);
    } finally {
      renderer.unmount();
    }
  });
});
