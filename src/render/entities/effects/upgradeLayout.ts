import type {
  EnemyUpgradeId,
  EnemyUpgradeStack,
} from "../../../game/types/game";

const FALLBACK_COLOR = "#ffffff";
export type EffectLayout = {
  hasShield: boolean;
  shieldTier: number;
  shieldColor: string;
  hasGlow: boolean;
  glowScale: number;
  glowOpacity: number;
  glowColor: string;
  hasRegen: boolean;
  regenTier: number;
  regenParticleCount: number;
  regenColor: string;
  hasSwift: boolean;
  swiftTier: number;
  hasMissingOut: boolean;
  missingOutTier: number;
  missingOutColor: string;
};

export const buildEffectLayout = (
  upgradeStacks: EnemyUpgradeStack[],
  upgradeConfigs:
    Record<EnemyUpgradeId, { indicatorColor: string }> | null | undefined
): EffectLayout => {
  const colorOf = (id: EnemyUpgradeId) =>
    upgradeConfigs?.[id]?.indicatorColor ?? FALLBACK_COLOR;
  const layout: EffectLayout = {
    hasShield: false,
    shieldTier: 0,
    shieldColor: FALLBACK_COLOR,
    hasGlow: false,
    glowScale: 1,
    glowOpacity: 0,
    glowColor: FALLBACK_COLOR,
    hasRegen: false,
    regenTier: 0,
    regenParticleCount: 0,
    regenColor: FALLBACK_COLOR,
    hasSwift: false,
    swiftTier: 0,
    hasMissingOut: false,
    missingOutTier: 0,
    missingOutColor: FALLBACK_COLOR,
  };
  for (const stack of upgradeStacks) {
    switch (stack.id) {
      case "armored":
        layout.hasShield = true;
        layout.shieldTier = stack.tier;
        layout.shieldColor = colorOf(stack.id);
        break;
      case "slowResistance":
        layout.hasGlow = true;
        layout.glowScale = 1.16 + (stack.tier - 1) * 0.06;
        layout.glowOpacity = 0.12 + stack.tier * 0.03;
        layout.glowColor = colorOf(stack.id);
        break;
      case "regenerating":
        layout.hasRegen = true;
        layout.regenTier = stack.tier;
        layout.regenParticleCount = regenParticleCount(stack.tier);
        layout.regenColor = colorOf(stack.id);
        break;
      case "swift":
        layout.hasSwift = true;
        layout.swiftTier = stack.tier;
        break;
      case "missingOut":
        layout.hasMissingOut = true;
        layout.missingOutTier = stack.tier;
        layout.missingOutColor = colorOf(stack.id);
        break;
      default:
        break;
    }
  }
  return layout;
};

export const regenParticleCount = (tier: number) => 4 + (tier - 1) * 2;
export type UpgradePartProps = { enemySize: number; layout: EffectLayout };
