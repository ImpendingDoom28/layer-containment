import { useThree } from "@react-three/fiber";
import ReactThreeTestRenderer from "@react-three/test-renderer";
import { useLayoutEffect } from "react";
import { describe, expect, it, vi } from "vitest";

import { ShaderReadyGate } from "./ShaderReadyGate";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const advanceUntilReady = async (
  renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
) => {
  await ReactThreeTestRenderer.act(async () => {
    await renderer.advanceFrames(5, 1);
    await new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  });
};

describe("ShaderReadyGate", () => {
  it.each([false, true])(
    "uses the compile path supported by the renderer (parallel extension %s)",
    async (hasParallelCompile) => {
      const onReadyChange = vi.fn();
      const compile = vi.fn();
      const compileAsync = vi.fn().mockResolvedValue(undefined);

      const MockCompile = () => {
        const gl = useThree((state) => state.gl);
        useLayoutEffect(() => {
          vi.spyOn(gl.extensions, "has").mockReturnValue(hasParallelCompile);
          vi.spyOn(gl, "compile").mockImplementation(compile);
          vi.spyOn(gl, "compileAsync").mockImplementation(compileAsync);
        }, [gl]);
        return null;
      };

      const renderer = await ReactThreeTestRenderer.create(
        <>
          <MockCompile />
          <ShaderReadyGate compileKey="game" onReadyChange={onReadyChange} />
        </>
      );

      try {
        await advanceUntilReady(renderer);

        expect(compile).toHaveBeenCalledTimes(hasParallelCompile ? 0 : 1);
        expect(compileAsync).toHaveBeenCalledTimes(hasParallelCompile ? 1 : 0);
        expect(onReadyChange).toHaveBeenLastCalledWith(true);
      } finally {
        await renderer.unmount();
      }
    }
  );

  it("calls onReadyChange(false) then onReadyChange(true) after compile completes", async () => {
    const onReadyChange = vi.fn();

    const renderer = await ReactThreeTestRenderer.create(
      <ShaderReadyGate
        key="menu"
        compileKey="menu"
        onReadyChange={onReadyChange}
      />
    );

    try {
      expect(onReadyChange).toHaveBeenCalledWith(false);

      await advanceUntilReady(renderer);

      expect(onReadyChange).toHaveBeenCalledWith(true);
    } finally {
      renderer.unmount();
    }
  });

  it("ignores stale callbacks after compileKey changes", async () => {
    const onReadyChange = vi.fn();

    const renderer = await ReactThreeTestRenderer.create(
      <ShaderReadyGate
        key="menu"
        compileKey="menu"
        onReadyChange={onReadyChange}
      />
    );

    try {
      await advanceUntilReady(renderer);
      onReadyChange.mockClear();

      await ReactThreeTestRenderer.act(async () => {
        renderer.update(
          <ShaderReadyGate
            key="game-1"
            compileKey="game-1"
            onReadyChange={onReadyChange}
          />
        );
      });

      await advanceUntilReady(renderer);

      expect(onReadyChange).toHaveBeenCalledWith(false);
      expect(onReadyChange).toHaveBeenLastCalledWith(true);
    } finally {
      renderer.unmount();
    }
  });

  it("signals not ready on unmount", async () => {
    const onReadyChange = vi.fn();

    const renderer = await ReactThreeTestRenderer.create(
      <ShaderReadyGate
        key="menu"
        compileKey="menu"
        onReadyChange={onReadyChange}
      />
    );

    await advanceUntilReady(renderer);
    onReadyChange.mockClear();

    await ReactThreeTestRenderer.act(async () => {
      renderer.unmount();
    });

    expect(onReadyChange).toHaveBeenCalledWith(false);
  });
});
