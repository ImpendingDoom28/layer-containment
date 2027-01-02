/** Renderer-only view: reads projectile entity state each frame and drives the instanced pools + arc/light pools. */

import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, type ReactElement } from "react";
import type { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { useWorld } from "koota/react";

import type { InstancedPoolStats } from "../graphics/InstancedPool";
import { BEAM_EMISSIVE_INTENSITY } from "../graphics/beamAppearance";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { projectileQuery } from "../../game/ecs/systems/projectileSystem";
import type { ProjectileStateData } from "../../game/ecs/traits/projectile";
import { createChainArcPool } from "./projectiles/chainArcs";
import { createChainLightPool } from "./projectiles/chainLights";
import { createProjectileSlots } from "./projectiles/projectileSlots";
import {
  useProjectileMeshes,
  type InstancedProjectilesConfig,
} from "./projectiles/useProjectileMeshes";
import { useReducedMotion } from "../../app/hooks/useReducedMotion";

export type { ChainLightPool } from "./projectiles/chainLights";
export {
  computeTrailPose,
  type TrailPose,
} from "./projectiles/projectilePoses";
export type { VisualPoolKind } from "./projectiles/projectileSlots";
export type { InstancedProjectilesConfig, InstancedPoolStats };

export type InstancedProjectilesReturn = {
  InstancedProjectiles: ReactElement;
  getActiveProjectiles: () => ProjectileStateData[];
  /** Trail pool stats, or null until the controller is initialized. */
  getTrailPoolStats: () => InstancedPoolStats | null;
  /** The chain-arc pool's per-slot core + glow geometries (test support). */
  getArcGeometries: () => Array<{
    core: LineSegmentsGeometry;
    glow: LineSegmentsGeometry;
  }>;
};

export const useInstancedProjectiles = (
  config: InstancedProjectilesConfig
): InstancedProjectilesReturn => {
  const {
    maxProjectiles = 500,
    maxBeams = 50,
    projectileSize = 0.1,
    defaultColor = getCssColorValue("scene-white"),
    emissiveIntensity = 0.8,
    beamEmissiveIntensity = BEAM_EMISSIVE_INTENSITY,
  } = config;

  const world = useWorld();
  const reducedMotion = useReducedMotion();
  const { pools, meshes } = useProjectileMeshes(
    {
      maxProjectiles,
      maxBeams,
      projectileSize,
      defaultColor,
      emissiveIntensity,
      beamEmissiveIntensity,
    },
    reducedMotion
  );
  const chainArcPool = useMemo(
    () => createChainArcPool(defaultColor),
    [defaultColor]
  );
  const chainLightPool = useMemo(createChainLightPool, []);
  const slots = useMemo(
    () =>
      createProjectileSlots(pools, chainArcPool, chainLightPool, defaultColor),
    [pools, chainArcPool, chainLightPool, defaultColor]
  );

  useEffect(() => slots.clear, [slots]);
  useEffect(() => chainArcPool.dispose, [chainArcPool]);

  useFrame(({ clock }) => {
    slots.sync(world, clock.elapsedTime, projectileSize, reducedMotion);
  });

  const getActiveProjectiles = useCallback((): ProjectileStateData[] => {
    const states: ProjectileStateData[] = [];
    world.query(projectileQuery).readEach(([state]) => {
      states.push(state);
    });
    return states;
  }, [world]);

  const getTrailPoolStats = useCallback(
    () => pools.trail?.getStats() ?? null,
    [pools]
  );

  const InstancedProjectiles = (
    <>
      {meshes}
      {chainArcPool.items.map((item, index) => (
        <primitive key={`chain-arc-${index}`} object={item.root} />
      ))}
      {chainLightPool.lights.map((light, index) => (
        <primitive key={`chain-light-${index}`} object={light} />
      ))}
    </>
  );

  return {
    InstancedProjectiles,
    getActiveProjectiles,
    getTrailPoolStats,
    getArcGeometries: () =>
      chainArcPool.items.map(({ core, glow }) => ({ core, glow })),
  };
};
