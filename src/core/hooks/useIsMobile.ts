import { useEffect, useState } from "react";

/** Matches the Tailwind `md` breakpoint (768px). */
const MOBILE_QUERY = "(max-width: 767px)";

// A landscape touch phone reports a wide viewport, so the width query alone
// would flip it to the desktop layout; the short side stays mobile.
const LANDSCAPE_TOUCH_QUERY =
  "(orientation: landscape) and (max-height: 479px) and (pointer: coarse)";

const MOBILE_QUERIES = [MOBILE_QUERY, LANDSCAPE_TOUCH_QUERY];

export const useIsMobile = (): boolean => {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" &&
    MOBILE_QUERIES.some((query) => window.matchMedia(query).matches)
  );

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const queries = MOBILE_QUERIES.map((query) => window.matchMedia(query));
    const onChange = () => setIsMobile(queries.some((item) => item.matches));
    onChange();
    queries.forEach((item) => item.addEventListener("change", onChange));
    return () =>
      queries.forEach((item) => item.removeEventListener("change", onChange));
  }, []);

  return isMobile;
};
