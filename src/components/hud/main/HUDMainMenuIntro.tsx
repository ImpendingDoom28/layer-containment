import {
  FC,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useReducedMotion } from "../../../core/hooks/useReducedMotion";
import {
  introFinishedSelector,
  useMainMenuIntroStore,
} from "../../../core/stores/useMainMenuIntroStore";
import { GAME_NAME } from "../../../constants/game";
import { MAIN_MENU_INTRO_FADE_MS } from "../../scenes/mainMenu/constants";
import { cn } from "../../ui/lib/twUtils";
import { UITypography } from "../../ui/UITypography";
import { HUDWrapper } from "../HUDWrapper";

type HUDMainMenuIntroProps = {
  /**
   * Fires when the exit fade completes (or immediately under reduced motion),
   * so the caller can unmount the title screen.
   */
  onExited?: () => void;
};

/**
 * The title screen shown while the game boots: the giant logo over the
 * planet backdrop with a "press any key" prompt. Any key press (or a click /
 * tap) fades the logo and the prompt out and starts the camera flight; the
 * camera reports its landing through the intro store, which gates the main
 * menu HUD.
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
    // The fade ending and the reduced-motion path can both report the exit;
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

  // The DOM text hands over to the 3D title text the moment the flight starts
  // (no DOM fade), so the exit is driven by the camera landing (`introFinished`)
  // with a buffered timeout as a safety net: if the landing never reports (busy
  // compositor, tab throttling), the title screen must still go away.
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

  const title = GAME_NAME.split(" ");

  return (
    <HUDWrapper
      className={cn(
        // Transparent: the planet scene renders through it as the backdrop.
        "items-center justify-center",
        // While fading out the overlay must not keep swallowing clicks even
        // if it lingers for a moment.
        isExiting && "pointer-events-none",
        // Once the camera has landed the title screen is gone for good.
        introFinished && "hidden"
      )}
      aria-hidden={introFinished}
      data-testid="main-menu-intro"
    >
      <div
        className={cn(
          "flex flex-col items-center gap-8 p-8",
          // The fade-in plays on mount; once the flight starts the DOM text
          // hands over to the 3D title text (which the camera flies through),
          // so the overlay's content hides instead of fading.
          !isExiting && "ui-intro-fade-in",
          isExiting && "invisible"
        )}
      >
        <div className="flex flex-col items-center gap-2">
          <UITypography
            variant="h1"
            className="text-center text-2xl font-extralight tracking-[0.35em] sm:text-5xl md:text-7xl"
          >
            {title[0]?.toUpperCase()}
          </UITypography>
          <UITypography
            variant="h1"
            className="text-center text-2xl font-extralight tracking-[0.35em] text-primary sm:text-5xl md:text-7xl"
          >
            {title[1]?.toUpperCase() ?? ""}
          </UITypography>
        </div>

        <UITypography
          variant="body"
          className="animate-pulse text-center tracking-[0.3em] text-muted-foreground uppercase"
        >
          {t("menu.pressAnyKey")}
        </UITypography>
      </div>
    </HUDWrapper>
  );
};

HUDMainMenuIntro.displayName = "HUDMainMenuIntro";
