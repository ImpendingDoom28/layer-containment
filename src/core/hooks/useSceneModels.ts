import { useEffect, useState } from "react";

import { warmSceneModels } from "../../constants/modelLoading";

export const useSceneModels = (scene: string) => {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void warmSceneModels(scene).then(() => {
      if (active) setReady(scene);
    });
    return () => {
      active = false;
    };
  }, [scene]);
  return ready === scene;
};
