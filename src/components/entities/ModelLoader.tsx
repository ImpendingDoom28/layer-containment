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

import { ModelLoadErrorBoundary } from "./ModelLoadErrorBoundary";

type ModelLoaderProps = {
  url: string;
  node: string;
  /**
   * Optional transform applied once before rendering. Must not mutate
   * `source` (shared); pass a stable reference or it re-runs every render.
   */
  prepare?: (source: Object3D) => Object3D;
  fallback: ReactNode;
  /** Called with the object when available and `null` on unmount. */
  onObjectReady?: (object: Object3D | null) => void;
};

/**
 * GLB loader via the shared `useGLTF` cache. Without `prepare` the node is
 * cloned. Isolated in its own Suspense and error boundaries.
 */
export const ModelLoader: FC<ModelLoaderProps> = memo(
  ({ url, node, prepare, fallback, onObjectReady }) => (
    <ModelLoadErrorBoundary fallback={fallback}>
      <Suspense fallback={fallback}>
        <ModelLoaderModel
          url={url}
          node={node}
          prepare={prepare}
          onObjectReady={onObjectReady}
        />
      </Suspense>
    </ModelLoadErrorBoundary>
  )
);

ModelLoader.displayName = "ModelLoader";

const ModelLoaderModel: FC<{
  url: string;
  node: string;
  prepare?: (source: Object3D) => Object3D;
  onObjectReady?: (object: Object3D | null) => void;
}> = ({ url, node, prepare, onObjectReady }) => {
  const gltf = useGLTF(url);
  const source = gltf.scene.getObjectByName(node);
  const object = useMemo(
    () => (source ? (prepare ? prepare(source) : source.clone(true)) : null),
    [source, prepare]
  );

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
