import { FC, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useQueryFirst, useTrait } from "koota/react";

import { Icon } from "../ui/Icon";
import { UITypography } from "../ui/UITypography";
import { IsLevel, LevelBoss } from "../../core/ecs/traits/level";
import { IsWave, WaveProgress } from "../../core/ecs/traits/wave";
import { isBossWave } from "../../utils/bossHp";
import { HUDWrapper } from "./HUDWrapper";

// Keep in sync with `--animate-boss-wave-banner` in styles/index.css.
const BANNER_DURATION_MS = 2600;

type BannerState = {
  key: number;
};

/**
 * A one-shot "BOSS WAVE" flash shown when a boss wave starts. Reads the
 * active wave's number (the `IsWave` entity's `WaveProgress`) and the level's
 * boss (the `IsLevel` entity's `LevelBoss`) from the world, and when the
 * active wave number changes to one of the level's boss waves it mounts a
 * centered banner that plays a fade-in/hold/fade-out animation once (the inner
 * element is keyed so the animation restarts on each boss wave) and unmounts
 * itself after the animation completes. It does not block camera input
 * (`pointer-events-none`).
 *
 * Deriving the trigger from world state (the wave entity) instead of the
 * `WAVE_STARTED` event keeps the banner free of the event bus: the world is
 * the source of truth for "which wave is active", and the banner just reacts
 * to it becoming a boss wave.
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
  // The last wave number we reacted to: the banner fires on the *transition*
  // into a boss wave (a wave start), not on every frame the boss wave is
  // active.
  const lastWaveRef = useRef(0);

  useEffect(() => {
    if (waveNumber === lastWaveRef.current) return;
    lastWaveRef.current = waveNumber;
    if (waveNumber > 0 && isBossWave(boss, waveNumber)) {
      bannerCounter.current += 1;
      setBanner({ key: bannerCounter.current });

      if (hideTimer.current) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setBanner(null), BANNER_DURATION_MS);
    }
  }, [waveNumber, boss]);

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
