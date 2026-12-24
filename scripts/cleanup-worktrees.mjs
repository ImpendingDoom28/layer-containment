#!/usr/bin/env node
/**
 * Worktree cleanup script — removes stale git worktrees.
 *
 * This helps keep the repository clean by removing worktrees that are
 * no longer needed. It operates on the main checkout's worktree list,
 * so it works from anywhere in the repo.
 *
 * Usage:
 *   npm run cleanup:worktrees
 *   node scripts/cleanup-worktrees.mjs
 *   node scripts/cleanup-worktrees.mjs --dry-run  # Show what would be removed
 */

import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

const DRY_RUN = process.argv.includes("--dry-run");

// Find the main checkout root (the repo root, not a worktree).
// `git rev-parse --show-toplevel` returns the worktree path when run inside
// a worktree, so we walk up to the common git dir instead.
let ROOT;
try {
  const gitDir = execSync("git rev-parse --git-common-dir", { encoding: "utf-8" }).trim();
  // git-common-dir is relative to the current dir; resolve it to absolute
  ROOT = path.resolve(path.dirname(gitDir));
} catch {
  console.error("Not in a git repository");
  process.exit(1);
}

const WORKTREES_DIR = path.join(ROOT, ".agents", "worktrees");

console.log("Cleaning up stale worktrees...\n");
console.log(`Repo root: ${ROOT}`);
console.log(`Worktrees dir: ${WORKTREES_DIR}\n`);

// Check if worktrees directory exists
if (!existsSync(WORKTREES_DIR)) {
  console.log("No worktrees directory found — nothing to clean");
  process.exit(0);
}

// List worktrees
let worktrees;
try {
  const output = execSync("git worktree list --porcelain", {
    cwd: ROOT,
    encoding: "utf-8",
  });
  worktrees = output
    .split("\n\n")
    .filter((block) => block.trim())
    .map((block) => {
      const lines = block.split("\n");
      const worktree = {};
      for (const line of lines) {
        const [key, value] = line.split(" ");
        if (key === "worktree") worktree.path = value;
        if (key === "branch") worktree.branch = value;
      }
      return worktree;
    });
} catch (error) {
  console.error(`Failed to list worktrees: ${error.message}`);
  process.exit(1);
}

// Filter to only .agents/worktrees/ (exclude the main checkout and external worktrees)
const localWorktrees = worktrees.filter(
  (wt) => wt.path?.startsWith(WORKTREES_DIR) && wt.path !== ROOT
);

if (localWorktrees.length === 0) {
  console.log("No local worktrees found — nothing to clean");
  process.exit(0);
}

console.log(`Found ${localWorktrees.length} worktree(s) in .agents/worktrees/\n`);

// Check each worktree
const toRemove = [];
for (const wt of localWorktrees) {
  if (!wt.path) continue;

  // Check if the directory exists
  if (!existsSync(wt.path)) {
    console.log(`  ${path.basename(wt.path)} — directory missing (will prune)`);
    toRemove.push(wt.path);
    continue;
  }

  // Check if it's a stale branch (not merged to master)
  const branchName = wt.branch?.replace("refs/heads/", "");
  if (!branchName) {
    console.log(`  ${path.basename(wt.path)} — no branch (detached?), skipping`);
    continue;
  }

  try {
    const merged = execSync(`git branch --merged master`, {
      cwd: ROOT,
      encoding: "utf-8",
    });
    const mergedBranches = merged.split("\n").map((b) => b.trim().replace(/^\*?\s*/, ""));
    if (mergedBranches.includes(branchName)) {
      console.log(`  ${path.basename(wt.path)} — branch is merged, safe to remove`);
      toRemove.push(wt.path);
    } else {
      console.log(`  ${path.basename(wt.path)} — branch not merged, skipping`);
    }
  } catch {
    // If the check fails, skip it
    console.log(`  ${path.basename(wt.path)} — could not determine merge status, skipping`);
  }
}

if (toRemove.length === 0) {
  console.log("\nNo worktrees to remove");
  process.exit(0);
}

console.log(`\nRemoving ${toRemove.length} worktree(s)...`);

if (DRY_RUN) {
  console.log("\nDRY RUN — would remove:");
  for (const wt of toRemove) {
    console.log(`  - ${path.basename(wt)}`);
  }
  console.log("\nRun without --dry-run to actually remove them");
  process.exit(0);
}

for (const wt of toRemove) {
  try {
    execSync(`git worktree remove "${wt}" --force`, {
      cwd: ROOT,
      encoding: "utf-8",
    });
    console.log(`Removed ${path.basename(wt)}`);
  } catch (error) {
    console.error(`Failed to remove ${wt}: ${error.message}`);
  }
}

// Prune any remaining stale references
try {
  execSync("git worktree prune", { cwd: ROOT, encoding: "utf-8" });
  console.log("Pruned stale worktree references");
} catch {
  // Ignore
}

console.log("\nCleanup complete");