import { useGLTF as readCachedGLTF } from "@react-three/drei";

import { BASE_MODEL, ENEMY_MODELS } from "../../../constants/models";

// Classifies the load state of the given model URLs against the shared
// `useGLTF` cache.
export const classifyModelStatuses = (
  urls: string[],
): Record<string, "loaded" | "pending" | "failed"> => {
  const statuses: Record<string, "loaded" | "pending" | "failed"> = {};
  for (const url of urls) {
    try {
      // Drei's GLTF accessor only reads the Suspense cache; it has no React state.
      readCachedGLTF(url);
      statuses[url] = "loaded";
    } catch (error) {
      statuses[url] =
        error && typeof (error as Promise<unknown>).then === "function"
          ? "pending"
          : "failed";
    }
  }
  return statuses;
};

// All model URLs the stress scene renders.
export const stressModelUrls = (towerModelUrls: string[]): string[] => [
  ...Object.values(ENEMY_MODELS).flatMap((model) =>
    model.lod ? [model.url, model.lod.mid, model.lod.low] : [model.url]
  ),
  ...(BASE_MODEL.lod
    ? [BASE_MODEL.url, BASE_MODEL.lod.mid, BASE_MODEL.lod.low]
    : [BASE_MODEL.url]),
  ...towerModelUrls,
];

// Polls the shared model cache until every stress model has settled and
// reports whether all of them loaded.
export const settleModelStatuses = async (
  towerModelUrls: string[],
  maxMs: number,
  pollMs: number,
): Promise<boolean> => {
  const urls = stressModelUrls(towerModelUrls);
  const deadline = Date.now() + maxMs;
  for (;;) {
    const statuses = classifyModelStatuses(urls);
    const pending = urls.some((url) => statuses[url] === "pending");
    if (!pending) {
      return urls.every((url) => statuses[url] === "loaded");
    }
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
};
