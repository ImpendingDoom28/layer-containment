import { useGLTF } from "@react-three/drei";
import { assetGroups } from "./assetGroups";
// Hard cap so a stalled download can never hang the loading overlay.
const MODEL_LOAD_TIMEOUT_MS = 15_000;

/**
 * Resolves once every model load has settled — loaded, failed, or timed out.
 * `lookups` are called like `useGLTF(url)` outside React: they either return
 * the cached parse or throw the in-flight load's promise (or a settled error).
 * `allSettled` absorbs failures — one broken model degrades to its fallback.
 */
export const settleModelLoads = (
  lookups: Array<() => unknown>,
  timeoutMs: number
): Promise<void> => {
  const loads: Promise<unknown>[] = lookups.map((lookup) => {
    try {
      lookup();
      return Promise.resolve();
    } catch (error) {
      // The throw is either the in-flight load's promise or a settled error.
      if (error && typeof (error as Promise<unknown>).then === "function") {
        return error as Promise<unknown>;
      }
      return Promise.reject(error);
    }
  });

  const timeout = new Promise<void>((resolve) =>
    setTimeout(resolve, timeoutMs)
  );

  return Promise.race([
    Promise.allSettled(loads).then(() => undefined),
    timeout,
  ]);
};

export const modelsForScene = (scene: string) => {
  if (scene === "level_main") return assetGroups.ambient;
  if (scene === "editor" || scene === "level_testing") return assetGroups.all;
  return [
    ...new Set([...assetGroups.standard, ...(assetGroups.levels[scene] ?? [])]),
  ];
};

// Drei owns parsed resources. Recheck its cache on navigation so a timeout
// on a previous visit never marks a different scene ready.
export const warmSceneModels = (scene: string) =>
  import.meta.env["VITEST"]
    ? Promise.resolve()
    : settleModelLoads(
        modelsForScene(scene).map((url) => () => useGLTF(url)),
        MODEL_LOAD_TIMEOUT_MS
      );
