import { useState, useRef, useCallback, useEffect } from "react";

export const useBlurBackdrop = () => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [blurDimensions, setBlurDimensions] = useState({
    width: `${menuRef.current?.clientHeight}px`,
    height: `${menuRef.current?.clientWidth}px`,
  });

  const measure = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) return;
    setBlurDimensions({
      width: `${menu.clientHeight}px`,
      height: `${menu.clientWidth}px`,
    });
  }, []);

  // The menu element is not attached when the backdrop's measurement effect
  // runs (it renders after the backdrop in the fragment, and under the intro
  // its ref is null until the flight lands), so a one-shot measure reads 0×0
  // and the backdrop stays invisible. The callback ref below measures the
  // element the moment it attaches, and the ResizeObserver keeps the
  // dimensions in sync with later reflows (the menu's own layout, the panel's
  // slide-in).
  const observerRef = useRef<ResizeObserver | null>(null);
  const handleMenuRef = useCallback(
    (element: HTMLDivElement | null) => {
      observerRef.current?.disconnect();
      observerRef.current = null;
      menuRef.current = element;
      if (!element) return;
      measure();
      if (typeof ResizeObserver !== "undefined") {
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        observerRef.current = observer;
      }
    },
    [measure]
  );
  useEffect(
    () => () => {
      observerRef.current?.disconnect();
      observerRef.current = null;
    },
    []
  );

  return { menuRef, handleMenuRef, blurDimensions };
};
