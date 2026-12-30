import { expect, it, vi } from "vitest";

import {
  getGlowTexture,
  getFlashTexture,
  getRegenGlowTexture,
} from "./glowTextures";

it("shares impact maps and preserves the separate flash and regeneration profiles", () => {
  expect(getGlowTexture()).toBeNull();
  const addColorStop = vi.fn();
  const getContext = () => ({
    createRadialGradient: () => ({ addColorStop }),
    fillRect: vi.fn(),
  });
  vi.stubGlobal("document", { createElement: () => ({ getContext }) });
  try {
    expect(getGlowTexture()).toBe(getGlowTexture());
    expect(
      new Set([getFlashTexture(), getGlowTexture(), getRegenGlowTexture()]).size
    ).toBe(3);
    expect(addColorStop.mock.calls.map(([stop]) => stop)).toEqual([
      0, 0.3, 0.7, 1, 0, 0.25, 0.6, 1, 0, 0.35, 0.7, 1,
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
