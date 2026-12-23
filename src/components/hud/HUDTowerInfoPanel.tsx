import {
  useLayoutEffect,
  useEffect,
  useMemo,
  useState,
  type AnimationEvent,
  type CSSProperties,
  type FC,
} from "react";
import { useTranslation } from "react-i18next";

import {
  selectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { useIsMobile } from "../../core/hooks/useIsMobile";
import { cn } from "@/components/ui/lib/twUtils";
import { TowerModelPreview } from "./TowerModelPreview";
import { UICard, UICardContent, UICardHeader, UICardTitle } from "../ui/UICard";
import { UITypography } from "../ui/UITypography";
import { UIMoney } from "../ui/UIMoney";

type HUDTowerInfoPanelProps = {
  /** The tower shop wrapper whose right edge and bottom the panel anchors to
   * (desktop only; unused on mobile, where the panel floats above the shop
   * bar). */
  shopRef: React.RefObject<HTMLDivElement | null>;
};

const PANEL_WIDTH_PX = 224;
const PANEL_RIGHT_GAP_PX = 8;
const PANEL_BOTTOM_GAP_PX = 8;
const MOBILE_PANEL_WIDTH_PX = 176;
// Floats above the mobile bottom shop bar on the left: the D-pad sits at the
// bottom-right, so the panel anchors to the left edge instead.
const MOBILE_PANEL_BOTTOM_PX = 80;
const MOBILE_PANEL_LEFT_GAP_PX = 8;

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

  // Keep the panel mounted through its slide-out, then unmount so the 3D
  // preview releases its WebGL context (same pattern as HUDUpgradePanel).
  const [hasExited, setHasExited] = useState(false);

  useEffect(() => {
    if (selectedTowerType) {
      setHasExited(false);
    }
  }, [selectedTowerType]);

  const onPanelAnimationEnd = (event: AnimationEvent<HTMLDivElement>) => {
    // Child animations bubble up, so check the target.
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
        bottom: isMobile
          ? `${MOBILE_PANEL_BOTTOM_PX}px`
          : `${PANEL_BOTTOM_GAP_PX}px`,
        right: isMobile ? "auto" : `${PANEL_RIGHT_GAP_PX}px`,
        left: isMobile ? `${MOBILE_PANEL_LEFT_GAP_PX}px` : "auto",
        // Slide in from the screen edge on mobile (no shop card to hide
        // behind).
        "--ui-info-panel-hidden-x": `${MOBILE_PANEL_WIDTH_PX}px`,
      } as CSSProperties;
    }
    // Anchor to the shop's right edge with the same bottom edge, so the panel
    // reads as an extension of the shop card. The hidden travel distance is
    // the shop's own width, so the panel starts fully behind it.
    const shopWidth = shopBox.right - shopBox.left;
    return {
      width,
      bottom: `${window.innerHeight - shopBox.bottom}px`,
      right: `${
        window.innerWidth - shopBox.right - PANEL_RIGHT_GAP_PX - width
      }px`,
      "--ui-info-panel-hidden-x": `${shopWidth + PANEL_RIGHT_GAP_PX}px`,
    } as CSSProperties;
  }, [isMobile, shopBox]);

  if (!tower || hasExited) {
    return null;
  }

  const isOpen = selectedTowerType !== null;

  return (
    <div
      data-testid="tower-info-panel"
      data-game-camera-block
      className={cn(
        // Below the shop's overlay z-index so the panel slides out from
        // *behind* the shop card instead of over it.
        "fixed z-40",
        isOpen
          ? "ui-info-panel-slide-in"
          : "pointer-events-none ui-info-panel-slide-out"
      )}
      style={style}
      onAnimationEnd={onPanelAnimationEnd}
    >
      <UICard className="ui-menu-tilt ui-menu-tilt-right ui-menu-tilt-shadow-right">
        <UICardHeader className="px-3">
          <UICardTitle>
            <UITypography variant="h4">
              {t(`towers.${tower.id}.name`)}
            </UITypography>
          </UICardTitle>
        </UICardHeader>
        <UICardContent className="gap-2 px-3">
          <div
            className={cn(
              "relative shrink-0 overflow-hidden rounded-lg bg-black/40",
              isMobile ? "h-14 w-14" : "h-20 w-20"
            )}
          >
            <TowerModelPreview model={tower.model} />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black to-transparent" />
            <div className="absolute inset-x-0 bottom-1 flex justify-center">
              <UIMoney
                money={tower.cost}
                variant="small"
                className="text-white drop-shadow"
              />
            </div>
          </div>
          <UITypography variant="small" className="text-muted-foreground">
            {tower.description}
          </UITypography>
        </UICardContent>
      </UICard>
    </div>
  );
};
