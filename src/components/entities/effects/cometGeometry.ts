import { IcosahedronGeometry, RingGeometry } from "three";

// Shared thin-band ring geometry for the impact ripple.
export const sharedRingGeometry = new RingGeometry(0.92, 1, 32);

// Shared low-poly shard geometry for the impact debris.
export const sharedShardGeometry = new IcosahedronGeometry(1, 0);

// Shared comet-body geometry: a geodesic with deterministic per-vertex jitter
// (stable across strikes, test-friendly).
const makeRockGeometry = (): IcosahedronGeometry => {
  const geometry = new IcosahedronGeometry(1, 1);
  const position = geometry.attributes["position"];
  for (let i = 0; i < position.count; i += 1) {
    const jitter =
      0.8 +
      0.4 *
        Math.abs(
          Math.sin(
            position.getX(i) * 7.1 +
              position.getY(i) * 5.3 +
              position.getZ(i) * 9.7
          )
        );
    position.setXYZ(
      i,
      position.getX(i) * jitter,
      position.getY(i) * jitter,
      position.getZ(i) * jitter
    );
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
};
export const sharedRockGeometry = makeRockGeometry();
