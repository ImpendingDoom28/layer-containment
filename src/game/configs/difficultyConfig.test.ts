import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";

import { loadFile } from "../../shared/fileLoader";

vi.mock("../../shared/fileLoader", () => ({ loadFile: vi.fn() }));
afterEach(() => vi.resetAllMocks());

it("deduplicates difficulty loads, clears failures and retries", async () => {
  vi.resetModules();
  const { loadDifficultyConfig } = await import("./difficultyConfig");
  const config = JSON.parse(
    readFileSync("public/configs/difficulty.json", "utf8")
  );
  vi.mocked(loadFile).mockResolvedValueOnce(null).mockResolvedValueOnce(config);
  const first = loadDifficultyConfig();
  expect(loadDifficultyConfig()).toBe(first);
  await expect(first).rejects.toThrow("Failed to load difficulty");
  await expect(loadDifficultyConfig()).resolves.toEqual(config);
  expect(loadFile).toHaveBeenCalledTimes(2);
});
