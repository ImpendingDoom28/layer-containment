import { memo, type FC } from "react";

import { ENEMY_MODELS, type EnemyModelSpec } from "../../render/assets/models";
import type { EnemyType } from "../../game/types/game";
import { ModelPreview } from "./ModelPreview";

type EnemyModelPreviewProps = {
  type: EnemyType;
  /** Undiscovered: render a darkened silhouette instead of the real model. */
  isDiscovered: boolean;
  /** Optional GLB override; absent = the type's default from `ENEMY_MODELS`. */
  model?: EnemyModelSpec;
};

/** A small 3D preview of an enemy's model. Discovered enemies show the real
 * model; undiscovered ones show a darkened silhouette of the same shape, so
 * the player sees the outline without the reveal. */
export const EnemyModelPreview: FC<EnemyModelPreviewProps> = memo(
  ({ type, isDiscovered, model: modelOverride }) => (
    <ModelPreview
      model={modelOverride ?? ENEMY_MODELS[type]}
      silhouette={!isDiscovered}
    />
  )
);

EnemyModelPreview.displayName = "EnemyModelPreview";