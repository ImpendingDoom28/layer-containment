import { FC, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryFirst, useTrait } from "koota/react";

import { Icon } from "../kit/Icon";
import { UITypography } from "../kit/UITypography";
import { IsLevel, LevelBoss } from "../../game/ecs/traits/level";
import {
  BossWaveAnnounced,
  IsWave,
  WaveProgress,
} from "../../game/ecs/traits/wave";
import { isBossWave } from "../../game/mechanics/bossHp";
import { HUDWrapper } from "./HUDWrapper";

// Keep in sync with `--animate-boss-wave-banner` in styles/index.css.
const BANNER_DURATION_MS = 2600;

type BannerState = {
  key: number;
};

/**
 * One-shot "BOSS WAVE" flash on a boss wave, derived from world state (not the
 * event bus). The `BossWaveAnnounced` tag on the wave entity — not component
 * state — is the across-remount memory: a menu round-trip does not replay the
 * banner, a new boss wave announces again.
 */
export const HUDBossWaveBanner: FC = () => {
  const { t } = useTranslation();
  const wave = useQueryFirst(IsWave);
  const waveProgress = useTrait(wave, WaveProgress);
  const waveNumber = waveProgress?.waveNumber ?? 0;
  const level = useQueryFirst(IsLevel);
  const boss = useTrait(level, LevelBoss) ?? null;

  const [banner, setBanner] = useState<BannerState | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bannerCounter = useRef(0);

  useEffect(() => {
    if (!wave || waveNumber <= 0 || !isBossWave(boss, waveNumber)) return;
    if (wave.has(BossWaveAnnounced)) return;
    wave.add(BossWaveAnnounced);

    bannerCounter.current += 1;
    setBanner({ key: bannerCounter.current });

    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setBanner(null), BANNER_DURATION_MS);
  }, [wave, waveNumber, boss]);

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    []
  );

  if (!banner) return null;

  return (
    <HUDWrapper
      className="pointer-events-none items-center justify-center"
      data-testid="boss-wave-banner"
    >
      <div key={banner.key} className="animate-boss-wave-banner">
        <div className="flex items-center gap-4">
          <Icon
            name="Skull"
            color="red3"
            size={40}
            className="shrink-0 drop-shadow-[0_0_12px_rgba(248,113,113,0.7)]"
          />
          <UITypography
            variant="h2"
            whiteSpace="nowrap"
            className="tracking-[0.35em] text-red-400 drop-shadow-[0_0_18px_rgba(248,113,113,0.85)]"
          >
            {t("bossWaveBanner.title")}
          </UITypography>
          <Icon
            name="Skull"
            color="red3"
            size={40}
            className="shrink-0 drop-shadow-[0_0_12px_rgba(248,113,113,0.7)]"
          />
        </div>
      </div>
    </HUDWrapper>
  );
};

HUDBossWaveBanner.displayName = "HUDBossWaveBanner";
