import type { LevelConfigData } from "./levelConfig";

export const getLevelReferenceErrors = (level: LevelConfigData): string[] => {
  const errors: string[] = [];
  const pathCount = level.pathWaypoints.length;
  level.waveConfigs.forEach((wave, waveIndex) => {
    wave.enemies.forEach((group, groupIndex) => {
      if (group.pathIndex !== undefined && group.pathIndex >= pathCount) {
        errors.push(
          `waveConfigs.${waveIndex}.enemies.${groupIndex}.pathIndex references a missing path`
        );
      }
    });
  });
  level.boss?.pathSwap?.forEach((swap, index) => {
    if (swap.targetPathIndex >= pathCount) {
      errors.push(
        `boss.pathSwap.${index}.targetPathIndex references a missing path`
      );
    }
  });
  return errors;
};
