import { readFileSync } from "node:fs";

import { createHeadlessRun, type Command } from "../src/core/testing/headless";

const input = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], "utf8"))
  : {
      level: "level_1",
      difficulty: "normal",
      seed: 91,
      commands: [
        { type: "step", count: 90 },
        { type: "wave" },
        { type: "step", count: 1000 },
      ],
    };
const run = await createHeadlessRun(input);
try {
  for (const command of input.commands as Command[]) {
    if (!run.command(command))
      throw new Error(
        "Rejected " + JSON.stringify({ command, ...run.status() })
      );
  }
  const { stats, quests } = run.snapshot();
  console.log(JSON.stringify({ ...run.status(), stats, quests }, null, 2));
} finally {
  run.dispose();
}
