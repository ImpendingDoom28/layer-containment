import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

import { gameEvents } from "../src/shared/eventEmitter";
import { watchBrowserErrors } from "./e2e/fixtures/browserErrors";

const consoleMessage = (
  type: string,
  text: string,
  url = "http://localhost/src/shared/eventEmitter.ts"
) => ({
  type: () => type,
  text: () => text,
  location: () => ({
    url,
    lineNumber: 33,
    columnNumber: 10,
  }),
});

describe("browser error collection", () => {
  it("reports an uncaught page error with its stack and detaches the listeners", () => {
    const page = new EventEmitter();
    const stopWatching = watchBrowserErrors(page);
    const error = new ReferenceError("camera is not defined");
    page.emit("pageerror", error);

    expect(stopWatching()).toEqual([`[pageerror] ${error.stack}`]);
    expect(page.listenerCount("pageerror")).toBe(0);
    expect(page.listenerCount("console")).toBe(0);
  });

  it("reports a game event listener failure caught and logged by the emitter", () => {
    const page = new EventEmitter();
    const stopWatching = watchBrowserErrors(page);
    const logError = vi
      .spyOn(console, "error")
      .mockImplementation((...args) => {
        page.emit("console", consoleMessage("error", args.join(" ")));
      });
    const unsubscribe = gameEvents.on("test-comet-impact", () => {
      throw new ReferenceError("camera is not defined");
    });

    try {
      gameEvents.emit("test-comet-impact");
      expect(stopWatching()).toEqual([
        '[console.error] Error in event listener for "test-comet-impact": ReferenceError: camera is not defined (http://localhost/src/shared/eventEmitter.ts:34:11)',
      ]);
    } finally {
      unsubscribe();
      logError.mockRestore();
    }
  });

  it("allows expected browser warnings and ordinary logs", () => {
    const page = new EventEmitter();
    const stopWatching = watchBrowserErrors(page);
    const warning =
      "THREE.WebGLRenderer: KHR_parallel_shader_compile extension not supported.";
    page.emit("console", consoleMessage("warning", warning));
    page.emit("console", consoleMessage("log", "Preparing graphics…"));

    expect(stopWatching()).toEqual([]);
  });

  it("allows only the exact React development diagnostic from Vite's console", () => {
    const page = new EventEmitter();
    const stopWatching = watchBrowserErrors(page);
    const warning =
      "Attempted to synchronously unmount a root while React was already rendering. React cannot finish unmounting the root until the current render has completed, which may lead to a race condition.";
    const viteClient = "http://localhost/@vite/client";
    const otherMessage = `${warning} ReferenceError: camera is not defined`;
    const exception = new Error(warning);

    page.emit("console", consoleMessage("error", warning, viteClient));
    page.emit("console", consoleMessage("error", otherMessage, viteClient));
    page.emit("console", consoleMessage("error", warning));
    page.emit("pageerror", exception);

    expect(stopWatching()).toEqual([
      `[console.error] ${otherMessage} (${viteClient}:34:11)`,
      `[console.error] ${warning} (http://localhost/src/shared/eventEmitter.ts:34:11)`,
      `[pageerror] ${exception.stack}`,
    ]);
  });
});
