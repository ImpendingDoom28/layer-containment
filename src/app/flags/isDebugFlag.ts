/**
 * The `?m=debug` URL flag: read once at boot from the location hash/search, so
 * it works in both the browser router and the Electron app's loopback origin.
 */
const readDebugFlag = (): boolean => {
  try {
    if (typeof window === "undefined") return false;
    // The packaged app routes via the hash, so the flag can sit in either.
    const flags = new URLSearchParams(window.location.search);
    return (
      flags.get("m") === "debug" ||
      window.location.hash.includes("m=debug")
    );
  } catch {
    return false;
  }
};

export const isDebugFlag = readDebugFlag();
