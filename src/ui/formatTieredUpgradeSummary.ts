import { i18n } from "../app/i18n/i18n";
import type { EnemyUpgradeConfig, EnemyUpgradeStackTier } from "../game/types/game";
import { getTieredUpgradeEffect } from "../game/mechanics/enemyUpgradeTierEffects";

export const formatTieredUpgradeSummary = (
  config: EnemyUpgradeConfig,
  tier: EnemyUpgradeStackTier
): string => {
  const e = getTieredUpgradeEffect(config, tier);
  const parts: string[] = [];
  if (e.healthMultiplier !== undefined && e.healthMultiplier !== 1) {
    parts.push(
      i18n.t("upgrade.hp", { percent: Math.round((e.healthMultiplier - 1) * 100) })
    );
  }
  if (e.speedMultiplier !== undefined && e.speedMultiplier !== 1) {
    parts.push(
      i18n.t("upgrade.speed", {
        percent: Math.round((e.speedMultiplier - 1) * 100),
      })
    );
  }
  if (e.countMultiplier !== undefined && e.countMultiplier !== 1) {
    parts.push(
      i18n.t("upgrade.count", {
        percent: Math.round((e.countMultiplier - 1) * 100),
      })
    );
  }
  if (e.spawnIntervalReduction !== undefined && e.spawnIntervalReduction > 0) {
    parts.push(
      i18n.t("upgrade.spawnInterval", {
        // Trim trailing zeros so a 0.15 reduction doesn't read as 0.1.
        seconds: String(
          Math.round(e.spawnIntervalReduction * 100) / 100
        ),
      })
    );
  }
  if (e.regenFlat !== undefined && e.regenFlat > 0) {
    parts.push(i18n.t("upgrade.regenFlat", { amount: e.regenFlat.toFixed(1) }));
  }
  if (e.slowResistance !== undefined && e.slowResistance >= 1) {
    parts.push(i18n.t("upgrade.slowImmune"));
  } else if (e.slowResistance !== undefined && e.slowResistance > 0) {
    parts.push(
      i18n.t("upgrade.slowResistance", {
        percent: Math.round(e.slowResistance * 100),
      })
    );
  }
  if (e.dodgeChance !== undefined && e.dodgeChance > 0) {
    parts.push(
      i18n.t("upgrade.dodge", {
        percent: Math.round(e.dodgeChance * 1000) / 10,
      })
    );
  }
  return parts.join(" · ");
};
