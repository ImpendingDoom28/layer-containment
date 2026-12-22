import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FC,
  type ReactNode,
} from "react";
import { useFrame } from "@react-three/fiber";
import {
  BufferGeometry,
  Matrix4,
  Mesh,
  type Group,
  type Material,
  type Object3D,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { findLod } from "../../../utils/lod";

// The default hit marker is a slightly larger copy of the body, re-pointed at
// the flash material. The scale is a prop (`hitFlash.markerScale`).
const DEFAULT_FLASH_SCALE = 1.12;

type FlashMarker = {
  root: Object3D;
  // New buffers created by the build; the body's shared geometries are only referenced.
  geometries: BufferGeometry[];
};

const _toLocal = new Matrix4();
const _partMatrix = new Matrix4();

const buildFlashMarker = (
  body: Object3D,
  flashMaterial: Material,
  flashScale: number
): FlashMarker => {
  const clone = body.clone(true);
  // Scale the whole rendered transform about the body center.
  clone.position.multiplyScalar(flashScale);
  clone.scale.multiplyScalar(flashScale);
  clone.updateWorldMatrix(true, true);

  // The marker is static for its whole lifetime, so it is merged at build time.
  _toLocal.copy(clone.matrixWorld).invert();
  const byGeometry = new Map<BufferGeometry, BufferGeometry[]>();
  // A model that renders through an `LOD` (the enemy body's `LOD` clone keeps
  // its level objects) would contribute every level's geometry to the marker —
  // the levels overlap, so the envelope would render the body's shape three
  // times. The marker is static (the body's pose never animates between the
  // frames the flash shows), so it bakes only the full-detail level: the same
  // shape the body renders up close, and the envelope's silhouette.
  const lod = findLod(clone);
  // The level-0 node is traversed in place (not cloned out of the hierarchy):
  // its `matrixWorld` must keep the fitted body transform that sits above the
  // LOD (the fitting scale, yaw and recenter offset), or the baked geometry
  // would lose the fitting and render at the unfitted size and placement. The
  // non-LOD path keeps the parentless clone, whose own transform is the one
  // that must be preserved.
  const markerSource =
    lod && lod.levels.length > 0
      ? (lod.levels[0].object as Object3D)
      : clone.clone(true);
  markerSource.updateWorldMatrix(true, true);
  markerSource.traverse((object) => {
    if (!(object as Partial<Mesh>).isMesh) return;
    const mesh = object as Mesh;
    _partMatrix.multiplyMatrices(_toLocal, mesh.matrixWorld);
    const part = mesh.geometry.clone().applyMatrix4(_partMatrix);
    const parts = byGeometry.get(mesh.geometry);
    if (parts) {
      parts.push(part);
    } else {
      byGeometry.set(mesh.geometry, [part]);
    }
  });

  clone.clear();
  const geometries: BufferGeometry[] = [];
  for (const parts of byGeometry.values()) {
    const merged = parts.length === 1 ? parts[0] : mergeGeometries(parts);
    // The single-part case reuses the (already baked) clone.
    if (parts.length > 1) parts.forEach((part) => part.dispose());
    geometries.push(merged);
    clone.add(new Mesh(merged, flashMaterial));
  }
  clone.visible = false;
  return { root: clone, geometries };
};

type HitFlashProps = {
  body: ReactNode;
  /** The per-enemy flash material the marker renders with. */
  flashMaterial: Material;
  /** Receives the current marker so the parent can toggle `visible` on hits. */
  markerRef?: { current: Object3D | null };
  /** Multiplier on the marker's size about the body center. */
  markerScale?: number;
};

/**
 * Wraps an enemy body and provides its hit-flash marker: a hidden merge of the
 * body's rendered meshes, re-pointed at `flashMaterial`. The marker is rebuilt
 * only when the body's rendered node changes (detected by uuid). The build clones
 * the body's shared geometries into new merged buffers, so the marker owns and
 * disposes them on rebuild/unmount.
 */
export const HitFlash: FC<HitFlashProps> = ({
  body,
  flashMaterial,
  markerRef,
  markerScale,
}) => {
  const bodyContainerRef = useRef<Group>(null);
  const markerRefLocal = useRef<Object3D>(null);
  const [marker, setMarker] = useState<FlashMarker | null>(null);
  const bodyKeyRef = useRef("");
  const flashScale = markerScale ?? DEFAULT_FLASH_SCALE;

  const rebuildMarker = () => {
    const container = bodyContainerRef.current;
    if (!container || container.children.length === 0) return;
    const bodyNode = container.children[0];
    if (bodyNode.uuid === bodyKeyRef.current) return;
    bodyKeyRef.current = bodyNode.uuid;
    setMarker(() => buildFlashMarker(bodyNode, flashMaterial, flashScale));
  };

  // Runs after the body's commit so the marker can be built from the body node.
  useLayoutEffect(() => {
    rebuildMarker();
  });

  useFrame(() => {
    // The body can swap nodes without a re-render, so re-check every frame.
    const container = bodyContainerRef.current;
    if (!container || container.children.length === 0) return;
    const bodyNode = container.children[0];
    if (bodyNode.uuid !== bodyKeyRef.current) rebuildMarker();
  });

  useEffect(() => {
    if (!marker) return;
    return () => {
      marker.geometries.forEach((geometry) => geometry.dispose());
    };
  }, [marker]);

  const attachMarker = (node: Object3D | null) => {
    markerRefLocal.current = node;
    if (markerRef) markerRef.current = node;
  };

  return (
    <>
      <group ref={bodyContainerRef}>{body}</group>
      {marker && (
        <primitive ref={attachMarker} object={marker.root} dispose={null} />
      )}
    </>
  );
};

HitFlash.displayName = "HitFlash";
