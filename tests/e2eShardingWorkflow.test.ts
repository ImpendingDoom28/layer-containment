import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The e2e job is split across matrix shards that each run `--shard i/N` with
// `--reporter blob`, and a separate job merges the blobs with
// `playwright merge-reports --reporter html`. The HTML reporter inlines a
// single run's results into its own index.html, so the shards MUST emit blob
// reports and the merge job MUST re-render HTML from them — a workflow edit
// that drops either silently produces a report showing only one shard.
//
// These assertions read the workflow's *executable* lines (the `run:` commands
// and the `shard:` matrix entry) rather than regex-scanning the raw text, so a
// comment that merely mentions `--reporter blob` cannot satisfy them. The
// shard count and the `--shard i/N` denominator are checked together, so a
// matrix that lost a shard while the command still says `/N` (incomplete
// coverage) fails instead of passing.
const workflowPath = path.resolve(
  import.meta.dirname,
  "../.github/workflows/ci.yml"
);
const workflow = readFileSync(workflowPath, "utf8");

// `run:` and `shard:` are YAML keys, so their lines start with the key after
// optional indentation; comment lines start with `#` and never match. This
// collects the executable commands and the shard matrix without a YAML parser.
const runCommands = workflow
  .split("\n")
  .map((line) => line.match(/^\s*run:\s*(\S.*)$/)?.[1])
  .filter((cmd): cmd is string => cmd !== undefined);

const shardLine = workflow.match(/^\s*shard:\s*\[([^\]]*)\]/m)?.[1];
const shardMatrix = shardLine
  ? shardLine.split(",").map((entry) => Number(entry.trim()))
  : [];

describe("e2e sharding workflow", () => {
  it("defines a contiguous 1..N shard matrix", () => {
    // The shard matrix must be exactly 1..N with no gaps or duplicates.
    expect(shardMatrix.length).toBeGreaterThan(0);
    expect(shardMatrix).toEqual(shardMatrix.map((_, i) => i + 1));
  });

  it("runs each shard with --shard i/N whose N matches the matrix size", () => {
    const shardRun = runCommands.find((cmd) => cmd.includes("--shard"));
    // A shard step must run --shard.
    expect(shardRun).toBeDefined();
    const denominator = Number(shardRun!.match(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)/)?.[1]);
    expect(denominator).toBe(shardMatrix.length);
    expect(shardRun).toMatch(/--reporter blob/);
  });

  it("uploads the shard blob reports and merges them into one HTML report", () => {
    // A shard must upload its blob report, and the report job must merge the
    // blob reports into HTML.
    expect(workflow).toMatch(/playwright-report-shard-/);
    expect(
      runCommands.find((cmd) => cmd.includes("merge-reports"))
    ).toBeDefined();
    expect(runCommands.find((cmd) => cmd.includes("merge-reports"))).toMatch(
      /playwright merge-reports --reporter html/
    );
  });
});
