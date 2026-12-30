import type { RefObject } from "react";
import { MeshStandardMaterial, SphereGeometry, type Object3D } from "three";
import type { Entity } from "koota";

import { HitFlash } from "./effects/HitFlash";
import { PhaseGlow } from "./effects/PhaseGlow";
import { EnemyLocomotion } from "./EnemyLocomotion";
import { EnemyModel } from "./EnemyModel";
import type { EnemyStateData } from "../../core/ecs/traits/enemy";

const sharedUnitSphere = new SphereGeometry(1, 12, 12);
const enemyBodyMaterialCache = new Map<string, MeshStandardMaterial>();
const getEnemyBodyMaterial = (color: string): MeshStandardMaterial => {
  let material = enemyBodyMaterialCache.get(color);
  if (!material) {
    material = new MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.2,
    });
    enemyBodyMaterialCache.set(color, material);
  }
  return material;
};

type EnemyBodyProps = {
  entity: Entity;
  snapshot: EnemyStateData;
  radius: number;
  bodyModelRef: RefObject<Object3D | null>;
  onEnemyModelReady: (object: Object3D | null) => void;
  hitMarkerRef: RefObject<Object3D | null>;
  flashMaterial: MeshStandardMaterial;
};
export const EnemyBody = ({
  entity,
  snapshot,
  radius,
  bodyModelRef,
  onEnemyModelReady,
  hitMarkerRef,
  flashMaterial,
}: EnemyBodyProps) => {
  const size = snapshot.size;
  return (
    <group position={[0, size / 2, 0]}>
      <EnemyLocomotion entity={entity} modelRef={bodyModelRef}>
        {/* Inside the locomotion group so the shell bobs with the body. */}
        {snapshot.phase && (
          <PhaseGlow entity={entity} enemySize={size} color={snapshot.color} />
        )}
        <HitFlash
          markerRef={hitMarkerRef}
          flashMaterial={flashMaterial}
          markerScale={snapshot.hitFlash?.markerScale}
          body={
            <EnemyModel
              type={snapshot.type}
              size={size}
              model={snapshot.model}
              planetRadius={radius}
              onModelReady={onEnemyModelReady}
              fallback={
                <mesh
                  castShadow
                  receiveShadow
                  scale={[size, size, size]}
                  geometry={sharedUnitSphere}
                  material={getEnemyBodyMaterial(snapshot.color)}
                />
              }
            />
          }
        />
      </EnemyLocomotion>
    </group>
  );
};
