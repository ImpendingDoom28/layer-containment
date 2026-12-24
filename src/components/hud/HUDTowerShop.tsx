import { FC, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../ui/Icon";
import { UIButton } from "@/components/ui/buttons/UIButton";
import { useIsMobile } from "../../core/hooks/useIsMobile";
import {
  selectedTowerTypeToPlaceSelector,
  setSelectedTowerTypeToPlaceSelector,
  towerTypesSelector,
  useGameStore,
} from "../../core/stores/useGameStore";
import { HUDWrapper } from "./HUDWrapper";
import {
  UICard,
  UICardAction,
  UICardContent,
  UICardHeader,
  UICardTitle,
} from "../ui/UICard";
import { UITypography } from "../ui/UITypography";
import { UIMoney } from "../ui/UIMoney";
import { cn } from "@/components/ui/lib/twUtils";
import { TOWER_SHOP_MONEY_ICON_SIZE_PX } from "../../constants/uiActionDeniedFeedback";
import { towerShopRowElementId } from "../../core/utils/towerShopRowElementId";
import { getTowerShopSlots } from "../../core/utils/towerShopSlot";
import { formatKeyCode, resolveKeybinding } from "../../core/keybindings";
import {
  KEYBINDING_BY_KEY,
  type KeybindingKey,
} from "../../core/keybindingsConstants";
import {
  keybindingsSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { TowerModelPreview } from "./TowerModelPreview";
import { HUDTowerInfoPanel } from "./HUDTowerInfoPanel";

const TOWER_SELECT_BINDING_KEYS: KeybindingKey[] = [
  "selectTower1",
  "selectTower2",
  "selectTower3",
  "selectTower4",
  "selectTower5",
  "selectTower6",
];

type HUDTowerShopProps = {
  money: number;
};

// The 3D preview box, shared by the desktop grid and the mobile bottom bar.
const PREVIEW_BOX_CLASSES =
  "relative shrink-0 overflow-hidden rounded-lg bg-black/40";

export const HUDTowerShop: FC<HUDTowerShopProps> = ({ money }) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const shopRef = useRef<HTMLDivElement>(null);
  const setSelectedTowerType = useGameStore(
    setSelectedTowerTypeToPlaceSelector
  );
  const selectedTowerType = useGameStore(selectedTowerTypeToPlaceSelector);
  const towerTypes = useGameStore(towerTypesSelector);
  const keybindings = useSettingsStore(keybindingsSelector);
  const towerTypesValues = useMemo(() => {
    return Object.values(towerTypes ?? {}).sort((a, b) => a.cost - b.cost);
  }, [towerTypes]);

  // Resolved through the same helper the keyboard system uses so badge and
  // hotkey never disagree.
  const hotkeySlotByTowerId = useMemo(() => {
    const slots = getTowerShopSlots(towerTypes);
    return new Map(
      slots.map((towerId, index) => [towerId, index] as const)
    );
  }, [towerTypes]);

  const onCancelSelection = () => {
    setSelectedTowerType(null);
  };

  // The gradient over the model keeps the pinned price readable.
  const renderPreview = (tower: (typeof towerTypesValues)[number]) => (
    <div
      className={cn(PREVIEW_BOX_CLASSES, isMobile ? "h-14 w-14" : "h-20 w-20")}
    >
      <TowerModelPreview model={tower.model} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-black to-transparent" />
      <div className="absolute inset-x-0 bottom-1 flex justify-center">
        <UIMoney
          money={tower.cost}
          variant="small"
          iconSize={TOWER_SHOP_MONEY_ICON_SIZE_PX}
          className="text-white drop-shadow"
        />
      </div>
    </div>
  );

  const renderTowerButton = (tower: (typeof towerTypesValues)[number]) => {
    const canAfford = money >= tower.cost;
    const isSelected = selectedTowerType === tower.id;
    // The selected row stays clickable when unaffordable so its hotkey
    // toggle (deselect) is never blocked by a funds drop.
    const isDisabled = !canAfford && !isSelected;
    const deniedData = canAfford
      ? undefined
      : ({
          reason: "insufficient_funds",
          towerType: tower.id,
          elementId: towerShopRowElementId(tower.id),
        } as const);

    let towerButtonVariant: "default" | "outline" | "ghost" = "ghost";
    if (isSelected) {
      towerButtonVariant = "default";
    } else if (canAfford) {
      towerButtonVariant = "outline";
    }

    const onTowerClick = () => {
      if (isSelected) {
        onCancelSelection();
      } else if (canAfford) {
        setSelectedTowerType(tower.id);
      }
    };

    const slotIndex = hotkeySlotByTowerId.get(tower.id);
    const hotkeyLabel =
      slotIndex !== undefined
        ? formatKeyCode(
            resolveKeybinding(
              keybindings,
              KEYBINDING_BY_KEY[TOWER_SELECT_BINDING_KEYS[slotIndex]]
            )
          )
        : null;

    return (
      <div
        className="relative flex"
        data-hud-animation-id={towerShopRowElementId(tower.id)}
        key={tower.id}
      >
        {hotkeyLabel && (
          <div
            data-testid={`tower-hotkey-${tower.id}`}
            aria-hidden
            className={cn(
              "pointer-events-none absolute z-10 rounded bg-black/60 px-1 font-semibold text-white",
              isMobile
                ? "left-0.5 top-0.5 text-[9px] leading-3"
                : "left-1 top-1 text-[10px] leading-4"
            )}
          >
            {hotkeyLabel}
          </div>
        )}
        <UIButton
          data-testid={`tower-${tower.id}`}
          onClick={onTowerClick}
          disabled={isDisabled}
          aria-label={t(`towers.${tower.id}.name`)}
          deniedData={deniedData}
          variant={towerButtonVariant}
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden",
            isMobile ? "h-16 w-16 p-1.5" : "h-24 w-24 p-2"
          )}
        >
          {renderPreview(tower)}
        </UIButton>
      </div>
    );
  };

  const selectedCancel = selectedTowerType && (
    <UIButton
      data-testid="tower-cancel-selection"
      onClick={onCancelSelection}
      variant="destructive"
      aria-label={t("towerShop.cancelSelection")}
      className={cn(isMobile ? "h-16 w-14 shrink-0" : "h-8")}
    >
      {isMobile ? (
        <Icon name="X" color="destructive" />
      ) : (
        t("towerShop.cancelSelection")
      )}
    </UIButton>
  );

  if (isMobile) {
    return (
      <>
        <HUDWrapper className="z-(--z-tower-shop) inset-x-0 bottom-0 top-auto p-2">
          <div
            data-testid="tower-shop"
            className="ui-menu-tilt ui-menu-tilt-right flex min-w-0 flex-1 items-end justify-between gap-2"
          >
            <div className="scroll-hide flex min-w-0 flex-1 items-end gap-2 overflow-x-auto pb-1">
              {towerTypesValues.map((tower) => renderTowerButton(tower))}
            </div>
            {selectedCancel}
          </div>
        </HUDWrapper>
        <HUDTowerInfoPanel shopRef={shopRef} />
      </>
    );
  }

  return (
    <>
      <HUDWrapper className="z-(--z-tower-shop) bottom-2 left-2 right-auto top-auto">
        <div
          ref={shopRef}
          data-testid="tower-shop"
          className="ui-menu-tilt ui-menu-tilt-left ui-menu-tilt-shadow-left"
        >
          <UICard className="flex flex-col gap-2 p-3">
            <UICardHeader className="px-0">
              <UICardTitle>
                <UITypography variant="h4">{t("towerShop.title")}</UITypography>
              </UICardTitle>
              {selectedCancel && <UICardAction>{selectedCancel}</UICardAction>}
            </UICardHeader>
            <UICardContent className="gap-2 px-0">
              <div className="grid grid-cols-3 gap-2">
                {towerTypesValues.map((tower) => renderTowerButton(tower))}
              </div>
            </UICardContent>
          </UICard>
        </div>
      </HUDWrapper>
      <HUDTowerInfoPanel shopRef={shopRef} />
    </>
  );
};
