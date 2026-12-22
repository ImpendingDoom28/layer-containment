// Launches the Electron main process in dev mode. The dev server must be
// running before Electron launches; it is started here if not already
// listening, and shut down when the window closes.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// require("electron") resolves to the platform executable directly.
const electronBinary = require("electron");
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL ?? "http://localhost:5173";

const isServerUp = async () => {
  try {
    const res = await fetch(DEV_SERVER_URL, { method: "GET" });
    return res.ok;
  } catch {
    return false;
  }
};

const waitForServer = async (timeoutMs = 90_000) => {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await isServerUp()) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
};

// Returns the Vite child process if we had to start it, or null when a dev
// server was already running.
const ensureDevServer = async () => {
  if (await isServerUp()) return null;

  const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
  console.log(`No dev server at ${DEV_SERVER_URL}; starting Vite…`);
  const vite = spawn(npmBin, ["run", "dev"], {
    cwd: root,
    stdio: "inherit",
  });
  vite.on("error", (error) => {
    console.error(`Failed to start the Vite dev server: ${error.message}`);
    process.exit(1);
  });

  const up = await waitForServer();
  if (!up) {
    vite.kill("SIGTERM");
    throw new Error(`Vite did not become ready at ${DEV_SERVER_URL}`);
  }
  return vite;
};

try {
  const vite = await ensureDevServer();

  const child = spawn(electronBinary, ["."], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, VITE_DEV_SERVER_URL: DEV_SERVER_URL },
  });

  child.on("error", (error) => {
    console.error(`Failed to launch Electron: ${error.message}`);
    vite?.kill("SIGTERM");
    process.exit(1);
  });

  child.on("exit", (code) => {
    // Shut down the Vite process we started.
    vite?.kill("SIGTERM");
    process.exit(code ?? 1);
  });
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error));
  process.exit(1);
}
