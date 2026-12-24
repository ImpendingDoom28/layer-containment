import {
  useLayoutEffect,
  useEffect,
  useMemo,
  useState,
  type AnimationEvent,
  type CSSProperties,
  type FC,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import type { ParseKeys } from "i18next";

import {
  selectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useIsMobile } from "../../core/hooks/useIsMobile";
import type { TowerConfig } from "../../core/types/game";
import { cn } from "@/components/ui/lib/twUtils";
import { Icon, type IconName } from "../ui/Icon";
import { UICard, UICardContent, UICardHeader, UICardTitle } from "../ui/UICard";
import { UITypography } from "../ui/UITypography";

type HUDTowerInfoPanelProps = {
  /** The tower shop wrapper whose right edge the panel anchors to (desktop
   * only; unused on mobile, where the panel floats above the shop bar). */
  shopRef: RefObject<HTMLDivElement | null>;
};

const PANEL_WIDTH_PX = 224;
const MOBILE_PANEL_WIDTH_PX = 176;
// Floats above the mobile bottom shop bar on the left: the D-pad sits at the
// bottom-right, so the panel anchors to the left edge instead.
const MOBILE_PANEL_BOTTOM_PX = 80;
const MOBILE_PANEL_LEFT_GAP_PX = 8;
// Fallback unmount delay: longer than the full exit sequence (shrink 160ms +
// slide-away 200ms = 360ms), so the animation normally finishes first. If
// animationend never fires (software renderers can stall frames entirely),
// the panel still leaves cleanly.
const EXIT_UNMOUNT_DELAY_MS = 460;

// Icon per stat, mirroring the almanac's tower stat rows (icon + value, no
// label text).
const STAT_ICONS = {
  damage: "Swords",
  range: "Route",
  fireRate: "Gauge",
  slow: "Snowflake",
  aoe: "Waves",
  pierce: "ArrowRight",
  relay: "Radio",
  chain: "Zap",
} as const satisfies Record<string, IconName>;

type StatEntry = {
  icon: IconName;
  value: string;
  // The typed i18n key union (from the reference locale), so `t(labelKey)`
  // stays type-checked the same way as every other `t()` call.
  labelKey: ParseKeys<"translation">;
};

// The same stat set the almanac tower cards show, condensed to icon + value.
const getTowerStatEntries = (towerConfig: TowerConfig): StatEntry[] => {
  const entries: StatEntry[] = [];
  const attacks = towerConfig.damage > 0;
  if (attacks) {
    entries.push({
      icon: STAT_ICONS.damage,
      value: towerConfig.damage.toFixed(1),
      labelKey: "almanac.tower.damage",
    });
    entries.push({
      icon: STAT_ICONS.range,
      value: towerConfig.range.toFixed(1),
      labelKey: "almanac.tower.range",
    });
    entries.push({
      icon: STAT_ICONS.fireRate,
      value: `${towerConfig.fireRate.toFixed(1)}s`,
      labelKey: "almanac.tower.fireRate",
    });
  }
  if (towerConfig.slowAmount !== undefined) {
    entries.push({
      icon: STAT_ICONS.slow,
      value: `${Math.round(towerConfig.slowAmount * 100)}%`,
      labelKey: "almanac.tower.slow",
    });
  }
  if (towerConfig.aoeRadius !== undefined) {
    entries.push({
      icon: STAT_ICONS.aoe,
      value: towerConfig.aoeRadius.toFixed(1),
      labelKey: "almanac.tower.aoe",
    });
  }
  if (towerConfig.maxPierce !== undefined) {
    entries.push({
      icon: STAT_ICONS.pierce,
      value: String(towerConfig.maxPierce),
      labelKey: "almanac.tower.pierce",
    });
  }
  if (towerConfig.relayNeighborDamageBonusFraction !== undefined) {
    entries.push({
      icon: STAT_ICONS.relay,
      value: `+${Math.round(
        towerConfig.relayNeighborDamageBonusFraction * 100
      )}%`,
      labelKey: "almanac.tower.neighborBuff",
    });
  }
  if (towerConfig.maxChainHops !== undefined) {
    entries.push({
      icon: STAT_ICONS.chain,
      value: String(towerConfig.maxChainHops),
      labelKey: "almanac.tower.chain",
    });
  }
  return entries;
};

export const HUDTowerInfoPanel: FC<HUDTowerInfoPanelProps> = ({
  shopRef,
}) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const selectedTowerType = useGameStore(selectedTowerTypeToPlaceSelector);
  const towerTypes = useGameStore(towerTypesSelector);

  // The panel stays mounted through its slide-out, so it remembers the last
  // selected tower instead of losing its content the moment selection clears.
  const [frozenTowerType, setFrozenTowerType] = useState(selectedTowerType);

  useEffect(() => {
    if (selectedTowerType) {
      setFrozenTowerType(selectedTowerType);
    }
  }, [selectedTowerType]);

  const tower = useMemo(() => {
    const id = frozenTowerType ?? selectedTowerType;
    return id ? towerTypes?.[id] ?? null : null;
  }, [frozenTowerType, selectedTowerType, towerTypes]);

  // Keep the panel mounted through its slide-out, then unmount so it leaves
  // no DOM behind (same pattern as HUDUpgradePanel). The timeout fallback
  // covers two cases where animationend never fires: reduced motion (the
  // animation is disabled) and software-rendered frames stalling on GPU-less
  // machines, where the event can be dropped entirely.
  const [hasExited, setHasExited] = useState(false);

  useEffect(() => {
    if (selectedTowerType) {
      setHasExited(false);
      return;
    }
    const timer = setTimeout(() => setHasExited(true), EXIT_UNMOUNT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [selectedTowerType]);

  const onPanelAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // The exit sequence has two phases (shrink, then slide away); the slide
    // is the last one, so unmount on its completion.
    if (
      event.target === event.currentTarget &&
      event.animationName === "ui-info-panel-slide-out"
    ) {
      setHasExited(true);
    }
  };

  // Desktop: anchor the panel to the shop's right edge so it slides out from
  // behind the shop card. Mobile: no shop card to anchor to, so it floats
  // above the bottom shop bar.
  const [shopBox, setShopBox] = useState<{
    left: number;
    right: number;
    top: number;
    bottom: number;
  } | null>(null);

  // Measured before paint so the panel never flashes at the fallback corner
  // position on its first open.
  useLayoutEffect(() => {
    if (isMobile) {
      setShopBox(null);
      return;
    }
    const element = shopRef.current;
    if (!element) return;

    const measure = () => {
      const rect = element.getBoundingClientRect();
      setShopBox({
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      });
    };
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [isMobile, shopRef]);

  const style = useMemo(() => {
    const width = isMobile ? MOBILE_PANEL_WIDTH_PX : PANEL_WIDTH_PX;
    if (isMobile || !shopBox) {
      return {
        width,
        bottom: isMobile ? `${MOBILE_PANEL_BOTTOM_PX}px` : undefined,
        left: isMobile ? `${MOBILE_PANEL_LEFT_GAP_PX}px` : "auto",
        right: isMobile ? "auto" : "0px",
        // Slide in from the screen edge on mobile (no shop card to hide
        // behind).
        "--ui-info-panel-hidden-x": `${MOBILE_PANEL_WIDTH_PX}px`,
      } as CSSProperties;
    }
    // Match the shop's height exactly and align its bottom with the shop's.
    const shopHeight = shopBox.bottom - shopBox.top;
    return {
      width,
      height: `${shopHeight}px`,
      bottom: `${window.innerHeight - shopBox.bottom}px`,
      // Flush against the shop's right edge — no gap.
      right: `${window.innerWidth - shopBox.right - width}px`,
      "--ui-info-panel-hidden-x": `${shopBox.right - shopBox.left}px`,
    } as CSSProperties;
  }, [isMobile, shopBox]);

  if (!tower || hasExited) {
    return null;
  }

  const isOpen = selectedTowerType !== null;
  const statEntries = getTowerStatEntries(tower);

  return (
    <div
      data-testid="tower-info-panel"
      data-game-camera-block
      className={cn(
        // Above the HUD overlay z-index so the panel reads over the stats and
        // quest cards, but still below the shop's own card (the shop sits at
        // --z-tower-shop, one step above the generic overlay).
        "fixed z-(--z-info-panel)",
        isOpen
          ? "ui-info-panel-slide-in"
          : "pointer-events-none ui-info-panel-slide-out"
      )}
      style={style}
      onAnimationEnd={onPanelAnimationEnd}
    >
      {/* Two nested wrappers keep the motion phases independent: the outer one
       * handles the slide (translateX), the inner one the approach (scale) —
       * one transform property per element, so the phases can't fight. */}
      <div
        className={cn(
          "h-full",
          isOpen ? "ui-info-panel-scale-in" : "ui-info-panel-scale-out"
        )}
      >
        <UICard className="ui-menu-tilt ui-menu-tilt-right ui-menu-tilt-shadow-right h-full">
          <UICardHeader className="px-3">
            <UICardTitle>
              <UITypography variant="h4">
                {t(`towers.${tower.id}.name`)}
              </UITypography>
            </UICardTitle>
          </UICardHeader>
          <UICardContent className="gap-2 px-3">
            <UITypography variant="small" className="text-muted-foreground">
              {t(`towers.${tower.id}.description`)}
            </UITypography>
            <div className="grid grid-cols-3 gap-x-2 gap-y-1">
              {statEntries.map((entry) => (
                <div
                  key={entry.labelKey}
                  className="flex items-center gap-1"
                  title={`${t(entry.labelKey)}: ${entry.value}`}
                >
                  <Icon name={entry.icon} color="primary70" size={12} />
                  <span className="sr-only">{t(entry.labelKey)}</span>
                  <UITypography variant="verySmall" whiteSpace="nowrap">
                    {entry.value}
                  </UITypography>
                </div>
              ))}
            </div>
          </UICardContent>
        </UICard>
      </div>
    </div>
  );
};
