import { FC } from "react";

import type { GameStatus } from "../../core/types/game";
import { useReducedMotion } from "../../core/hooks/useReducedMotion";
import { cn } from "../ui/lib/twUtils";

type HUDPauseOverlayProps = {
  gameStatus: GameStatus;
};

/**
 * "Held photograph" treatment for a paused game. The overlay uses z-55 only
 * while paused and drops to z-40 otherwise, so it never covers the game menu.
 */
const PAUSE_BACKDROP_FILTER = "brightness(0.9) saturate(0.86)";
const PAUSE_VIGNETTE =
  "radial-gradient(ellipse at center, transparent 62%, rgb(2 6 17 / 0.45) 100%)";

export const HUDPauseOverlay: FC<HUDPauseOverlayProps> = ({ gameStatus }) => {
  const reducedMotion = useReducedMotion();
  const active = gameStatus === "paused";

  return (
    <div
      data-testid="pause-overlay"
      className={cn(
        "pointer-events-none absolute inset-0 overflow-hidden",
        active ? "z-55" : "z-40",
        !reducedMotion && "transition-opacity duration-300",
        active ? "opacity-100" : "opacity-0"
      )}
      style={{
        backdropFilter: PAUSE_BACKDROP_FILTER,
        WebkitBackdropFilter: PAUSE_BACKDROP_FILTER,
        background: PAUSE_VIGNETTE,
      }}
    />
  );
};
