import { forwardRef, memo } from "react";
import type { BufferGeometry, Mesh, MeshStandardMaterial } from "three";

import { emissiveMaterialProps } from "./emissiveMaterial";

type EmissiveTorusProps = {
  torusArgs: [number, number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: number | [number, number, number];
  color: string;
  emissiveIntensity: number;
  opacity: number;
  /** Shared geometry (e.g. a module-level singleton); omit to build one. */
  geometry?: BufferGeometry;
};

export type EmissiveTorusMesh = Mesh<BufferGeometry, MeshStandardMaterial>;

export const EmissiveTorus = memo(
  forwardRef<EmissiveTorusMesh, EmissiveTorusProps>(
    (
      {
        torusArgs,
        position = [0, 0, 0],
        rotation = [-Math.PI / 2, 0, 0],
        scale = 1,
        color,
        emissiveIntensity,
        opacity,
        geometry,
      },
      ref
    ) => {
      const scaleTuple: [number, number, number] = Array.isArray(scale)
        ? scale
        : [scale, scale, scale];

      return (
        <mesh
          ref={ref}
          position={position}
          rotation={rotation}
          scale={scaleTuple}
          geometry={geometry}
        >
          {!geometry && <torusGeometry args={torusArgs} />}
          <meshStandardMaterial
            {...emissiveMaterialProps(color, emissiveIntensity, opacity)}
          />
        </mesh>
      );
    }
  )
);

EmissiveTorus.displayName = "EmissiveTorus";
