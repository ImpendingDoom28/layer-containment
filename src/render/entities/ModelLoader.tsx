import {
  Suspense,
  memo,
  useEffect,
  useMemo,
  type FC,
  type ReactNode,
} from "react";
import { useGLTF } from "@react-three/drei";
import { type Object3D } from "three";

import { useLodMode } from "../contexts/LodContext";
import { buildBakedLod, buildLod } from "../graphics/lod";
import { ModelLoadErrorBoundary } from "./ModelLoadErrorBoundary";

type ModelLoaderProps = {
  url: string;
  node: string;
  /**
   * Optional pre-baked lower-detail variants (mid and low) of the same model.
   * When set and `lod` is enabled, the LOD levels come from these files
   * instead of runtime decimation (see `buildBakedLod`). Each variant keeps
   * the same root `node` name as `url`.
   */
  lodVariants?: { mid: string; low: string };
  /**
   * Optional transform applied once before rendering. Must not mutate
   * `source` (shared); pass a stable reference or it re-runs every render.
   */
  prepare?: (source: Object3D) => Object3D;
  fallback: ReactNode;
  /** Called with the object when available and `null` on unmount. */
  onObjectReady?: (object: Object3D | null) => void;
  /**
   * When set, the model renders through a three.js `LOD` (levels decimated at
   * build time, see `src/render/graphics/lod.ts`) **unless** the scene's `LodProvider`
   * disables it (the testing-level showcase keeps the full-detail model at any
   * distance for inspection): the renderer switches between the full-detail and
   * the decimated levels by camera distance. `prepare` then receives the `LOD`
   * itself (the transform applies to every level at once), and `onObjectReady`
   * reports it so the consumer can reach into the active level's named nodes
   * (the turret, the leg pivots).
   */
  lod?: boolean;
};

type ModelLoaderModelProps = {
  url: string;
  node: string;
  lodVariants?: { mid: string; low: string };
  prepare?: (source: Object3D) => Object3D;
  onObjectReady?: (object: Object3D | null) => void;
  lod?: boolean;
};

/**
 * GLB loader via the shared `useGLTF` cache. Without `prepare` the node is
 * cloned. Isolated in its own Suspense and error boundaries. With `lod` set,
 * the node is wrapped in a three.js `LOD` (pre-baked or decimated levels, see
 * `src/render/graphics/lod.ts`) and the renderer switches between them by camera distance.
 */
export const ModelLoader: FC<ModelLoaderProps> = memo(
  ({
    url,
    node,
    lodVariants,
    prepare,
    fallback,
    onObjectReady,
    lod = false,
  }) => {
    // The variant requests only run when the LOD is actually enabled (the
    // `LodProvider` mode and the caller's `lod` flag), so the boundary resets
    // whenever the mode flips: a latched variant-load failure must not keep the
    // fallback after the toggle returns to full detail.
    const lodMode = useLodMode();
    return (
      <ModelLoadErrorBoundary
        fallback={fallback}
        resetKey={lod ? lodMode : undefined}
      >
        <Suspense fallback={fallback}>
          <ModelLoaderModel
            url={url}
            node={node}
            lodVariants={lodVariants}
            prepare={prepare}
            onObjectReady={onObjectReady}
            lod={lod}
          />
        </Suspense>
      </ModelLoadErrorBoundary>
    );
  }
);

ModelLoader.displayName = "ModelLoader";

const ModelLoaderModel: FC<ModelLoaderModelProps> = ({
  url,
  node,
  lodVariants,
  prepare,
  onObjectReady,
  lod,
}) => {
  const lodMode = useLodMode();
  const gltf = useGLTF(url);
  // The variant requests only run when the LOD is actually enabled (the
  // `LodProvider` mode and the caller's `lod` flag): a disabled LOD must not
  // fetch (or be held back by a failure of) a variant it never renders — the
  // testing-level showcase ("none") and the preview/disabled tower looks
  // would otherwise degrade to the fallback when an unused variant fails.
  const lodActive = lod && lodMode === "lod";
  const midUrl = lodActive ? lodVariants?.mid : undefined;
  const lowUrl = lodActive ? lodVariants?.low : undefined;
  const midGltf = useGLTF(midUrl ?? url);
  const lowGltf = useGLTF(lowUrl ?? url);
  const source = gltf.scene.getObjectByName(node);
  const midSource = midGltf.scene.getObjectByName(node);
  const lowSource = lowGltf.scene.getObjectByName(node);
  const object = useMemo(() => {
    if (!source) return null;
    // The scene's `LodProvider` gates the LOD (the testing-level showcase
    // keeps the full detail); the `LOD` template itself is cached per parsed
    // node (the bake/decimation runs once per URL), and the clone keeps the
    // instances from sharing one scene-graph node while still referencing the
    // shared geometry/materials. With `lodVariants` the levels are the
    // pre-baked mid/low files; otherwise they are runtime-decimated clones.
    let target: Object3D = source;
    if (lodActive) {
      target =
        lodVariants && midSource && lowSource
          ? buildBakedLod({ high: source, mid: midSource, low: lowSource })
          : buildLod(source);
    }
    return prepare ? prepare(target) : target.clone(true);
  }, [source, midSource, lowSource, lodVariants, prepare, lodActive]);

  useEffect(() => {
    if (!onObjectReady) return;
    if (!object) return;
    onObjectReady(object);
    return () => onObjectReady(null);
  }, [object, onObjectReady]);

  if (!object) return null;
  return <primitive object={object} />;
};

ModelLoaderModel.displayName = "ModelLoaderModel";
