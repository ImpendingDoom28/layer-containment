import { useGLTF } from "@react-three/drei";
import { assetGroups } from "./assetGroups";
const BOOT_MODEL_URLS = assetGroups.standard;
const PRELOAD_MODEL_URLS = assetGroups.all;
// Kick off downloads at module evaluation (app boot, outside the Canvas) so no
// scene suspend pulls the loading screen back up. Guarded for the node test
// environment (no network).
if (!import.meta.env["VITEST"]) {
  for (const url of PRELOAD_MODEL_URLS) {
    useGLTF.preload(url);
  }
}

// Hard cap so a stalled download can never hang the loading overlay.
const MODEL_LOAD_TIMEOUT_MS = 15_000;

let modelLoad: Promise<void> | null = null;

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

/**
 * Resolves once every model GLB has finished loading (or failed/timed out);
 * the loading screen waits on this so the first frame is fully populated.
 * `towerModelUrls` come from the async game config, so this is called with
 * them once it has loaded. Readiness is tracked via the same `useGLTF` call
 * the scene will make: outside React it returns the cached parse or throws the
 * in-flight load's promise.
 */
export const getAreModelsLoaded = (towerModelUrls: string[]): Promise<void> => {
  if (modelLoad) return modelLoad;

  if (import.meta.env["VITEST"]) {
    // Node tests: no network, never mounts the scene — treat as ready.
    modelLoad = Promise.resolve();
    return modelLoad;
  }

  const allModelUrls = [...BOOT_MODEL_URLS, ...towerModelUrls];
  modelLoad = settleModelLoads(
    allModelUrls.map((url) => () => useGLTF(url)),
    MODEL_LOAD_TIMEOUT_MS
  );
  return modelLoad;
};
