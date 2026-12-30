import type { ConsoleMessage } from "@playwright/test";

const REACT_DEV_UNMOUNT_WARNING =
  "Attempted to synchronously unmount a root while React was already rendering. React cannot finish unmounting the root until the current render has completed, which may lead to a race condition.";

type PageErrorListener = {
  (event: "pageerror", listener: (error: Error) => void): void;
  (event: "console", listener: (message: ConsoleMessage) => void): void;
};

export const watchBrowserErrors = (page: {
  on: PageErrorListener;
  off: PageErrorListener;
}) => {
  const errors: string[] = [];

  const onPageError = (error: Error) => {
    errors.push(`[pageerror] ${error.stack ?? error.message}`);
  };

  const onConsole = (message: ConsoleMessage) => {
    if (message.type() !== "error") return;

    const text = message.text();
    const { url, lineNumber, columnNumber } = message.location();
    // React emits this development-only diagnostic during canvas transitions.
    // Vite forwards it through its client-side console wrapper.
    if (text === REACT_DEV_UNMOUNT_WARNING && url.endsWith("/@vite/client")) {
      return;
    }

    const location = url
      ? ` (${url}:${lineNumber + 1}:${columnNumber + 1})`
      : "";
    errors.push(`[console.error] ${text}${location}`);
  };

  page.on("pageerror", onPageError);
  page.on("console", onConsole);

  return () => {
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
    return errors;
  };
};
