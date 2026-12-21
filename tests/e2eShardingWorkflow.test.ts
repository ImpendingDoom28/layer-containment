import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// The e2e job is split across matrix shards that each run `--shard i/N` with
// `--reporter blob`, and a separate job merges the blobs with
// `playwright merge-reports --reporter html`. The HTML reporter inlines a
// single run's results into its own index.html, so the shards MUST emit blob
// reports and the merge job MUST re-render HTML from them — a workflow edit
// that drops either silently produces a report showing only one shard. This
// asserts the wiring so a regression fails unit tests, not a review.
const workflowPath = path.resolve(
  import.meta.dirname,
  "../.github/workflows/ci.yml"
);
const workflow = readFileSync(workflowPath, "utf8");

describe("e2e sharding workflow", () => {
  it("splits the e2e job across a shard matrix", () => {
    expect(workflow).toMatch(/matrix:\s*\n\s*shard: \[\d+(?:, \d+)+\]/);
  });

  it("runs each shard with --shard and the blob reporter", () => {
    expect(workflow).toMatch(/--shard \$\{\{ matrix\.shard \}\}\/\d+/);
    expect(workflow).toMatch(/--reporter blob/);
  });

  it("uploads the shard blob reports and merges them into one HTML report", () => {
    expect(workflow).toMatch(/playwright-report-shard-/);
    expect(workflow).toMatch(
      /playwright merge-reports --reporter html\s+\S+/
    );
  });
});
