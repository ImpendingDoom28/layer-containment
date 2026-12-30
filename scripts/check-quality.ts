import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { findings, measure, regressions } from "./quality";

const baselinePath = "scripts/quality-baseline.json";
const files = readdirSync("dist", { recursive: true }).filter((file) =>
  statSync(join("dist", file)).isFile()
);
const { sizes, chunks } = measure(files, (file) =>
  readFileSync(join("dist", file))
);
const report = execFileSync(
  process.execPath,
  [
    "node_modules/knip/bin/knip.js",
    "--include",
    "files,exports,dependencies",
    "--reporter",
    "json",
    "--no-progress",
    "--no-exit-code",
  ],
  { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }
);
const current = { unused: findings(JSON.parse(report)), sizes };
console.table(chunks);
console.log("Production bytes", sizes);
console.log("Knip findings:", current.unused.length);
if (process.argv.includes("--update")) {
  writeFileSync(baselinePath, JSON.stringify(current, null, 2) + "\n");
  console.log("Review the changes to", baselinePath);
} else {
  const errors = regressions(
    current,
    JSON.parse(readFileSync(baselinePath, "utf8"))
  );
  if (errors.length) {
    console.error(errors.join("\n"));
    console.error(
      "Remove unused code or verify its entry in knip.json. Review chunk and asset growth before updating the baseline."
    );
    process.exitCode = 1;
  }
}
