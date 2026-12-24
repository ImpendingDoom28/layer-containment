import { memo, type FC } from "react";

import type { TowerModelSpec } from "../../core/types/game";
import { ModelPreview } from "./ModelPreview";

type TowerModelPreviewProps = {
  model: TowerModelSpec;
};

/** A small 3D preview of a tower's model from a 45° angle, shared with the
 * almanac's tower cards through `ModelPreview`. */
export const TowerModelPreview: FC<TowerModelPreviewProps> = memo(
  ({ model }) => <ModelPreview model={model} />
);

TowerModelPreview.displayName = "TowerModelPreview";