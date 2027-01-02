import { memo, useLayoutEffect, useMemo, useRef } from "react";
import { Quaternion, Vector3, type Group } from "three";

import {
  sampleEffectDetail,
  type EffectDetail,
} from "../../graphics/effectDetail";
import { markDynamic } from "../../graphics/freezeSubtree";
import { PORTAL_CENTER_HEIGHT } from "../portalPose";
import { useBurstFrames, type BurstFrame } from "./BurstEffects";
import { createBurstDebris, getBurstSurface } from "./primitives/burstDebris";
import {
  BURST_PROFILES,
  createBurstMaterial,
} from "./primitives/burstMaterial";
import {
  BURST_SILHOUETTES,
  PORTAL_FUNNEL_REFERENCE_SIZE,
  type BurstKind,
} from "./primitives/burstSilhouettes";
import { getEffectProgress } from "./utils/effectProgress";

type EffectProps = {
  position: [number, number, number];
  planetRadius?: number;
  seed?: number;
  pathYaw?: number;
  spawnSize?: number;
  color: string;
  kind: BurstKind;
  duration: number;
  onComplete: () => void;
};

const UP = new Vector3(0, 1, 0);

export const Effect = memo(
  ({
    position,
    planetRadius = 0,
    seed = 0,
    pathYaw = 0,
    spawnSize = 0,
    color,
    kind,
    duration,
    onComplete,
  }: EffectProps) => {
    const frames = useBurstFrames();
    const groupRef = useRef<Group>(null);
    const onCompleteRef = useRef(onComplete);
    const [x, y, z] = position;
    const hasSpawnSize = kind === "spawn" && spawnSize > 0;
    const transverseScale = hasSpawnSize
      ? spawnSize / PORTAL_FUNNEL_REFERENCE_SIZE
      : 1;
    const spawnCenter = hasSpawnSize ? spawnSize - PORTAL_CENTER_HEIGHT : 0;
    const { material, uniforms } = useMemo(
      () => createBurstMaterial(kind, color, transverseScale, spawnCenter),
      [kind, color, transverseScale, spawnCenter]
    );

    useLayoutEffect(() => {
      onCompleteRef.current = onComplete;
    }, [onComplete]);

    useLayoutEffect(() => () => material.dispose(), [material]);

    useLayoutEffect(() => {
      const group = groupRef.current;
      if (!group) return;

      markDynamic(group);
      const origin = new Vector3(x, y, z);
      const surface = getBurstSurface(origin, planetRadius);
      // Offset overlapping portal grids around the same path axis.
      const phaseSeed = kind === "spawn" ? seed * 0.618034 : 0;
      const variation =
        Math.abs(Math.sin(x * 12.9898 + z * 78.233 + phaseSeed) * 43758.5453) %
        1;
      if (kind === "spawn")
        surface.multiply(new Quaternion().setFromAxisAngle(UP, pathYaw));
      group.quaternion.copy(surface);
      const scratch = new Vector3();
      const debris = createBurstDebris(
        kind,
        uniforms.uTint.value,
        origin,
        surface,
        variation,
        transverseScale,
        spawnCenter
      );
      uniforms.uVariation.value = variation;
      let startedAt: number | undefined;
      let spawnDetail: EffectDetail | undefined;

      const advance: BurstFrame = (
        now,
        camera,
        mode,
        reducedMotion,
        addParticle
      ) => {
        startedAt ??= now;
        const progress = getEffectProgress(now, startedAt, duration);
        if (progress === 1) {
          frames.delete(advance);
          group.visible = false;
          onCompleteRef.current();
          return false;
        }

        spawnDetail ??= sampleEffectDetail("lod", camera, group, scratch);
        const detail = mode === "none" ? 0 : spawnDetail;
        uniforms.uProgress.value = reducedMotion
          ? BURST_PROFILES[kind].still
          : progress;
        uniforms.uStatic.value = reducedMotion ? 1 : 0;
        uniforms.uDetail.value = detail;
        group.visible = true;
        if (!reducedMotion && detail !== 2)
          debris(addParticle, progress, detail);
        return true;
      };

      frames.add(advance);
      return () => {
        frames.delete(advance);
      };
    }, [
      frames,
      uniforms,
      kind,
      duration,
      planetRadius,
      seed,
      pathYaw,
      transverseScale,
      spawnCenter,
      x,
      y,
      z,
    ]);

    return (
      <group
        ref={groupRef}
        name={`burst-${kind}`}
        position={position}
        visible={false}
      >
        <mesh
          scale={[1, transverseScale, transverseScale]}
          geometry={BURST_SILHOUETTES[kind]}
          material={material}
        />
      </group>
    );
  }
);

Effect.displayName = "Effect";
