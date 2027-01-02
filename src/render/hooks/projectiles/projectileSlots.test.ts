import { createWorld } from "koota";
import { Color, Group, Vector3 } from "three";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { createPoolController } from "../../graphics/InstancedPool";
import {
  createDefaultProjectileState,
  IsProjectile,
  ProjectileState,
  type ProjectileStateData,
} from "../../../game/ecs/traits/projectile";
import { createChainArcPool } from "./chainArcs";
import { createChainLightPool } from "./chainLights";
import { createProjectileSlots } from "./projectileSlots";

const createMesh = () => {
  const slot = Object.assign(new Group(), { color: new Color() });
  return { slot, pool: createPoolController({ current: [slot] }, 1) };
};

const setup = () => {
  const world = createWorld();
  const arcs = createChainArcPool("#ffffff");
  const lights = createChainLightPool();
  const sphere = createMesh();
  const rocket = createMesh();
  const beam = createMesh();
  const bullet = createMesh();
  const trail = createMesh();
  const slots = createProjectileSlots(
    {
      sphere: sphere.pool,
      rocket: rocket.pool,
      beam: beam.pool,
      bullet: bullet.pool,
      trail: trail.pool,
    },
    arcs,
    lights,
    "#ffffff"
  );
  const spawn = (state: Partial<ProjectileStateData>) =>
    world.spawn(
      IsProjectile,
      ProjectileState({
        ...createDefaultProjectileState(),
        id: 1,
        startX: 1,
        currentX: 2,
        velocityX: 5,
        ...state,
      })
    );
  const sync = (time = 0, reduced = false) =>
    slots.sync(world, time, 0.1, reduced);
  onTestFinished(() => {
    slots.clear();
    arcs.dispose();
    world.destroy();
  });
  return {
    spawn,
    sync,
    slots,
    arcs,
    lights,
    sphere,
    rocket,
    beam,
    bullet,
    trail,
  };
};

describe("projectile visual slots", () => {
  it("launches the Sniper bullet at the muzzle and turns its nose along the shot", () => {
    const { spawn, sync, bullet, sphere } = setup();
    spawn({ towerType: "sniper", startX: 3, currentX: 4, velocityX: 38 });
    sync();
    expect(sphere.pool.isInUse(0)).toBe(false);
    expect(bullet.pool.isInUse(0)).toBe(true);
    expect(bullet.slot.position.x).toBe(3);
    expect(
      new Vector3(0, 1, 0).applyQuaternion(bullet.slot.quaternion).x
    ).toBeCloseTo(1);
    sync();
    expect(bullet.slot.position.x).toBe(4);
  });

  it("reuses a full trail pool on same-id replacement and poses the rocket at launch first", () => {
    const { spawn, sync, sphere, rocket, trail } = setup();
    const first = spawn({});
    sync();
    expect(sphere.slot.position.x).toBe(1);
    expect(trail.pool.isInUse(0)).toBe(true);
    first.destroy();
    const next = spawn({
      projectileType: "rocket",
      startX: 8,
      currentX: 10,
      color: "#ff0000",
    });
    sync();
    expect(sphere.pool.isInUse(0)).toBe(false);
    expect(rocket.slot.position.x).toBe(8);
    expect(trail.slot.position.x).toBeCloseTo(7.6);
    expect(trail.slot.color.getHex()).toBe(0xff0000);

    next.set(ProjectileState, {
      ...next.get(ProjectileState)!,
      velocityX: 0,
      velocityY: -5,
    });
    sync();
    expect(rocket.slot.position.x).toBe(10);
    const nose = new Vector3(0, 1, 0).applyQuaternion(rocket.slot.quaternion);
    expect(nose.y).toBeCloseTo(-1);
    expect(trail.slot.position.y).toBeCloseTo(0.4);
  });

  it("keeps beams fixed between launch endpoints without taking a trail", () => {
    const { spawn, sync, beam, trail } = setup();
    spawn({ projectileType: "beam", targetX: 7, currentX: 99 });
    sync();
    sync();
    expect(beam.slot.position.x).toBe(4);
    expect(beam.slot.scale.y).toBe(6);
    expect(trail.pool.getStats().inUse).toBe(0);
  });

  it("caps independent light and arc pools, then parks every active slot on clear", () => {
    const { spawn, sync, slots, arcs, lights } = setup();
    for (let id = 1; id <= 9; id++) spawn({ projectileType: "chain", id });
    sync();
    sync();
    expect(arcs.items.filter((arc) => arc.root.visible)).toHaveLength(8);
    expect(lights.lights.filter((light) => light.intensity > 0)).toHaveLength(
      2
    );
    slots.clear();
    expect(arcs.items.every((arc) => !arc.root.visible)).toBe(true);
    expect(lights.lights.every((light) => light.intensity === 0)).toBe(true);
    sync();
    expect(arcs.items.filter((arc) => arc.root.visible)).toHaveLength(8);
    expect(lights.lights.filter((light) => light.intensity > 0)).toHaveLength(
      2
    );
  });

  it("freezes jitter and skips trails under reduced motion while the end flash still decays", () => {
    const { spawn, sync, arcs, lights, trail } = setup();
    spawn({});
    const bolt = spawn({ projectileType: "chain", id: 2 });
    sync(0, true);
    sync(1, true);
    expect(trail.pool.getStats().inUse).toBe(0);
    const { core } = arcs.items.find((arc) => arc.root.visible)!;
    const positions = core.getAttribute("instanceStart").array;
    const before = positions.slice();
    const colors = core.getAttribute("instanceColorStart").array;
    const base = colors[0];
    expect(
      lights.lights.find((light) => light.intensity > 0)?.position.x
    ).toBeCloseTo(2.25);
    bolt.set(ProjectileState, {
      ...bolt.get(ProjectileState)!,
      finalFlash: true,
    });
    sync(2, true);
    expect(positions).toEqual(before);
    expect(colors[0]).toBeCloseTo(base * 2.2);
    expect(
      lights.lights.find((light) => light.intensity > 0)?.position.x
    ).toBeCloseTo(2);
    for (let frame = 1; frame <= 8; frame++) sync(2 + frame, true);
    expect(colors[0]).toBeCloseTo(base);
    sync(12, false);
    expect(positions).not.toEqual(before);
  });

  it("disposes each arc geometry and both shared materials exactly once", () => {
    const arcs = createChainArcPool("#fff");
    const geometries = arcs.items.flatMap(({ core, glow }) => [core, glow]);
    const materials = arcs.items[0].root.children
      .filter((line) => line instanceof LineSegments2)
      .map((line) => line.material);
    expect(materials).toHaveLength(2);
    const disposals = [...geometries, ...materials].map((resource) =>
      vi.spyOn(resource, "dispose")
    );
    arcs.dispose();
    for (const dispose of disposals) expect(dispose).toHaveBeenCalledTimes(1);
  });
});
