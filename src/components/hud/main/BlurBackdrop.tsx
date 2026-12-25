import { FC, useEffect, useMemo, useState } from "react";
import { cn, twTranslateXPercentFromViewportWidth } from "../../ui/lib/twUtils";
import {
  UI_BLUR_COLLAPSE_DURATION_MS,
  UI_BLUR_EXPAND_DURATION_MS,
} from "../../../constants/uiPanelAnimation";

type BlurBackdropProps = {
  isMenu: boolean;
  blurDimensions: { width: string; height: string };
  hasInteracted: boolean;
  fading?: boolean;
  onFaded?: () => void;
};

export const BlurBackdrop: FC<BlurBackdropProps> = ({
  isMenu,
  blurDimensions,
  hasInteracted,
  fading = false,
  onFaded,
}) => {
  const [viewportWidthPx, setViewportWidthPx] = useState(0);

  useEffect(() => {
    // The menu's dimensions are measured by the `useBlurBackdrop` hook (its
    // callback ref + ResizeObserver); this component only tracks the viewport
    // width that drives the blur layer's translate.
    const onResize = () => {
      setViewportWidthPx(window.innerWidth);
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleTransitionEnd = (
    event: React.TransitionEvent<HTMLDivElement>
  ) => {
    if (
      event.target === event.currentTarget &&
      event.propertyName === "opacity"
    ) {
      onFaded?.();
    }
  };

  // The translate reference is the menu's measured width (the same value the
  // `useBlurBackdrop` ResizeObserver keeps in `blurDimensions`), so the two
  // can never diverge: a window resize that changes the menu's height updates
  // both together.
  const blurTranslateReferenceWidthPx = useMemo(() => {
    const parsed = parseFloat(blurDimensions.width);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }, [blurDimensions.width]);

  const blurTwTranslateX = (() => {
    if (isMenu && viewportWidthPx > 0 && blurTranslateReferenceWidthPx > 0) {
      return twTranslateXPercentFromViewportWidth(
        viewportWidthPx,
        blurTranslateReferenceWidthPx,
        -100
      );
    }
    return "-50%";
  })();

  return (
    <div
      className={cn(
        "absolute inset-0 z-(--z-overlay)",
        fading && "transition-opacity",
        hasInteracted && !fading ? "opacity-100" : "opacity-0"
      )}
      style={
        fading
          ? { transitionDuration: `${UI_BLUR_COLLAPSE_DURATION_MS}ms` }
          : undefined
      }
      onTransitionEnd={handleTransitionEnd}
    >
      <div
        className="absolute top-0 left-0 bg-gradient-to-r from-black/75 to-transparent h-dvh"
        style={{
          width: isMenu ? blurDimensions.height : "100vw",
        }}
      />
      <div
        className={cn(
          "absolute transition-all ease-in-out -rotate-90 translate-x-0 -translate-y-1/2 top-1/2 left-1/2 -z-10 will-change-transform",
          isMenu ? "backdrop-blur-sm" : "backdrop-blur-xl"
        )}
        style={{
          transitionDuration: `${
            isMenu ? UI_BLUR_COLLAPSE_DURATION_MS : UI_BLUR_EXPAND_DURATION_MS
          }ms`,
          mask: isMenu ? "linear-gradient(black, black, transparent)" : "none",
          width: blurDimensions.width,
          height: "100vw",
          // @ts-expect-error tailwind variable
          "--tw-translate-x": blurTwTranslateX,
        }}
      />
    </div>
  );
};
