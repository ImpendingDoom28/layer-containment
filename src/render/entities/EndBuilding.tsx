import { FC, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  type BufferGeometry,
  type Group,
  BoxGeometry,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  type Quaternion,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { BASE_MODEL } from "../assets/models";
import { NEVER_EXCLUDE, bakeStaticModel } from "../graphics/bakeStaticModel";
import { applyCloudShadowToObject } from "../graphics/cloudShadow";
import { freezeSubtree } from "../graphics/freezeSubtree";
import { getCssColorValue } from "../../ui/kit/lib/cssUtils";
import { ModelLoader } from "./ModelLoader";

type EndBuildingProps = {
  position: [number, number, number];
  quaternion?: Quaternion;
  /** Flat (editor) scene only: yaw pointing the entrance at the path; ignored when `quaternion` is set. */
  pathYaw?: number;
  /** The planet radius for the analytical cloud shadow; absent (or non-positive)
   * leaves the base unshaded (the editor scene has no cloud shell). */
  planetRadius?: number;
};

// Uniform root scale so the base reads as a structure without dwarfing the tiles.
const BASE_MODEL_SCALE = 0.75;

// Static base: same-material meshes baked into one mesh per material; the
// display scale and shadow flags aren't part of the GLTF, so they're set here.
const prepareBaseModel = (source: Object3D): Object3D => {
  const clone = bakeStaticModel(source, NEVER_EXCLUDE);
  clone.scale.setScalar(BASE_MODEL_SCALE);
  clone.traverse((child) => {
    if ((child as Partial<Mesh>).isMesh) {
      (child as Mesh).castShadow = true;
      (child as Mesh).receiveShadow = true;
    }
  });
  return clone;
};

// One geometry serves the four identical corner pillars.
const pillarGeometry = new CylinderGeometry(0.05, 0.05, 0.6, 8);

const PILLAR_POSITIONS: Array<[number, number, number]> = [
  [-0.25, 0.5, -0.25],
  [0.25, 0.5, -0.25],
  [-0.25, 0.5, 0.25],
  [0.25, 0.5, 0.25],
];

// Load-failure fallback: the old primitive house, so a missing GLB degrades to
// it rather than an empty path end.
const PrimitiveBuilding: FC = () => {
  const buildingColor = getCssColorValue("scene-white");
  const buildingAccent = getCssColorValue("scene-gray-200");
  const roofColor = getCssColorValue("scene-gray-300");

  const accentMaterial = useMemo(
    () =>
      new MeshStandardMaterial({
        color: buildingAccent,
        emissive: buildingAccent,
        emissiveIntensity: 0.1,
      }),
    [buildingAccent]
  );

  const accentGeometry = useMemo(() => {
    const parts: BufferGeometry[] = [new BoxGeometry(0.5, 0.3, 0.5)];
    for (const [x, y, z] of PILLAR_POSITIONS) {
      const part = pillarGeometry.clone();
      part.translate(x, y, z);
      parts.push(part);
    }
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) throw new Error("Failed to merge accent geometry");
    return merged;
  }, []);

  useEffect(
    () => () => {
      accentGeometry.dispose();
      accentMaterial.dispose();
    },
    [accentGeometry, accentMaterial]
  );

  return (
    <>
      {/* Main building base */}
      <mesh position={[0, 0.4, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.6, 0.8, 0.6]} />
        <meshStandardMaterial
          color={buildingColor}
          emissive={buildingAccent}
          emissiveIntensity={0.05}
        />
      </mesh>

      {/* Top section and corner pillars (one accent material). */}
      <mesh
        geometry={accentGeometry}
        material={accentMaterial}
        castShadow
        receiveShadow
      />

      <mesh position={[0, 1.15, 0]} castShadow receiveShadow>
        <coneGeometry args={[0.35, 0.2, 8]} />
        <meshStandardMaterial
          color={roofColor}
          emissive={roofColor}
          emissiveIntensity={0.05}
        />
      </mesh>

      <mesh
        position={[0, 0, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.4, 0.4, 0.1, 16]} />
        <meshStandardMaterial
          color={getCssColorValue("scene-gray-700")}
          emissive={getCssColorValue("scene-gray-800")}
          emissiveIntensity={0.1}
        />
      </mesh>

      <mesh position={[0, 1.25, 0]}>
        <sphereGeometry args={[0.05, 8, 8]} />
        <meshStandardMaterial
          color={getCssColorValue("scene-building-warning")}
          emissive={getCssColorValue("scene-building-warning")}
          emissiveIntensity={0.8}
        />
      </mesh>
    </>
  );
};

/** The player base at the end of every path: the `Player_Base` model (shared parse, one clone per base), yawed toward the path's approach; the primitive house stands in while loading or if the GLB fails. */
export const EndBuilding: FC<EndBuildingProps> = memo(
  ({ position, quaternion, pathYaw = 0, planetRadius }) => {
    const groupRef = useRef<Group>(null);
    const freezeGroup = useCallback(() => {
      if (groupRef.current) freezeSubtree(groupRef.current);
    }, []);

    // Freeze the subtree (static per level); re-bake when the group's transform
    // changes, else frozen children keep stale world matrices.
    useLayoutEffect(() => {
      freezeGroup();
    }, [position, quaternion, pathYaw, freezeGroup]);

    // The base's `prepare` is a module-level static shared across instances, so
    // the cloud shadow can't be injected there (it would shade the shared parse).
    // It's applied here instead — `applyCloudShadowToObject` clones per-instance,
    // so the shared `Player_Base` parse and its other consumers stay unshaded.
    const onModelReady = useCallback(
      (object: Object3D | null) => {
        if (!object) return;
        applyCloudShadowToObject(object, planetRadius);
        freezeGroup();
      },
      [freezeGroup, planetRadius],
    );

    // The editor's `pathYaw` is applied about local Y so the entrance (+Z) faces the path.
    const rotation: [number, number, number] | undefined = quaternion
      ? undefined
      : [0, pathYaw, 0];

    return (
      <group
        ref={groupRef}
        position={position}
        {...(quaternion ? { quaternion } : {})}
        {...(rotation ? { rotation } : {})}
      >
        <ModelLoader
          url={BASE_MODEL.url}
          node={BASE_MODEL.node}
          lodVariants={BASE_MODEL.lod}
          prepare={prepareBaseModel}
          fallback={<PrimitiveBuilding />}
          onObjectReady={onModelReady}
          lod
        />
      </group>
    );
  },
  (prevProps, nextProps) => {
    return (
      prevProps.position[0] === nextProps.position[0] &&
      prevProps.position[1] === nextProps.position[1] &&
      prevProps.position[2] === nextProps.position[2] &&
      prevProps.quaternion === nextProps.quaternion &&
      (prevProps.pathYaw ?? 0) === (nextProps.pathYaw ?? 0) &&
      prevProps.planetRadius === nextProps.planetRadius
    );
  }
);

EndBuilding.displayName = "EndBuilding";
