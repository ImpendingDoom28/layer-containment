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

import { useLodMode } from "../../core/contexts/LodContext";
import { buildLod } from "../../utils/lod";
import { ModelLoadErrorBoundary } from "./ModelLoadErrorBoundary";

type ModelLoaderProps = {
  /** URL of the GLB to load (served from `public/`). */
  url: string;
  /** Name of the node inside the GLB to render (a file may hold many). */
  node: string;
  /**
   * Optional per-model transform (rescale, recenter, reorient, ...) applied
   * once to the loaded node before it is rendered. Must not mutate
   * `source` — the parsed scene is shared by every loader — and should
   * return a new object (a clone of the source is fine; geometry/materials
   * are shared, so a clone adds no GPU buffers). Pass a stable function
   * reference (module-level or `useCallback`): the result is memoized on the
   * function's identity, so an inline closure would re-run on every render.
   */
  prepare?: (source: Object3D) => Object3D;
  /** Rendered while the GLB loads (and as a permanent stand-in if it fails). */
  fallback: ReactNode;
  /**
   * Called once with the prepared object when it becomes available and again
   * with `null` on unmount (or when the object is replaced). Pass a stable
   * reference; consumers use it to reach into the scene graph (e.g. to find a
   * named sub-node) without polling.
   */
  onObjectReady?: (object: Object3D | null) => void;
  /**
   * When set, the model renders through a three.js `LOD` (levels decimated at
   * build time, see `src/utils/lod.ts`) **unless** the scene's `LodProvider`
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
  prepare?: (source: Object3D) => Object3D;
  onObjectReady?: (object: Object3D | null) => void;
  lod?: boolean;
};

/**
 * Generic GLB model loader: fetches `url` through the shared `useGLTF` cache
 * (one parse per URL, no matter how many instances use it), pulls out the
 * named `node`, and optionally runs it through a `prepare` transform. Without
 * `prepare` the node is cloned, so several instances never fight over the
 * same scene-graph parent. The object is isolated in its own Suspense
 * boundary so a slow load suspends only this one object, and in a small error
 * boundary so a failed load (network error, 404, parse error) renders the
 * `fallback` instead of propagating the throw and unmounting the whole scene.
 *
 * With `lod` set, the node is instead wrapped in a three.js `LOD` whose levels
 * are decimated clones built once per URL (the `useGLTF` cache keeps the parse
 * — and the generated levels — shared by every instance), and the renderer
 * switches between them by camera distance. The `prepare` transform applies to
 * the whole `LOD` (every level at once), so the per-model fit math is
 * unchanged.
 */
export const ModelLoader: FC<ModelLoaderProps> = memo(
  ({ url, node, prepare, fallback, onObjectReady, lod = false }) => (
    <ModelLoadErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <ModelLoaderModel
          url={url}
          node={node}
          prepare={prepare}
          onObjectReady={onObjectReady}
          lod={lod}
        />
      </Suspense>
    </ModelLoadErrorBoundary>
  )
);

ModelLoader.displayName = "ModelLoader";

const ModelLoaderModel: FC<ModelLoaderModelProps> = ({
  url,
  node,
  prepare,
  onObjectReady,
  lod,
}) => {
  const gltf = useGLTF(url);
  const lodMode = useLodMode();
  const source = gltf.scene.getObjectByName(node);
  const object = useMemo(
    () => {
      if (!source) return null;
      // The scene's `LodProvider` gates the LOD (the testing-level showcase
      // keeps the full detail); the `LOD` template itself is cached per parsed
      // node (the decimation runs once per URL), and the clone keeps the
      // instances from sharing one scene-graph node while still referencing the
      // shared geometry/materials.
      const target = lod && lodMode === "lod" ? buildLod(source) : source;
      return prepare ? prepare(target) : target.clone(true);
    },
    [source, prepare, lod, lodMode]
  );

  // Report the object to the consumer when it appears (or changes) and notify
  // them of the unmount with `null`, so the consumer can release its handle.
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
