import {
  FC,
  useEffect,
  useRef,
  useMemo,
  useState,
  type AnimationEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { useQueryFirst, useTrait } from "koota/react";

import type { EnemyUpgradeId } from "../../core/types/game";
import { GameEvent } from "../../core/types/enums/events";
import type { UpgradeGateRequestData } from "../../core/ecs/traits/event";
import { gameEvents } from "../../utils/eventEmitter";
import { IsRun, UpgradeStack } from "../../core/ecs/traits/gameRun";
import { getUpgradeChoiceOptions } from "../../core/ecs/actions/upgradeActions";
import { Icon } from "../ui/Icon";
import { UIButton } from "@/components/ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardHeader,
  UICardTitle,
} from "@/components/ui/UICard";
import { UITypography } from "../ui/UITypography";
import {
  enemyUpgradesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import {
  pendingGateCatalogSelector,
  pendingGateChoicesSelector,
  useUpgradeGateStore,
} from "../../core/stores/useUpgradeGateStore";
import {
  formatTieredUpgradeSummary,
  getPickTierForUpgrade,
  getStackTierForEnemy,
  getTierRewardBonusPercent,
  getTierRoman,
  getTotalRewardMultiplierFromStack,
  getUniqueUpgradeIdsInStackOrder,
} from "../../utils/enemyUpgradeTierEffects";
import { cn } from "../ui/lib/twUtils";
import { EnemyUpgradeRow } from "./EnemyUpgradeRow";
import { UpgradeIcon } from "./UpgradeIcon";
import { getTierColor } from "./upgradeTierColors";

type HUDUpgradePanelProps = {
  onEnemyUpgradePick: (id: EnemyUpgradeId) => void;
};

export const HUDUpgradePanel: FC<HUDUpgradePanelProps> = ({
  onEnemyUpgradePick,
}) => {
  const { t } = useTranslation();
  const enemyUpgrades = useGameStore(enemyUpgradesSelector);
  // The gate and the pick stack live on the world now: the wave system raises
  // an `UPGRADE_GATE_OPENED` bus event (carrying the catalog), the panel draws
  // the three random choices from the run's `UpgradeStack`, and the pick lands
  // back on the stack through `upgradeActions.pickUpgrade`.
  const runEntity = useQueryFirst(IsRun);
  const levelEnemyUpgradeStack = useTrait(runEntity, UpgradeStack) ?? [];
  // The pending offer (catalog + drawn choices) lives in a view-side store
  // scoped to the run, not in this component's state: the panel unmounts when
  // the player opens the game menu (Escape) while the gate is open, and the
  // world's `upgradeGateRequest` receipt is already drained by then — the store
  // is what lets a remount reopen the same unpicked offer.
  const pendingGateCatalog = useUpgradeGateStore(pendingGateCatalogSelector);
  const pendingGateChoices = useUpgradeGateStore(pendingGateChoicesSelector);
  const [upgradeChoiceOptions, setUpgradeChoiceOptions] = useState<
    EnemyUpgradeId[]
  >([]);
  const [isOpen, setIsOpen] = useState(false);
  const stackLengthAtOpenRef = useRef(0);

  // A fresh `UPGRADE_GATE_OPENED` (the sim raised a new gate) draws the choices
  // and records the offer in the store. A remount with a pending offer (no
  // event — the receipt is gone) reopens from the store instead.
  useEffect(() => {
    const onGateOpened = (data: UpgradeGateRequestData | undefined) => {
      if (!data) return;
      const choices = getUpgradeChoiceOptions(
        levelEnemyUpgradeStack,
        data.upgradeIds
      );
      useUpgradeGateStore.getState().openGate(data.upgradeIds, choices);
      setUpgradeChoiceOptions(choices);
      setIsOpen(true);
    };
    const unsubscribe = gameEvents.on<UpgradeGateRequestData>(
      GameEvent.UPGRADE_GATE_OPENED,
      onGateOpened
    );
    return () => {
      unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levelEnemyUpgradeStack]);

  // A remount with a pending offer but no gate-opened event: reopen the panel
  // from the store (the offer survived the unmount).
  useEffect(() => {
    if (pendingGateCatalog && !isOpen) {
      setUpgradeChoiceOptions(pendingGateChoices ?? []);
      setIsOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingGateCatalog]);

  // Keep the panel mounted through its exit animation: `hasOpened` stays true
  // while the card slides out, then everything resets and the panel unmounts.
  const [hasOpened, setHasOpened] = useState(false);
  const [closing, setClosing] = useState(false);
  // Confirmed picks clear the choice list; remember the last set so the
  // cards stay visible while the panel animates out.
  const [frozenChoices, setFrozenChoices] = useState<EnemyUpgradeId[]>([]);

  useEffect(() => {
    if (isOpen) {
      setHasOpened(true);
      setClosing(false);
      setFrozenChoices(upgradeChoiceOptions);
      // Snapshot the stack so the growth check below only reacts to picks made
      // while this gate is open (the stack persists across waves in a run).
      stackLengthAtOpenRef.current = levelEnemyUpgradeStack.length;
    } else if (hasOpened) {
      setClosing(true);
    }
  }, [isOpen, hasOpened, upgradeChoiceOptions]);

  const displayChoices = isOpen ? upgradeChoiceOptions : frozenChoices;

  // A pick lands on the run's `UpgradeStack` (whether from this panel's button
  // or from elsewhere, e.g. the stress driver): when the stack grows while the
  // gate is open, close it so the exit animation plays. The offer is spent —
  // clear it from the store so a remount cannot reopen it.
  useEffect(() => {
    if (!isOpen) return;
    if (levelEnemyUpgradeStack.length > stackLengthAtOpenRef.current) {
      useUpgradeGateStore.getState().closeGate();
      setIsOpen(false);
    }
  }, [isOpen, levelEnemyUpgradeStack]);

  const handleCardAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // Only the card's own exit animation unmounts the panel (child animations
    // bubble up, so check the target).
    if (event.target === event.currentTarget && event.animationName === "exit") {
      setHasOpened(false);
      setClosing(false);
      // The gate is fully closed: let the view consumers that hide while it is
      // up (the mobile controls) come back.
      gameEvents.emit(GameEvent.UPGRADE_GATE_CLOSED);
    }
  };

  const totalRewardMultiplier = useMemo(() => {
    return getTotalRewardMultiplierFromStack(
      levelEnemyUpgradeStack,
      enemyUpgrades
    );
  }, [levelEnemyUpgradeStack, enemyUpgrades]);

  const bonusPercentage = useMemo(() => {
    return Math.round((totalRewardMultiplier - 1) * 100);
  }, [totalRewardMultiplier]);

  if (!hasOpened || !enemyUpgrades) {
    return null;
  }

  const onPickUpgrade = (id: EnemyUpgradeId) => {
    onEnemyUpgradePick(id);
  };

  return (
    <div
      className={cn(
        "fixed inset-0 z-(--z-modal) flex items-center justify-center p-4",
        closing ? "pointer-events-none" : "pointer-events-auto"
      )}
      data-game-camera-block
    >
      {/* Backdrop mirrors the game's BlurBackdrop treatment: a full-screen
          backdrop blur plus a dark gradient vignette, so the centered card
          reads as a consistent game menu surface. */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0",
          closing
            ? "animate-out fade-out duration-200 ease-in"
            : "animate-in fade-in duration-300 ease-out"
        )}
      >
        <div className="absolute inset-0 bg-black/70 backdrop-blur-xl" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/50" />
      </div>

      <UICard
        className={cn(
          "relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto",
          closing
            ? "animate-out fade-out slide-out-to-bottom-10 duration-200 ease-in"
            : "animate-in fade-in slide-in-from-bottom-10 zoom-in-95 duration-300 ease-out"
        )}
        onAnimationEnd={handleCardAnimationEnd}
      >
        <UICardHeader>
          <UICardTitle className="flex flex-row items-center gap-2">
            <Icon name="Zap" color="yellow" size={20} className="shrink-0" />
            <UITypography variant="medium">{t("upgrade.title")}</UITypography>
          </UICardTitle>
          {bonusPercentage > 0 && (
            <UITypography
              variant="small"
              className="text-green-400 font-semibold"
            >
              {t("upgrade.stackedBonus", { percent: bonusPercentage })}
            </UITypography>
          )}
        </UICardHeader>

        <UICardContent>
          <div className="flex flex-row flex-wrap gap-3 justify-center">
            {displayChoices.map((upgradeId) => {
              const upgrade = enemyUpgrades[upgradeId];
              if (!upgrade) return null;

              const nextStackTier = getPickTierForUpgrade(
                levelEnemyUpgradeStack,
                upgradeId
              );
              const tierSummary = formatTieredUpgradeSummary(
                upgrade,
                nextStackTier
              );
              const rewardBonus = getTierRewardBonusPercent(
                upgrade,
                nextStackTier
              );

              return (
                <UIButton
                  key={upgradeId}
                  onClick={() => onPickUpgrade(upgradeId)}
                  variant="outline"
                  className={cn(
                    "relative flex flex-col items-start justify-start p-3 gap-1",
                    "min-h-32 w-36 sm:w-40"
                  )}
                >
                  <UpgradeIcon
                    upgradeId={upgradeId}
                    className="absolute inset-0 w-full! h-full! opacity-[0.025]"
                    size={16}
                  />
                  <div className="flex items-center justify-between w-full gap-1">
                    <UITypography variant="medium" className="font-semibold">
                      {t(`enemyUpgrades.${upgradeId}.name`)}
                    </UITypography>
                    <UITypography
                      className={`font-bold shrink-0 ${getTierColor(nextStackTier)}`}
                      variant="medium"
                    >
                      {getTierRoman(nextStackTier)}
                    </UITypography>
                  </div>

                  {tierSummary !== "" && (
                    <UITypography
                      className="text-muted-foreground text-left"
                      variant="small"
                    >
                      {tierSummary}
                    </UITypography>
                  )}
                  <UITypography
                    className="mt-auto"
                    style={{ color: upgrade.indicatorColor }}
                    variant="small"
                  >
                    {t("upgrade.goldThisPick", { percent: rewardBonus })}
                  </UITypography>
                </UIButton>
              );
            })}
          </div>

          {levelEnemyUpgradeStack.length > 0 && (
            <div className="mt-4 pt-3 border-t border-border/70">
              <UITypography variant="verySmall" className="text-muted-foreground">
                {t("upgrade.selected")}
              </UITypography>
              <div className="mt-2 flex flex-row flex-wrap gap-2">
                {getUniqueUpgradeIdsInStackOrder(levelEnemyUpgradeStack).map(
                  (upgradeId) => {
                    const upgrade = enemyUpgrades[upgradeId];
                    if (!upgrade) return null;
                    const stackTier = getStackTierForEnemy(
                      upgradeId,
                      levelEnemyUpgradeStack
                    );
                    return (
                      <EnemyUpgradeRow
                        key={upgradeId}
                        upgrade={upgrade}
                        stackTier={stackTier}
                        className="px-2 py-1.5"
                      />
                    );
                  }
                )}
              </div>
            </div>
          )}
        </UICardContent>
      </UICard>
    </div>
  );
};
