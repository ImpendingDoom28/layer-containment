import type { Entity, World } from "koota";

import type { InstancedPoolRef } from "../../graphics/InstancedPool";
import { projectileQuery } from "../../../game/ecs/systems/projectileSystem";
import type { ProjectileStateData } from "../../../game/ecs/traits/projectile";
import { IsLevel, LevelGrid } from "../../../game/ecs/traits/level";
import { SNIPER_MODEL_SCALE } from "../../../game/mechanics/muzzlePosition";
import type { ChainArcPool } from "./chainArcs";
import type { ChainLightPool } from "./chainLights";
import {
  setBeamPose,
  setBoltLightPose,
  setOrientedProjectilePose,
  setTrailPose,
} from "./projectilePoses";

export type VisualPoolKind = "sphere" | "beam" | "bolt" | "rocket" | "bullet";

const resolveVisualPool = ({
  projectileType,
  towerType,
}: ProjectileStateData): VisualPoolKind => {
  if (projectileType === "beam") return "beam";
  if (projectileType === "chain") return "bolt";
  if (projectileType === "rocket") return "rocket";
  if (towerType === "sniper" && projectileType === "single") return "bullet";
  return "sphere";
};

type Binding =
  | { kind: "bolt"; light: number; arc: number }
  | { kind: Exclude<VisualPoolKind, "bolt">; instance: number; trail: number };

type MeshPools = Record<
  Exclude<VisualPoolKind, "bolt"> | "trail",
  InstancedPoolRef | null
>;

export const createProjectileSlots = (
  pools: MeshPools,
  arcs: ChainArcPool,
  lights: ChainLightPool,
  defaultColor: string
) => {
  // A restart can reuse projectile ids. Entity handles distinguish replacements.
  const bindings = new Map<Entity, Binding>();
  const live = new Set<Entity>();

  const release = (binding: Binding) => {
    if (binding.kind === "bolt") {
      lights.release(binding.light);
      arcs.release(binding.arc);
    } else {
      if (binding.instance >= 0) pools[binding.kind]?.release(binding.instance);
      if (binding.trail >= 0) pools.trail?.release(binding.trail);
    }
  };

  const bind = (
    state: ProjectileStateData,
    reducedMotion: boolean
  ): Binding => {
    const kind = resolveVisualPool(state);
    const color = state.color || defaultColor;
    if (kind === "bolt") {
      // Arcs and lights can run out independently.
      const light = lights.acquire(color);
      const arc = arcs.acquire(color, state);
      return { kind, light, arc };
    }

    const pool = pools[kind];
    const instance = pool?.acquire() ?? -1;
    const trail =
      kind !== "beam" && !reducedMotion ? (pools.trail?.acquire() ?? -1) : -1;
    if (instance >= 0)
      pool?.setColor(instance, kind === "bullet" ? "#ffffff" : color);
    if (trail >= 0) pools.trail?.setColor(trail, color);
    return { kind, instance, trail };
  };

  const sync = (
    world: World,
    time: number,
    projectileSize: number,
    reducedMotion: boolean
  ) => {
    const projectiles = world.query(projectileQuery);
    // Sweep first so a replacement can reuse the last free slot this frame.
    live.clear();
    for (const entity of projectiles) live.add(entity);
    for (const [entity, binding] of bindings) {
      if (live.has(entity)) continue;
      release(binding);
      bindings.delete(entity);
    }

    let bulletScale: number | undefined;
    projectiles.readEach(([state], entity) => {
      let binding = bindings.get(entity);
      const launch = !binding;
      if (!binding) {
        binding = bind(state, reducedMotion);
        bindings.set(entity, binding);
      }

      // Show the muzzle pose on the bind frame even if the sim has moved on.
      if (binding.kind === "bolt") {
        if (!launch) arcs.update(binding.arc, state, time, reducedMotion);
        setBoltLightPose(lights, binding.light, state, launch);
        return;
      }

      const { kind, instance, trail } = binding;
      const pool = pools[kind];
      if (pool && instance >= 0) {
        if (kind === "beam") {
          if (launch) setBeamPose(pool, instance, state);
        } else if (kind === "bullet") {
          bulletScale ??=
            SNIPER_MODEL_SCALE *
            (world.queryFirst(IsLevel, LevelGrid)?.get(LevelGrid)?.tileSize ??
              1);
          setOrientedProjectilePose(pool, instance, state, launch, bulletScale);
        } else if (kind === "rocket") {
          setOrientedProjectilePose(pool, instance, state, launch);
        } else if (launch) {
          pool.setPosition(instance, state.startX, state.startY, state.startZ);
          pool.setScale(instance, 1, 1, 1);
        } else {
          pool.setPosition(
            instance,
            state.currentX,
            state.currentY,
            state.currentZ
          );
        }
      }
      if (trail >= 0 && pools.trail) {
        setTrailPose(pools.trail, trail, state, projectileSize, launch);
      }
    });
  };

  const clear = () => {
    for (const binding of bindings.values()) release(binding);
    bindings.clear();
    live.clear();
  };

  return { sync, clear };
};
