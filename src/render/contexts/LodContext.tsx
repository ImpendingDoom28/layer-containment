import { createContext, FC, ReactNode, useContext } from "react";

/**
 * The per-scene Level-of-Detail switch. The board's 3D models render through a
 * three.js `LOD` (decimated levels, see `src/render/graphics/lod.ts`) so the renderer
 * swaps the detail by camera distance; the testing-level showcase is an
 * asset-inspection tool, though, so it keeps the full-detail model at any
 * distance by default. The provider gates the `LOD` on the scene that mounts
 * it: the game and stress scenes pass `lod`, the testing scene passes the
 * showcase's chosen mode.
 */
export type LodMode = "lod" | "none";

const LodContext = createContext<LodMode>("lod");

/**
 * Returns the scene's LOD mode. Falls back to `"lod"` when called outside a
 * `LodProvider` (tests, standalone scenes, the main menu) so the models keep
 * rendering through their LOD by default instead of throwing.
 */
export const useLodMode = (): LodMode => useContext(LodContext);

type LodProviderProps = {
  mode: LodMode;
  children: ReactNode;
};

/**
 * Gates the scene's 3D models through their LOD. Mounted once per `<Canvas>`
 * by the page that owns the scene; the value is a plain string, so consumers
 * never re-render on it.
 */
export const LodProvider: FC<LodProviderProps> = ({ mode, children }) => (
  <LodContext.Provider value={mode}>{children}</LodContext.Provider>
);
