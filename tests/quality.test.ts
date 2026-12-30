import { gzipSync } from "node:zlib";
import { expect, it } from "vitest";

import { findings, measure, regressions } from "../scripts/quality";

const sizes = {
  jsGzip: 1000,
  largestJsGzip: 500,
  cssGzip: 100,
  assetsRaw: 2000,
};

it("compares unused symbols by path and name even if the count is unchanged", () => {
  const unused = findings({
    files: ["src/unreachable.ts"],
    issues: [
      { file: "src\\module.ts", exports: [{ name: "unused" }] },
      { file: "package.json", dependencies: [{ name: "old" }] },
    ],
  });
  expect(
    regressions(
      { sizes, unused },
      {
        sizes,
        unused: [
          "file src/unreachable.ts",
          "dependency package.json#old",
          "export src/module.ts#previous",
        ],
      }
    )
  ).toEqual(["New unused export src/module.ts#unused"]);
});

it("counts worker and lazy chunks separately before summing compressed bytes", () => {
  const files = [
    "index.html",
    "assets/main.js",
    "assets/editor.js",
    "assets/tick.worker.js",
    "style.css",
    "font.woff2",
    "assets/model.glb",
    "main.js.map",
  ];
  const content = Buffer.from("payload");
  const gzip = gzipSync(content).length;
  expect(measure(files, () => content).sizes).toEqual({
    jsGzip: 3 * gzip,
    largestJsGzip: gzip,
    cssGzip: gzip,
    assetsRaw: 3 * content.length,
  });
  expect(() => measure(["index.html"], () => content)).toThrow(
    "Incomplete dist"
  );
});

it("allows small drift and reports growth in each independent budget", () => {
  const base = { sizes, unused: [] };
  expect(
    regressions(
      { ...base, sizes: { ...sizes, jsGzip: 1030, cssGzip: 105 } },
      base
    )
  ).toEqual([]);
  const errors = regressions(
    {
      ...base,
      sizes: {
        jsGzip: 1031,
        largestJsGzip: 516,
        cssGzip: 106,
        assetsRaw: 2101,
      },
    },
    base
  );
  expect(errors).toHaveLength(4);
  expect(errors[0]).toContain("1000 -> 1031, limit 1030");
});
