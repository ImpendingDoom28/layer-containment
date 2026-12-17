import { useEffect, useState, type FC, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { Icon, type IconName } from "../ui/Icon";
import {
  CAMERA_MOVE_BINDINGS,
  type CameraMove,
} from "../../core/keybindingsConstants";
import { useIsMobile } from "../../core/hooks/useIsMobile";
import { useGameSystem } from "../../core/hooks/useGameSystem";
import {
  controlSchemeSelector,
  useSettingsStore,
} from "../../core/stores/useSettingsStore";
import { gameEvents } from "../../utils/eventEmitter";
import { GameEvent } from "../../core/types/enums/events";
import { HUDWrapper } from "./HUDWrapper";
import { cn } from "../ui/lib/twUtils";

// The four camera moves laid out as a numpad cross, mirroring the mobile
// scheme's number-row bindings (8=forward, 2=backward, 4=left, 6=right) so
// each button sits where its physical key is. The camera has a fixed
// top-down rotation, so there is no up/down or rotate control.
const DPAD_CELLS: (CameraMove | null)[] = [
  null, // 7
  "forward", // 8
  null, // 9
  "left", // 4
  null, // 5
  "right", // 6
  null, // 1
  "backward", // 2
  null, // 3
];

const ICONS: Record<CameraMove, IconName> = {
  forward: "ChevronUp",
  backward: "ChevronDown",
  left: "ChevronLeft",
  right: "ChevronRight",
};

/**
 * On-screen camera controls for the mobile control scheme (no WASD on touch
 * screens): a numpad-style D-pad that holds/releases camera moves, exactly
 * like a held key. Zoom is the two-finger pinch on the canvas (handled by
 * `GameCamera`), so no on-screen zoom control is needed. Shown only on mobile
 * viewports with the mobile scheme selected; hidden while a camera-locked
 * overlay (the upgrade panel) is up, and the camera itself ignores the events
 * while paused or a menu is open.
 */
export const HUDMobileControls: FC = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const controlScheme = useSettingsStore(controlSchemeSelector);
  // The upgrade gate is a view concern now (the panel opens on the
  // `UPGRADE_GATE_OPENED` bus event); the mobile controls hide while a run's
  // gate is open, which the panel signals through the same event. The gate's
  // open state is tracked locally from the bus events (the panel owns the
  // gate): it hides on `UPGRADE_GATE_OPENED` and comes back on
  // `UPGRADE_GATE_CLOSED` (a confirmed pick) or `LEVEL_ENTERED` (a run reset /
  // restart), so the controls reappear in later waves.
  const [showUpgradePanel, setShowUpgradePanel] = useState(false);
  useEffect(() => {
    const unsubscribeOpen = gameEvents.on(GameEvent.UPGRADE_GATE_OPENED, () =>
      setShowUpgradePanel(true)
    );
    const unsubscribeClose = gameEvents.on(
      GameEvent.UPGRADE_GATE_CLOSED,
      () => setShowUpgradePanel(false)
    );
    const unsubscribeLevelEntered = gameEvents.on(
      GameEvent.LEVEL_ENTERED,
      () => setShowUpgradePanel(false)
    );
    return () => {
      unsubscribeOpen();
      unsubscribeClose();
      unsubscribeLevelEntered();
    };
  }, []);
  const { shouldLockCamera } = useGameSystem();

  const isVisible = isMobile && controlScheme === "mobile" && !showUpgradePanel;

  // If the controls disappear while a D-pad button is still held (upgrade
  // panel opens, scheme switches, or a viewport change), the button's release
  // handler can no longer fire. Release every move in the visibility cleanup
  // so no stale move keeps the camera moving.
  useEffect(() => {
    if (!isVisible) {
      return;
    }
    return () => {
      for (const move of Object.keys(ICONS) as CameraMove[]) {
        gameEvents.emit(GameEvent.TOUCH_CAMERA_MOVE, { move, down: false });
      }
    };
  }, [isVisible]);

  if (!isVisible) {
    return null;
  }

  const emitMove = (move: CameraMove, down: boolean) => {
    gameEvents.emit(GameEvent.TOUCH_CAMERA_MOVE, { move, down });
  };

  const handlePointerDown = (move: CameraMove) => (event: PointerEvent) => {
    event.preventDefault();
    // Keep the pointer on the button so a slip off its edge still counts as a
    // release (pointerup then fires on the capturing element).
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    emitMove(move, true);
  };

  const handlePointerEnd = (move: CameraMove) => () => {
    emitMove(move, false);
  };

  return (
    <HUDWrapper
      data-testid="mobile-dpad"
      // A tight bottom-right box (above the tower shop bar): the wrapper is a
      // camera-block area, so the surrounding field stays free for placement
      // and the pinch-zoom canvas.
      className="inset-x-auto left-auto right-3 top-auto bottom-24"
    >
      <div
        className="grid grid-cols-3 grid-rows-3 gap-1"
        role="group"
        aria-label={t("settings.controls")}
      >
        {DPAD_CELLS.map((move, index) =>
          move === null ? (
            <div key={index} />
          ) : (
            <button
              key={move}
              type="button"
              data-testid={`mobile-dpad-${move}`}
              aria-label={t(`controls.${CAMERA_MOVE_BINDINGS[move]}`)}
              disabled={shouldLockCamera}
              onPointerDown={handlePointerDown(move)}
              onPointerUp={handlePointerEnd(move)}
              onPointerCancel={handlePointerEnd(move)}
              onLostPointerCapture={handlePointerEnd(move)}
              onContextMenu={(event) => event.preventDefault()}
              className={cn(
                "flex h-11 w-11 touch-none select-none items-center justify-center rounded-none border border-border bg-card/80 text-foreground backdrop-blur-sm active:bg-primary/20 disabled:opacity-40 focus-visible:ring-1 focus-visible:ring-ring"
              )}
            >
              <Icon name={ICONS[move]} size={24} />
            </button>
          )
        )}
      </div>
    </HUDWrapper>
  );
};
