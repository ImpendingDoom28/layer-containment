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
    "src/game/ecs/systems/probe.ts",
    'import "../../../../../render/entities/Tower"',
  ],
  ["src/game/ecs/systems/probe.ts", 'import "../../../render/entities/Tower"'],
  ["src/game/mechanics/probe.ts", 'import "i18next"'],
  ["src/game/session/probe.ts", 'import "@/app/persistence/levelProgression"'],
  ["src/game/session/probe.ts", 'import "@/ui/kit/UICard"'],
  ["src/game/configs/probe.ts", 'export { Canvas } from "@react-three/fiber"'],
  ["src/game/ecs/probe.ts", 'export * from "@/app/stores/useGameStore"'],
  ["src/game/ecs/probe.ts", 'void import("../../app/stores/useGameStore")'],
])("rejects a prohibited dependency from %s to %s", async (filePath, code) => {
  expect(violations(await lint.lintText(code, { filePath }))).toHaveLength(1);
});

it.each([
  ["src/game/session/probe.ts", 'import "three"'],
  ["src/app/probe.ts", 'import "./stores/useGameStore"'],
  ["src/render/probe.tsx", 'import "koota/react"'],
  ["src/game/ecs/probe.test.ts", 'import "../../app/stores/useGameStore"'],
])("permits an existing dependency from %s to %s", async (filePath, code) => {
  expect(violations(await lint.lintText(code, { filePath }))).toEqual([]);
});

it("enforces the import boundaries in the production core", async () => {
  const results = await lint.lintFiles(["src/game/**/*.{ts,tsx}"]);
  expect(violations(results)).toEqual([]);
});
