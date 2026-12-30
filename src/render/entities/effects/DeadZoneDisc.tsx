import { FC, memo } from "react";
import {
  CircleGeometry,
  Color,
  MeshBasicMaterial,
  Quaternion,
} from "three";

import { getCssColorValue } from "../../../ui/kit/lib/cssUtils";

type DeadZoneDiscProps = {
  radius: number;
  radialSegments?: number;
  opacity?: number;
  position?: [number, number, number];
  /** Absolute orientation (placement overlay); takes precedence over rotation. */
  quaternion?: Quaternion;
  /** Local orientation (inside an already-oriented group). */
  rotation?: [number, number, number];
};

let cachedDeadZoneColor: string | null = null;

// Defaults live in named tuples: destructuring defaults widen to `number[]`,
// which fails to assign to tuple-typed mesh props. Default: flat on the ground.
const DEAD_ZONE_DEFAULT_POSITION: [number, number, number] = [0, 0, 0];
const DEAD_ZONE_DEFAULT_ROTATION: [number, number, number] = [
  -Math.PI / 2,
  0,
  0,
];

// Shared "negative" tint for areas a tower can't engage.
export const getDeadZoneColor = (): string => {
  if (!cachedDeadZoneColor) {
    const c = new Color(getCssColorValue("scene-hp-low"));
    c.lerp(new Color(getCssColorValue("scene-gray-600")), 0.5);
    cachedDeadZoneColor = `#${c.getHexString()}`;
  }
  return cachedDeadZoneColor;
};

// At most two live instances at a time; shared per varying-prop set, never
// disposed (scene lifetime).
const deadZoneDiscGeometryCache = new Map<string, CircleGeometry>();
const getDeadZoneDiscGeometry = (
  radius: number,
  radialSegments: number
): CircleGeometry => {
  const key = `${radius}|${radialSegments}`;
  const entry = deadZoneDiscGeometryCache.get(key);
  if (entry) return entry;
  const geometry = new CircleGeometry(radius, radialSegments);
  deadZoneDiscGeometryCache.set(key, geometry);
  return geometry;
};

const deadZoneDiscMaterialCache = new Map<number, MeshBasicMaterial>();
const getDeadZoneDiscMaterial = (opacity: number): MeshBasicMaterial => {
  const entry = deadZoneDiscMaterialCache.get(opacity);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color: getDeadZoneColor(),
    transparent: true,
    opacity,
    side: 2,
    depthWrite: false,
  });
  deadZoneDiscMaterialCache.set(opacity, material);
  return material;
};

// Filled disc marking the minimum-range dead zone (a rocket needs room to arc);
// the band to the outer ring is the real reach.
export const DeadZoneDisc: FC<DeadZoneDiscProps> = memo(
  ({
    radius,
    radialSegments = 32,
    opacity = 0.4,
    position = DEAD_ZONE_DEFAULT_POSITION,
    quaternion,
    rotation,
  }) => (
    <mesh
      position={position}
      rotation={
        quaternion ? undefined : (rotation ?? DEAD_ZONE_DEFAULT_ROTATION)
      }
      quaternion={quaternion}
      geometry={getDeadZoneDiscGeometry(radius, radialSegments)}
      material={getDeadZoneDiscMaterial(opacity)}
      raycast={() => null}
    />
  )
);

DeadZoneDisc.displayName = "DeadZoneDisc";
