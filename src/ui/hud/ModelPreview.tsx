import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FC,
} from "react";

import { Canvas, useThree } from "@react-three/fiber";
import { Box3, Group, Vector3, type Object3D } from "three";

import type { EnemyModelSpec } from "../../render/assets/models";
import { ModelLoader } from "../../render/entities/ModelLoader";
import { applyDarkSilhouette } from "../../render/entities/modelSilhouette";
import { prepareTowerModel } from "../../render/entities/TowerModel";

// The base is first fitted to 1 unit by `prepareTowerModel`, then rescaled to
// `PREVIEW_FIT_SPAN` to fill the square box. The 45° camera makes the visible
// square ≈2.56 units, so 2.4 fills ~94%.
const PREVIEW_FIT_SPAN = 2.4;

// Model turned 45° about Y so the turret reads on a diagonal.
const PREVIEW_TURN_Y = Math.PI / 4;

// Camera at 45° down from the horizontal.
const PREVIEW_CAMERA_POSITION: [number, number, number] = [0, 3, 3];

// √2/2: projection factor for a 45° view.
const PROJECTION_FACTOR = Math.SQRT1_2;

// Reuses the board's base-fit transform.
const prepareForPreview = (source: Object3D) =>
  prepareTowerModel(source, 1);

// `prepareTowerModel` clones the shared GLTF node, so the silhouette lands on
// the clone — the game scene's cached parse is never touched.
const prepareForSilhouettePreview = (source: Object3D) => {
  const group = prepareForPreview(source);
  applyDarkSilhouette(group);
  return group;
};

// Shared scratch state for the one-time per-model fit math.
const _box = new Box3();
const _center = new Vector3();
const _size = new Vector3();

type ModelPreviewRigProps = {
  url: string;
  node: string;
  /** Darkened silhouette (flat dark material) instead of the real model. */
  silhouette?: boolean;
};

/** Points the camera at the origin from a 45° angle and fits the loaded model
 * into the square box. Runs once per load, never per frame. */
const ModelPreviewRig: FC<ModelPreviewRigProps> = ({
  url,
  node,
  silhouette = false,
}) => {
  const innerRef = useRef<Group>(null);
  const [object, setObject] = useState<Object3D | null>(null);

  const camera = useThree((state) => state.camera);
  const invalidate = useThree((state) => state.invalidate);

  const onObjectReady = useCallback((obj: Object3D | null) => {
    setObject(obj);
  }, []);

  useLayoutEffect(() => {
    // Top angle: 45° down from the horizontal.
    camera.up.set(0, 1, 0);
    camera.position.set(...PREVIEW_CAMERA_POSITION);
    camera.lookAt(0, 0, 0);

    const group = innerRef.current;
    if (!group || !object) return;
    _box.setFromObject(object);
    _box.getCenter(_center);
    _box.getSize(_size);
    // From a 45° camera the projected width is (x + z) * √2/2 and the height
    // (y + z) * √2/2. Fit on the larger.
    const projectedW = (_size.x + _size.z) * PROJECTION_FACTOR;
    const projectedH = (_size.y + _size.z) * PROJECTION_FACTOR;
    const projectedSpan = Math.max(projectedW, projectedH);
    const scale = projectedSpan > 0 ? PREVIEW_FIT_SPAN / projectedSpan : 1;
    group.scale.setScalar(scale);
    group.position.set(
      -_center.x * scale,
      -_center.y * scale,
      -_center.z * scale,
    );
    // `frameloop="demand"` only re-renders on invalidation.
    invalidate();
  }, [object, invalidate, camera]);

  return (
    <group rotation-y={PREVIEW_TURN_Y}>
      <group ref={innerRef}>
        <ModelLoader
          url={url}
          node={node}
          prepare={silhouette ? prepareForSilhouettePreview : prepareForPreview}
          fallback={null}
          onObjectReady={onObjectReady}
        />
      </group>
    </group>
  );
};

ModelPreviewRig.displayName = "ModelPreviewRig";

// The almanac lists many cards at once; mounting every preview's WebGL canvas
// in the same frame stalls the renderer (the SwiftShader CI runner and weak
// GPUs alike), and keeping them all mounted can exhaust the browser's WebGL
// context budget (the main scene canvas is one too). The canvas mounts only
// while its box is near the viewport and unmounts (releasing its context)
// once it scrolls away, with a release debounce so fast scrolling does not
// thrash canvas creation/disposal.
const RELEASE_DEBOUNCE_MS = 500;

const useNearViewport = (): [
  React.RefObject<HTMLDivElement | null>,
  boolean,
] => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let releaseTimer: number | undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.some((entry) => entry.isIntersecting);
        if (intersecting) {
          if (releaseTimer !== undefined) {
            window.clearTimeout(releaseTimer);
            releaseTimer = undefined;
          }
          setInView(true);
        } else if (releaseTimer === undefined) {
          releaseTimer = window.setTimeout(() => {
            setInView(false);
            releaseTimer = undefined;
          }, RELEASE_DEBOUNCE_MS);
        }
      },
      { rootMargin: "200px" }
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
      if (releaseTimer !== undefined) window.clearTimeout(releaseTimer);
    };
  }, []);

  return [ref, inView];
};

type ModelPreviewProps = {
  model: EnemyModelSpec;
  /** Renders the model as a darkened silhouette (undiscovered look). */
  silhouette?: boolean;
};

/** A small 3D preview of a model from a 45° angle. The model is loaded through
 * the same `useGLTF` cache the game scene uses (never downloaded twice) and
 * prepared with the board's base-fit transform. `frameloop` is "demand" so the
 * canvas only re-renders when the model resolves. The canvas mounts only while
 * the box is near the viewport and releases its WebGL context when it scrolls
 * away (see `useNearViewport`). */
export const ModelPreview: FC<ModelPreviewProps> = memo(
  ({ model, silhouette = false }) => {
    const [boxRef, inView] = useNearViewport();
    return (
      <div ref={boxRef} className="pointer-events-none absolute inset-0" aria-hidden>
        {inView && (
          <Canvas
            dpr={[1, 1.5]}
            frameloop="demand"
            camera={{ position: PREVIEW_CAMERA_POSITION, fov: 30 }}
            gl={{ antialias: true }}
          >
            <ambientLight intensity={0.6} />
            <directionalLight position={[1.5, 3, 1.5]} intensity={1.1} />
            <directionalLight position={[-1.5, 1, -1]} intensity={0.35} />
            <ModelPreviewRig
              url={model.url}
              node={model.node}
              silhouette={silhouette}
            />
          </Canvas>
        )}
      </div>
    );
  }
);

ModelPreview.displayName = "ModelPreview";