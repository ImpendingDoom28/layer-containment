import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The e2e job is split across matrix shards that each run `--shard i/N` with
// `--reporter blob`; a separate job merges the blobs into one HTML report. The
// assertions read the workflow's *executable* lines, not raw text.
const workflowPath = path.resolve(
  import.meta.dirname,
  "../.github/workflows/ci.yml"
);
const source = readFileSync(workflowPath, "utf8");

describe.each(["\n", "\r\n"])("workflow with %j line endings", (lineEnding) => {
  const workflow = source.replace(/\r?\n/g, lineEnding);

  // Collects the executable commands and the shard matrix without a YAML parser.
  const runCommands = workflow
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*run:\s*(\S.*)$/)?.[1])
    .filter((cmd): cmd is string => cmd !== undefined);

  const shardLine = workflow.match(/^\s*shard:\s*\[([^\]]*)\]/m)?.[1];
  const shardMatrix = shardLine
    ? shardLine.split(",").map((entry) => Number(entry.trim()))
    : [];

  // The e2e job sets `PWTEST_SHARD_WEIGHTS` so Playwright slices the spec list
  // by measured duration instead of raw test count. One weight per shard.
  const shardWeights = workflow.match(
    /^\s*PWTEST_SHARD_WEIGHTS:\s*"([^"]*)"/m
  )?.[1];

  describe("e2e sharding workflow", () => {
    it("defines a contiguous 1..N shard matrix", () => {
      // The shard matrix must be exactly 1..N.
      expect(shardMatrix.length).toBeGreaterThan(0);
      expect(shardMatrix).toEqual(shardMatrix.map((_, i) => i + 1));
    });

    it("runs each shard with --shard i/N whose N matches the matrix size", () => {
      const shardRun = runCommands.find((cmd) => cmd.includes("--shard"));
      // A shard step must run --shard.
      expect(shardRun).toBeDefined();
      const denominator = Number(
        shardRun!.match(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)/)?.[1]
      );
      expect(denominator).toBe(shardMatrix.length);
      expect(shardRun).toMatch(/--reporter blob/);
    });

    it("sets one shard weight per matrix shard", () => {
      // PWTEST_SHARD_WEIGHTS must be present with exactly one weight per shard,
      // or Playwright throws ("number of weights must match the shard total").
      expect(shardWeights).toBeDefined();
      const weights = shardWeights!.split(":").map((w) => Number(w.trim()));
      expect(weights).toHaveLength(shardMatrix.length);
      expect(weights.every((w) => Number.isFinite(w) && w > 0)).toBe(true);
    });

    it("uploads the shard blob reports and merges them into one HTML report", () => {
      // A shard must upload its blob report; the report job must merge into HTML.
      expect(workflow).toMatch(/playwright-report-shard-/);
      expect(
        runCommands.find((cmd) => cmd.includes("merge-reports"))
      ).toBeDefined();
      expect(runCommands.find((cmd) => cmd.includes("merge-reports"))).toMatch(
        /playwright merge-reports --reporter html/
      );
    });
  });
});
