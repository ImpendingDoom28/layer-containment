import { gzipSync } from "node:zlib";

type Finding = { name: string };
type Report = {
  files: string[];
  issues: { file: string; exports?: Finding[]; dependencies?: Finding[] }[];
};

// Lines and columns shift on unrelated edits. Compare by symbol and file.
export const findings = (report: Report) =>
  [
    ...report.files.map((file) => "file " + file),
    ...report.issues.flatMap(({ file, exports = [], dependencies = [] }) => [
      ...exports.map(({ name }) => `export ${file}#${name}`),
      ...dependencies.map(({ name }) => `dependency ${file}#${name}`),
    ]),
  ]
    .map((value) => value.replaceAll("\\", "/"))
    .sort();

export const measure = (files: string[], read: (path: string) => Buffer) => {
  const sizes = { jsGzip: 0, largestJsGzip: 0, cssGzip: 0, assetsRaw: 0 };
  const chunks: { file: string; bytes: number }[] = [];
  for (const file of files) {
    const content = read(file);
    if (file.endsWith(".js")) {
      const bytes = gzipSync(content).length;
      sizes.jsGzip += bytes;
      sizes.largestJsGzip = Math.max(sizes.largestJsGzip, bytes);
      chunks.push({ file, bytes });
    } else if (file.endsWith(".css")) {
      sizes.cssGzip += gzipSync(content).length;
    } else if (!file.endsWith(".map")) {
      sizes.assetsRaw += content.length;
    }
  }
  if (!sizes.jsGzip || !sizes.cssGzip || !files.includes("index.html"))
    throw new Error("Incomplete dist. Run npm run build before checking size.");
  return { sizes, chunks: chunks.sort((a, b) => b.bytes - a.bytes) };
};

type Sizes = ReturnType<typeof measure>["sizes"];
type Baseline = { unused: string[]; sizes: Sizes };

export const regressions = (current: Baseline, baseline: Baseline) => {
  const errors = current.unused
    .filter((name) => !baseline.unused.includes(name))
    .map((name) => "New unused " + name);
  for (const key of Object.keys(current.sizes) as (keyof Sizes)[]) {
    const previous = baseline.sizes[key];
    const limit = Math.ceil(
      previous * (key === "cssGzip" || key === "assetsRaw" ? 1.05 : 1.03)
    );
    const bytes = current.sizes[key];
    if (bytes > limit)
      errors.push(
        `${key} grew by ${bytes - previous} bytes (${previous} -> ${bytes}, limit ${limit})`
      );
  }
  return errors;
};
