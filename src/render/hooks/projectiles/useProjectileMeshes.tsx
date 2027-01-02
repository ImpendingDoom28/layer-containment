import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { BEAM_OPACITY, BEAM_RADIUS } from "../../graphics/beamAppearance";
import { patchEmissiveByInstanceColor } from "../../graphics/instancedEmissivePatch";
import { patchInstancedTrailFade } from "../../graphics/instancedTrailFadePatch";
import {
  sniperBulletGeometry,
  sniperBulletMaterial,
} from "../../graphics/sniperRound";
import { useInstancedEntity } from "../useInstancedEntity";
import { buildRocketGeometry } from "./rocketGeometry";

const ROCKET_EMISSIVE_INTENSITY = 2;
const TRAIL_EMISSIVE_INTENSITY = 1.4;
const bulletInstancesContent = (
  <>
    <primitive object={sniperBulletGeometry} attach="geometry" />
    <primitive object={sniperBulletMaterial} attach="material" />
  </>
);

export type InstancedProjectilesConfig = {
  maxProjectiles?: number;
  maxBeams?: number;
  projectileSize?: number;
  defaultColor?: string;
  emissiveIntensity?: number;
  beamEmissiveIntensity?: number;
};

export const useProjectileMeshes = (
  {
    defaultColor,
    maxProjectiles,
    maxBeams,
    projectileSize,
    emissiveIntensity,
    beamEmissiveIntensity,
  }: Required<InstancedProjectilesConfig>,
  reducedMotion: boolean
) => {
  const sphereInstancesContent = useMemo(
    () => (
      <>
        <sphereGeometry args={[projectileSize, 8, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={emissiveIntensity}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [defaultColor, emissiveIntensity, projectileSize]
  );

  const beamInstancesContent = useMemo(
    () => (
      <>
        <cylinderGeometry args={[BEAM_RADIUS, BEAM_RADIUS, 1, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={beamEmissiveIntensity}
          transparent
          opacity={BEAM_OPACITY}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [beamEmissiveIntensity, defaultColor]
  );

  // Solid projectiles cast shadows; beams (instant light) and trails
  // (additive glow) do not.
  const { pool: spherePool, InstancedEntity: InstancedSphereInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      castShadow: true,
      instancesContent: sphereInstancesContent,
    });

  const { pool: beamPool, InstancedEntity: InstancedBeamInstances } =
    useInstancedEntity({
      limit: maxBeams,
      defaultColor,
      frustumCulled: false,
      instancesContent: beamInstancesContent,
    });

  const { pool: bulletPool, InstancedEntity: InstancedBullets } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor: "#ffffff",
      castShadow: true,
      instancesContent: bulletInstancesContent,
    });

  const rocketGeometry = useMemo(() => buildRocketGeometry(), []);
  useEffect(() => () => rocketGeometry.dispose(), [rocketGeometry]);

  const rocketInstancesContent = useMemo(
    () => (
      <>
        <primitive object={rocketGeometry} attach="geometry" />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={ROCKET_EMISSIVE_INTENSITY}
          toneMapped={false}
          onBeforeCompile={patchEmissiveByInstanceColor}
        />
      </>
    ),
    [defaultColor, rocketGeometry]
  );

  const { pool: rocketPool, InstancedEntity: InstancedRocketInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      castShadow: true,
      instancesContent: rocketInstancesContent,
    });

  const trailInstancesContent = useMemo(
    () => (
      <>
        <sphereGeometry args={[0.5, 8, 8]} />
        <meshStandardMaterial
          color={defaultColor}
          emissive={defaultColor}
          emissiveIntensity={TRAIL_EMISSIVE_INTENSITY}
          transparent
          opacity={1}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
          onBeforeCompile={(shader) => {
            patchEmissiveByInstanceColor(shader);
            patchInstancedTrailFade(shader);
          }}
        />
      </>
    ),
    [defaultColor]
  );

  // The controller retains its capacity when reduced motion hides the mesh.
  const { pool: trailPool, InstancedEntity: InstancedTrailInstances } =
    useInstancedEntity({
      limit: maxProjectiles,
      defaultColor,
      frustumCulled: false,
      instancesContent: trailInstancesContent,
    });

  const pools = useMemo(
    () => ({
      beam: beamPool,
      bullet: bulletPool,
      sphere: spherePool,
      rocket: rocketPool,
      trail: trailPool,
    }),
    [beamPool, bulletPool, spherePool, rocketPool, trailPool]
  );

  const meshes = (
    <>
      {InstancedSphereInstances}
      {InstancedBeamInstances}
      {InstancedBullets}
      {InstancedRocketInstances}
      {reducedMotion ? null : InstancedTrailInstances}
    </>
  );
  return { pools, meshes };
};
