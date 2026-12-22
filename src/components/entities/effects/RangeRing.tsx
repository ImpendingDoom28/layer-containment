import { FC, memo } from "react";
import { MeshBasicMaterial, Quaternion, RingGeometry } from "three";

const DEFAULT_POSITION: [number, number, number] = [0, 0, 0];

// Shared geometry/material per varying-prop set; never disposed.
const rangeRingGeometryCache = new Map<string, RingGeometry>();
const getRangeRingGeometry = (
  range: number,
  innerRadiusFraction: number,
  radialSegments: number
): RingGeometry => {
  const key = `${range}|${innerRadiusFraction}|${radialSegments}`;
  const entry = rangeRingGeometryCache.get(key);
  if (entry) return entry;
  const geometry = new RingGeometry(
    range * innerRadiusFraction,
    range,
    radialSegments
  );
  rangeRingGeometryCache.set(key, geometry);
  return geometry;
};

const rangeRingMaterialCache = new Map<string, MeshBasicMaterial>();
const getRangeRingMaterial = (
  color: string,
  opacity: number
): MeshBasicMaterial => {
  const key = `${color}|${opacity}`;
  const entry = rangeRingMaterialCache.get(key);
  if (entry) return entry;
  const material = new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: 2,
    depthWrite: false,
  });
  rangeRingMaterialCache.set(key, material);
  return material;
};

type RangeRingProps = {
  range: number;
  color?: string;
  innerRadiusFraction?: number;
  radialSegments?: number;
  opacity?: number;
  position?: [number, number, number];
  /** Absolute orientation; takes precedence over rotation. */
  quaternion?: Quaternion;
  /** Local orientation. */
  rotation?: [number, number, number];
};

/** Circular ring marker; default is the thin white max-radius stripe paired
 * with `RangeFadeWall`'s rising light wall. */
export const RangeRing: FC<RangeRingProps> = memo(
  ({
    range,
    color = "#ffffff",
    // Crisp stripe, same width as the `RangeFadeWall` spikes.
    innerRadiusFraction = 0.995,
    radialSegments = 128,
    opacity = 0.9,
    position = DEFAULT_POSITION,
    quaternion,
    rotation,
  }) => (
    <mesh
      position={position}
      rotation={quaternion ? undefined : (rotation ?? [-Math.PI / 2, 0, 0])}
      quaternion={quaternion}
      geometry={getRangeRingGeometry(range, innerRadiusFraction, radialSegments)}
      material={getRangeRingMaterial(color, opacity)}
      raycast={() => null}
    />
  )
);

RangeRing.displayName = "RangeRing";
