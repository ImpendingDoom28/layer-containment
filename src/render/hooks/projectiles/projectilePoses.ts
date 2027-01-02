import * as THREE from "three";

import type { InstancedPoolRef } from "../../graphics/InstancedPool";
import type { ProjectileStateData } from "../../../game/ecs/traits/projectile";
import type { ChainLightPool } from "./chainLights";

const TRAIL_LENGTH_FACTOR = 0.22;
const TRAIL_MAX_LENGTH = 0.8;
const TRAIL_MIN_LENGTH = 0.08;
const TRAIL_WIDTH_FACTOR = 0.4;
const TRAIL_MIN_WIDTH = 0.05;

const tempDirection = new THREE.Vector3();
const tempQuaternion = new THREE.Quaternion();
const tempUpVector = new THREE.Vector3(0, 1, 0);
const tempPosition = new THREE.Vector3();
const tempScale = new THREE.Vector3();
const trailScratchPosition = new THREE.Vector3();

export type TrailPose = {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  length: number;
  width: number;
};

const trailPose: TrailPose = {
  position: trailScratchPosition,
  quaternion: tempQuaternion,
  scale: tempScale,
  length: 0,
  width: 0,
};

/** Trail streak pose: +Y head at the projectile, -Y tail behind. Returns null when stationary. Reuses a scratch pose — consume before the next call. */
export const computeTrailPose = (
  x: number,
  y: number,
  z: number,
  velocityX: number,
  velocityY: number,
  velocityZ: number,
  projectileSize: number,
  maxLength = TRAIL_MAX_LENGTH
): TrailPose | null => {
  const speed = Math.hypot(velocityX, velocityY, velocityZ);
  if (speed < 1e-6) return null;

  const length = Math.min(
    TRAIL_MAX_LENGTH,
    maxLength,
    Math.max(TRAIL_MIN_LENGTH, speed * TRAIL_LENGTH_FACTOR)
  );
  const width = Math.max(TRAIL_MIN_WIDTH, projectileSize * TRAIL_WIDTH_FACTOR);

  tempDirection.set(velocityX / speed, velocityY / speed, velocityZ / speed);
  tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
  trailScratchPosition.set(
    x - tempDirection.x * (length * 0.5),
    y - tempDirection.y * (length * 0.5),
    z - tempDirection.z * (length * 0.5)
  );
  tempScale.set(width, length, width);
  trailPose.length = length;
  trailPose.width = width;
  return trailPose;
};

export const setTrailPose = (
  pool: InstancedPoolRef,
  index: number,
  state: ProjectileStateData,
  projectileSize: number,
  launch: boolean
) => {
  // A large bullet's wake should only appear after it clears the muzzle.
  const maxLength =
    state.towerType === "sniper" && state.projectileType === "single"
      ? launch
        ? 0
        : Math.hypot(
            state.currentX - state.startX,
            state.currentY - state.startY,
            state.currentZ - state.startZ
          )
      : TRAIL_MAX_LENGTH;
  if (maxLength === 0) return;
  const pose = computeTrailPose(
    launch ? state.startX : state.currentX,
    launch ? state.startY : state.currentY,
    launch ? state.startZ : state.currentZ,
    state.velocityX,
    state.velocityY,
    state.velocityZ,
    projectileSize,
    maxLength
  );
  if (pose)
    pool.setTransform(index, pose.position, pose.quaternion, pose.scale);
};

// Beams are fixed at launch for their entire lifetime.
export const setBeamPose = (
  pool: InstancedPoolRef,
  index: number,
  state: ProjectileStateData
) => {
  tempDirection.set(
    state.targetX - state.startX,
    state.targetY - state.startY,
    state.targetZ - state.startZ
  );
  const length = tempDirection.length();
  if (length > 1e-6) tempDirection.multiplyScalar(1 / length);
  else tempDirection.set(0, 1, 0);
  tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
  tempPosition.set(
    (state.startX + state.targetX) / 2,
    (state.startY + state.targetY) / 2,
    (state.startZ + state.targetZ) / 2
  );
  pool.setTransform(
    index,
    tempPosition,
    tempQuaternion,
    tempScale.set(1, length, 1)
  );
};

const setTravelDirection = ({
  velocityX,
  velocityY,
  velocityZ,
}: ProjectileStateData) => {
  const speed = Math.hypot(velocityX, velocityY, velocityZ);
  if (speed > 1e-6) {
    tempDirection.set(velocityX / speed, velocityY / speed, velocityZ / speed);
  } else {
    tempDirection.set(0, 1, 0);
  }
  return speed;
};

export const setOrientedProjectilePose = (
  pool: InstancedPoolRef,
  index: number,
  state: ProjectileStateData,
  launch: boolean,
  scale = 1
) => {
  // Follow the finite-difference velocity over the apex. A stopped rocket
  // keeps its last pose, with +Y as the fallback at launch.
  const speed = setTravelDirection(state);
  if (!launch && speed <= 1e-6) return;
  tempQuaternion.setFromUnitVectors(tempUpVector, tempDirection);
  if (launch) tempPosition.set(state.startX, state.startY, state.startZ);
  else tempPosition.set(state.currentX, state.currentY, state.currentZ);
  pool.setTransform(
    index,
    tempPosition,
    tempQuaternion,
    tempScale.setScalar(scale)
  );
};

export const setBoltLightPose = (
  pool: ChainLightPool,
  index: number,
  state: ProjectileStateData,
  launch: boolean
) => {
  if (index < 0) return;
  // During the final flash the light stays directly over the struck enemy.
  if (!launch && state.finalFlash) tempDirection.set(0, 0, 0);
  else setTravelDirection(state);
  pool.setLightPose(
    index,
    launch ? state.startX : state.currentX,
    launch ? state.startY : state.currentY,
    launch ? state.startZ : state.currentZ,
    tempDirection
  );
};
