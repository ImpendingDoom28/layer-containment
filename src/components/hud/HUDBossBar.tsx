import { FC } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../ui/Icon";
import { UITypography } from "../ui/UITypography";
import { UICard, UICardContent } from "../ui/UICard";
import { useBossInfo } from "../../core/hooks/useBossInfo";
import { useIsMobile } from "../../core/hooks/useIsMobile";
import { useSimTimeRaf } from "../../core/hooks/useSimTimeRaf";
import { HUDWrapper } from "./HUDWrapper";

/**
 * Big HUD boss bar, shown while a level boss is on the field: the boss's name
 * (from the level's boss config) and a wide health bar that drains as the
 * boss takes damage. Hides itself the moment the boss dies — the `IsBoss`
 * tag goes with it — and does not block camera input (no
 * `data-game-camera-block`).
 *
 * A boss carrying the Phantom phase behavior (an `EnemyPhase` trait) gets a
 * second line under the health bar: the current state (solid = vulnerable /
 * phased = invulnerable) and a countdown to the next flip, driven by the
 * pause-aware simulation time (via the `useSimTimeRaf` bridge, since the HUD
 * lives outside the Canvas). The countdown freezes on pause with the game.
 *
 * A boss carrying the speed-burst behavior (`SpeedBurst`, the Coil Runner)
 * gets a third line: the current burst tier's speed multiplier, highlighted
 * with a "Bursting" badge while the 0.8s burst window is in flight.
 */
export const HUDBossBar: FC = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const boss = useBossInfo();

  const hasPhase = !!boss?.phase;
  const hasBurst = !!boss?.speedBurst;
  // The sim-time poll runs only while a phased or speed-burst boss is on the
  // field; other bosses render no countdown (and no rAF loop).
  const simTime = useSimTimeRaf(hasPhase || hasBurst);

  if (!boss || boss.maxHealth <= 0) return null;

  const percent = Math.max(0, Math.min(1, boss.health / boss.maxHealth));
  const phase = boss.phase;
  const secondsToFlip =
    phase && phase.nextTransitionAt >= 0
      ? Math.max(0, phase.nextTransitionAt - simTime)
      : null;

  const bar = (
    <UICard
      data-testid="boss-bar"
      className="w-full max-w-md border-2 border-red-500/60 bg-card/90 shadow-panel backdrop-blur-sm"
    >
      <UICardContent className="gap-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Icon name="Skull" color="red3" size={16} className="shrink-0" />
            <UITypography
              variant="medium"
              className="truncate font-semibold uppercase tracking-[0.14em]"
            >
              {boss.name}
            </UITypography>
          </div>
          <UITypography variant="medium" className="shrink-0 tabular-nums">
            {Math.max(0, Math.ceil(boss.health))} / {boss.maxHealth}
          </UITypography>
        </div>
        <div
          className="h-3 w-full overflow-hidden rounded-sm bg-black/50"
          role="progressbar"
          aria-label={t("bossBar.health")}
          aria-valuemin={0}
          aria-valuemax={boss.maxHealth}
          aria-valuenow={Math.max(0, Math.ceil(boss.health))}
        >
          <div
            className="h-full rounded-sm bg-red-500 transition-[width] duration-150 ease-out"
            style={{ width: `${percent * 100}%` }}
          />
        </div>
        {hasPhase && phase && (
          <div className="flex items-center justify-between gap-3">
            <UITypography
              variant="small"
              data-testid="boss-bar-phase-state"
              className={
                phase.isPhased
                  ? "font-semibold uppercase tracking-[0.14em] text-purple-400"
                  : "text-muted-foreground uppercase tracking-[0.14em]"
              }
            >
              {phase.isPhased
                ? t("bossBar.phase.phased")
                : t("bossBar.phase.solid")}
            </UITypography>
            {secondsToFlip !== null && (
              <UITypography
                variant="small"
                data-testid="boss-bar-phase-countdown"
                className="tabular-nums"
              >
                {phase.isPhased
                  ? t("bossBar.phase.countdownPhased", {
                      seconds: secondsToFlip.toFixed(1),
                    })
                  : t("bossBar.phase.countdownSolid", {
                      seconds: secondsToFlip.toFixed(1),
                    })}
              </UITypography>
            )}
          </div>
        )}
        {hasBurst && boss.speedBurst && (
          <div className="flex items-center justify-between gap-3">
            <UITypography
              variant="small"
              data-testid="boss-bar-speed-multiplier"
              className={
                boss.speedBurst.burstUntil > simTime
                  ? "font-semibold uppercase tracking-[0.14em] text-amber-400"
                  : "text-muted-foreground uppercase tracking-[0.14em]"
              }
            >
              {t("bossBar.speed.current", {
                multiplier: boss.speedBurst.multiplier.toFixed(2),
              })}
            </UITypography>
            {boss.speedBurst.burstUntil > simTime && (
              <UITypography
                variant="small"
                data-testid="boss-bar-speed-bursting"
                className="font-semibold uppercase tracking-[0.14em] text-amber-400"
              >
                {t("bossBar.speed.bursting")}
              </UITypography>
            )}
          </div>
        )}
      </UICardContent>
    </UICard>
  );

  return (
    <HUDWrapper
      className={
        isMobile
          ? "pointer-events-none flex items-start justify-center pt-16"
          : "pointer-events-none flex items-start justify-center pt-4"
      }
    >
      {bar}
    </HUDWrapper>
  );
};
