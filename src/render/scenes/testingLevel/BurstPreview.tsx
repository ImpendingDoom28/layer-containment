import { useEffect, useMemo } from "react";

import type { LevelConfigData } from "../../../game/configs/levelConfig";
import {
  flatFieldToSphereSurface,
  getSurfaceQuaternion,
} from "../../../game/level/planetSurfaceMapping";
import { createBurstMaterial } from "../../entities/effects/primitives/burstMaterial";
import { BURST_SILHOUETTES } from "../../entities/effects/primitives/burstSilhouettes";

type BurstPreviewProps = {
  preview: NonNullable<LevelConfigData["burstPreviews"]>[number];
  radius: number;
};

export const BurstPreview = ({ preview, radius }: BurstPreviewProps) => {
  const { kind, color, x, z } = preview;
  const { material } = useMemo(
    () => createBurstMaterial(kind, color),
    [kind, color]
  );
  useEffect(() => () => material.dispose(), [material]);
  const pose = useMemo(() => {
    const { surfacePoint, normal } = flatFieldToSphereSurface(x, z, radius);
    return {
      position: surfacePoint.addScaledVector(normal, 0.16),
      quaternion: getSurfaceQuaternion(normal),
    };
  }, [x, z, radius]);
  return (
    <mesh {...pose} geometry={BURST_SILHOUETTES[kind]} material={material} />
  );
};
