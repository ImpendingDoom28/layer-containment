import { ESLint } from "eslint";
import { expect, it } from "vitest";

const lint = new ESLint();
const boundaryRules = ["no-restricted-imports", "no-restricted-syntax"];

const violations = (results: Awaited<ReturnType<ESLint["lintFiles"]>>) =>
  results.flatMap(({ filePath, messages }) =>
    messages.flatMap(({ ruleId, line, message }) =>
      ruleId && boundaryRules.includes(ruleId)
        ? [`${filePath}:${line} ${message}`]
        : []
    )
  );

it.each([
  [
    "src/core/ecs/systems/probe.ts",
    'import "../../../../../components/entities/Tower"',
  ],
  [
    "src/core/ecs/systems/probe.ts",
    'import "../../../components/entities/Tower"',
  ],
  ["src/core/session/probe.ts", 'import "@/ui/UICard"'],
  ["src/core/configs/probe.ts", 'export { Canvas } from "@react-three/fiber"'],
  ["src/core/ecs/probe.ts", 'export * from "@/core/stores/useGameStore"'],
  ["src/core/ecs/probe.ts", 'void import("../stores/useGameStore")'],
])("rejects a prohibited dependency from %s to %s", async (filePath, code) => {
  expect(violations(await lint.lintText(code, { filePath }))).toHaveLength(1);
});

it.each([
  ["src/core/session/probe.ts", 'import "three"'],
  ["src/core/session/probe.ts", 'import "../stores/useGameStore"'],
  ["src/components/probe.tsx", 'import "koota/react"'],
  ["src/core/ecs/probe.test.ts", 'import "../stores/useGameStore"'],
])("permits an existing dependency from %s to %s", async (filePath, code) => {
  expect(violations(await lint.lintText(code, { filePath }))).toEqual([]);
});

it("enforces the import boundaries in the production core", async () => {
  const results = await lint.lintFiles([
    "src/core/ecs/**/*.{ts,tsx}",
    "src/core/session/**/*.{ts,tsx}",
    "src/core/configs/**/*.{ts,tsx}",
  ]);
  expect(violations(results)).toEqual([]);
});
