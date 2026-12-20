import { FC, useEffect, useState } from "react";
import { cn, twTranslateXPercentFromViewportWidth } from "../../ui/lib/twUtils";
import {
  UI_BLUR_COLLAPSE_DURATION_MS,
  UI_BLUR_EXPAND_DURATION_MS,
} from "../../../constants/uiPanelAnimation";

type BlurBackdropProps = {
  isMenu: boolean;
  blurDimensions: { width: string; height: string };
  menuRef: React.RefObject<HTMLDivElement | null>;
  hasInteracted: boolean;
  fading?: boolean;
  onFaded?: () => void;
};

export const BlurBackdrop: FC<BlurBackdropProps> = ({
  isMenu,
  blurDimensions,
  menuRef,
  hasInteracted,
  fading = false,
  onFaded,
}) => {
  const [viewportWidthPx, setViewportWidthPx] = useState(0);
  const [blurTranslateReferenceWidthPx, setBlurTranslateReferenceWidthPx] =
    useState(0);

  useEffect(() => {
    // The menu's dimensions are measured by the `useBlurBackdrop` hook (its
    // callback ref + ResizeObserver); this component only tracks the viewport
    // width that drives the blur layer's translate reference.
    const onResize = () => {
      setViewportWidthPx(window.innerWidth);
      const menu = menuRef.current;
      if (menu) setBlurTranslateReferenceWidthPx(menu.clientHeight);
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [menuRef]);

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
