import type { PlayableLevelId } from "../game/configs/playableLevels";

export type MenuActions = {
  onStartGameWithLevel: (
    level: PlayableLevelId,
    startingHealth: number
  ) => void | Promise<void>;
  onOpenLevelEditor: () => void;
  onOpenTestingLevel: () => void;
  onOpenStressLevel: () => void;
};
