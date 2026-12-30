import { FC, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { GAME_NAME } from "../../../game/constants/game";
import { useReducedMotion } from "../../../app/hooks/useReducedMotion";
import {
  introFinishedSelector,
  useMainMenuIntroStore,
} from "../../../app/stores/useMainMenuIntroStore";
import { MAIN_MENU_INTRO_FADE_MS } from "../../../render/scenes/mainMenu/constants";
import { HUDWrapper } from "../HUDWrapper";

type HUDMainMenuIntroProps = {
  /**
   * Fires once the title screen is done (the camera landed, or reduced motion
   * snapped the intro), so the caller can unmount it.
   */
  onExited?: () => void;
};

/**
 * The title screen's DOM half: an invisible overlay that owns the global
 * key/click/tap dismissal and the `main-menu-intro` test id the e2e flows
 * wait on. The title text itself is real 3D geometry inside the canvas (see
 * `PlanetTitleText`), shown from the first frame and flown through by the
 * intro camera — so this overlay renders no text of its own. Any key press
 * (or click / tap) starts the camera flight; the camera reports its landing
 * through the intro store, which gates the main menu HUD.
 */
export const HUDMainMenuIntro: FC<HUDMainMenuIntroProps> = ({
  onExited,
}) => {
  const { t } = useTranslation();
  const reducedMotion = useReducedMotion();
  const introFinished = useMainMenuIntroStore(introFinishedSelector);
  const startIntroFlight = useMainMenuIntroStore(
    (state) => state.startIntroFlight
  );
  const [isExiting, setIsExiting] = useState(false);
  const isExitingRef = useRef(false);
  const hasExitedRef = useRef(false);
  const exitTimeoutRef = useRef<number | null>(null);

  const onExitedRef = useRef(onExited);
  useEffect(() => {
    onExitedRef.current = onExited;
  }, [onExited]);

  const notifyExited = useCallback(() => {
    // The landing and the reduced-motion path can both report the exit;
    // only the first one counts.
    if (hasExitedRef.current) return;
    hasExitedRef.current = true;
    onExitedRef.current?.();
  }, []);

  // Any key / click / tap dismisses the title screen and kicks off the camera
  // flight. The listener is global so a press anywhere on the page counts.
  // A layout effect, not a regular effect: the element is visible to observers
  // (a11y tools, automation) as soon as it is committed, and a key press in
  // between the commit and the effect would otherwise be swallowed.
  useLayoutEffect(() => {
    const onDismiss = () => {
      if (isExitingRef.current) return;
      isExitingRef.current = true;
      setIsExiting(true);
      // Kick off the camera flight from the title pose.
      startIntroFlight();
    };

    globalThis.addEventListener("keydown", onDismiss);
    globalThis.addEventListener("mousedown", onDismiss);
    globalThis.addEventListener("touchstart", onDismiss);

    return () => {
      globalThis.removeEventListener("keydown", onDismiss);
      globalThis.removeEventListener("mousedown", onDismiss);
      globalThis.removeEventListener("touchstart", onDismiss);
    };
  }, [startIntroFlight]);

  // The exit is driven by the camera landing (`introFinished`) with a buffered
  // timeout as a safety net: if the landing never reports (busy compositor,
  // tab throttling), the title screen must still go away.
  useEffect(() => {
    if (!isExiting) return;
    if (reducedMotion) {
      notifyExited();
      return;
    }
    exitTimeoutRef.current = window.setTimeout(
      notifyExited,
      MAIN_MENU_INTRO_FADE_MS + 250
    );
    return () => {
      if (exitTimeoutRef.current !== null) {
        clearTimeout(exitTimeoutRef.current);
      }
    };
  }, [isExiting, reducedMotion, notifyExited]);

  // Under reduced motion the camera has already snapped to the orbit pose and
  // the intro is finished without any input (see MainMenuCamera), so this
  // overlay must not linger waiting for a dismiss that will never come.
  useEffect(() => {
    if (introFinished) {
      notifyExited();
    }
  }, [introFinished, notifyExited]);

  return (
    <HUDWrapper
      // The 3D title text carries the visuals; the overlay is only an invisible
      // input catcher, so it stays fully transparent and never swallows the
      // scene's pointer events. The title and the start instruction exist only
      // in the canvas texture, so they are mirrored here as visually hidden
      // text for screen readers (the overlay is no longer `aria-hidden`).
      className="pointer-events-none items-center justify-center"
      data-testid="main-menu-intro"
    >
      <h1 className="sr-only">{GAME_NAME}</h1>
      <p className="sr-only">{t("menu.pressAnyKey")}</p>
    </HUDWrapper>
  );
};

HUDMainMenuIntro.displayName = "HUDMainMenuIntro";