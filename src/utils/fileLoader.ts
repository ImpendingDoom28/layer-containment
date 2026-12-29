// Configs are plain static JSON served next to the app shell, so a
// root-absolute fetch works from the dev server, any static sub-path, and
// the packaged desktop app (which serves the built files from a local loopback
// http origin — see electron/main.ts).
export const loadFile = async (path: string, query = "") => {
  try {
    // The query goes after the .json extension so the full URL is the exact
    // cache key (e.g. /configs/levels/level_main.json?v=1).
    const response = await fetch(`${path}.json${query}`);
    if (!response.ok) {
      throw new Error(`Failed to load file: ${response.statusText}`);
    }
    return await response.json();
  } catch (error) {
    console.warn(
      `Failed to load file: ${error instanceof Error ? error.message : String(error)}`
    );
    return null;
  }
};
