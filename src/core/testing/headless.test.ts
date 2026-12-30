import { expect, it, vi } from "vitest";

import { gameEvents } from "../../utils/eventEmitter";
import { createHeadlessRun } from "./headless";
import { makeLevel } from "./level";

const options = { level: "level_1", difficulty: "normal", seed: 91 } as const;

it("replays seeded actions without a browser, including purchases and the upgrade gate", async () => {
  const run = await createHeadlessRun(options);
  const emit = vi.spyOn(gameEvents, "emit");
  try {
    expect(run.command({ type: "wave" })).toBe(false);
    expect(run.command({ type: "place", tower: "basic", x: 0, z: 0 })).toBe(
      true
    );
    expect(run.status().balance).toBe(100);
    const id = run.snapshot().towers[0].id;
    expect(run.command({ type: "sell", id })).toBe(true);
    expect(run.status().balance).toBe(150);
    run.advanceUntil((state) => state.ready, 100);
    expect(run.command({ type: "wave" })).toBe(true);
    const { choices } = run.advanceUntil(
      (state) => !!state.choices.length,
      1800
    );
    expect(run.command({ type: "wave" })).toBe(false);
    expect(run.command({ type: "pick", upgrade: choices[0] })).toBe(true);
    run.step(2);
    const after = run.snapshot();
    const commands = run.commands();
    await run.restart();
    for (const input of commands) run.command(input);
    expect(run.snapshot()).toEqual(after);
    expect(emit).not.toHaveBeenCalled();
  } finally {
    emit.mockRestore();
    run.dispose();
  }
});

it("isolates concurrent worlds, in-flight debits, disposal and fixture loads", async () => {
  const [a, b] = await Promise.all([
    createHeadlessRun(options),
    createHeadlessRun({ ...options, fixture: makeLevel(), difficulty: "easy" }),
  ]);
  try {
    a.command({ type: "place", tower: "basic", x: 0, z: 0 });
    await a.restart();
    expect(a.status().balance).toBe(150);
    a.dispose();
    expect(() => a.step()).toThrow(/disposed/i);
    expect(b.status()).toMatchObject({ balance: 133, steps: 0 });
    expect(() => b.advanceUntil((s) => s.ready, 5)).toThrow(
      /level_1.*seed.*91.*steps.*5.*pending/
    );
    expect(() => b.step(Infinity)).toThrow(RangeError);
    b.step();
    expect(b.status().steps).toBe(6);
  } finally {
    a.dispose();
    b.dispose();
  }
});

it("reproduces a wave offer with the same seed and varies it across seeds", async () => {
  const offer = async (seed: number) => {
    const run = await createHeadlessRun({
      ...options,
      seed,
      fixture: {
        ...makeLevel(),
        waveConfigs: [...makeLevel().waveConfigs, ...makeLevel().waveConfigs],
      },
    });
    try {
      run.advanceUntil((s) => s.ready, 100);
      run.command({ type: "wave" });
      return run.advanceUntil((s) => s.choices.length > 0, 500).choices;
    } finally {
      run.dispose();
    }
  };
  expect(await offer(0)).toEqual(await offer(0));
  expect(
    new Set(
      await Promise.all(
        [0, 1, 2].map(async (seed) => (await offer(seed)).join())
      )
    ).size
  ).toBeGreaterThan(1);
});
