import * as THREE from "three";

import { markDynamic } from "../../../utils/freezeSubtree";

const CHAIN_LIGHT_HEAD_LEAD = 0.25;
// The carried PointLight projects the tower color onto nearby enemies; the
// falloff is tuned to reach roughly 1.5 world units from the bolt.
const CHAIN_LIGHT_INTENSITY = 1.6;
const CHAIN_LIGHT_DISTANCE = 3.2;
const CHAIN_LIGHT_DECAY = 2;
const CHAIN_LIGHT_Y_OFFSET = 0.08;
// Constant-size pool: the scene's light count (and compiled shader programs)
// never change as bolts fire/land. Deliberately small — every mounted
// PointLight adds per-fragment light cost, and a larger pool slows
// SwiftShader-rendered CI e2e. A full pool degrades to an unlit bolt.
const CHAIN_LIGHT_POOL_SIZE = 2;

/** Fixed pool of real `THREE.PointLight`s (drei can't instance lights). Constant size keeps the shader-program count stable. */
export type ChainLightPool = {
  /** Light objects (rendered by the hook). */
  lights: THREE.PointLight[];
  /** Grab a free light; returns -1 when full (bolt flies unlit). */
  acquire: (color: string) => number;
  release: (index: number) => void;
  /** Park every in-use light and return them to the pool. */
  releaseAll: () => void;
  setLightPose: (
    index: number,
    x: number,
    y: number,
    z: number,
    direction: THREE.Vector3
  ) => void;
};

export const createChainLightPool = (): ChainLightPool => {
  const lights: THREE.PointLight[] = [];
  const free: number[] = [];
  const used = new Set<number>();

  for (let i = 0; i < CHAIN_LIGHT_POOL_SIZE; i++) {
    const light = new THREE.PointLight(
      new THREE.Color("#ffffff"),
      CHAIN_LIGHT_INTENSITY,
      CHAIN_LIGHT_DISTANCE,
      CHAIN_LIGHT_DECAY
    );
    light.intensity = 0;
    light.position.set(0, -10000, 0);
    // A frozen light would remain at its parked position as the bolt moves.
    markDynamic(light);
    lights.push(light);
    free.push(i);
  }

  const park = (index: number): void => {
    const light = lights[index];
    light.intensity = 0;
    light.position.set(0, -10000, 0);
  };

  return {
    lights,
    acquire: (color) => {
      const index = free.pop();
      if (index === undefined) return -1;
      used.add(index);
      lights[index].color.set(color);
      lights[index].intensity = CHAIN_LIGHT_INTENSITY;
      return index;
    },
    release: (index) => {
      if (!used.has(index)) return;
      used.delete(index);
      park(index);
      free.push(index);
    },
    releaseAll: () => {
      for (const index of used) {
        used.delete(index);
        park(index);
        free.push(index);
      }
    },
    setLightPose: (index, x, y, z, direction) => {
      const light = lights[index];
      if (!light || !used.has(index)) return;
      const lead = CHAIN_LIGHT_HEAD_LEAD;
      light.position.set(
        x + direction.x * lead,
        y + direction.y * lead + CHAIN_LIGHT_Y_OFFSET,
        z + direction.z * lead
      );
    },
  };
};
