// Background update check: asks the service worker whether a newer version
// exists and lets it precache in the background.

export type UpdateStatus =
  | "idle"
  | "checking"
  | "updating"
  | "ready"
  | "failed";

export type UpdateCheckResult =
  | { status: "up-to-date" }
  | { status: "update-ready" }
  | { status: "update-failed"; reason?: string };

// The message posted to the service worker; the SW replies with an
// UpdateCheckResult.
const CHECK_FOR_UPDATE_MESSAGE = { type: "check-for-update" } as const;

// Production-only (the dev server rewrites on every save).
export type UpdateCheckEnv = { DEV: boolean };

const DEFAULT_TIMEOUT_MS = 60000;

const getRegistration = async (): Promise<ServiceWorkerRegistration | undefined> => {
  if (!("serviceWorker" in navigator)) return undefined;
  return navigator.serviceWorker.getRegistration();
};

const getWorker = (
  registration: ServiceWorkerRegistration | undefined
): ServiceWorker | null =>
  registration ? (registration.active ?? registration.waiting ?? null) : null;

const waitForWorkerReady = async (): Promise<ServiceWorker | null> => {
  const worker = getWorker(await getRegistration());
  if (worker) return worker;
  // `race` (not `all`) so a broken registration can't hang the check — the
  // 500ms cap always settles first.
  const ready = await Promise.race<ServiceWorkerRegistration | undefined>([
    navigator.serviceWorker.ready.catch(
      (): ServiceWorkerRegistration | undefined => undefined
    ),
    new Promise<ServiceWorkerRegistration | undefined>((resolve) =>
      setTimeout(resolve, 500)
    ),
  ]);
  if (ready) return ready.active ?? null;
  return getWorker(await getRegistration());
};

// Replies are delivered to the ServiceWorkerContainer in Chromium — not the
// window — so both are watched.
const onReply = (settle: (result: UpdateCheckResult) => void) => (
  event: MessageEvent
) => {
  const data = event.data as { status?: string; reason?: string } | null;
  if (!data || typeof data.status !== "string") return;
  if (data.status === "up-to-date") settle({ status: "up-to-date" });
  else if (data.status === "update-ready") settle({ status: "update-ready" });
  else if (data.status === "update-failed") {
    settle({ status: "update-failed", reason: data.reason });
  }
};

const checkForUpdate = async (
  worker: ServiceWorker,
  timeoutMs: number
): Promise<UpdateCheckResult> =>
  new Promise((resolve) => {
    let settled = false;
    let onMessage: (event: MessageEvent) => void;
    const settle = (result: UpdateCheckResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener("message", onMessage);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    onMessage = onReply(settle);

    // Generous client-side ceiling; the SW enforces its own hard timeout.
    const timer = setTimeout(
      () => settle({ status: "update-failed", reason: "update-check-timeout" }),
      timeoutMs
    );

    navigator.serviceWorker.addEventListener("message", onMessage);
    window.addEventListener("message", onMessage);
    worker.postMessage(CHECK_FOR_UPDATE_MESSAGE);
  });

// The e2e suite sets this flag so the boot update check stands down: without
// it the SW precache starves the render on GPU-less CI and stalls
// `page.reload()` for 15-25s (the suite's dominant flake). The PWA suite
// deliberately does NOT set it (it drives the real update flow).
export const UPDATE_CHECK_STAND_DOWN_FLAG = "__lcSkipUpdateCheck";

const shouldStandDown = (): boolean =>
  typeof window !== "undefined" &&
  (window as unknown as Record<string, unknown>)[
    UPDATE_CHECK_STAND_DOWN_FLAG
  ] === true;

/** Pings the service worker about a newer version and reports the outcome.
 * Resolves with "up-to-date" when no update is possible at all. */
export const runUpdateCheck = async (
  env: UpdateCheckEnv = import.meta.env,
  onResult?: (result: UpdateCheckResult) => void
): Promise<UpdateCheckResult> => {
  const isSupported =
    !env.DEV && typeof window !== "undefined" && window.isSecureContext;
  if (!isSupported || !("serviceWorker" in navigator) || shouldStandDown()) {
    onResult?.({ status: "up-to-date" });
    return { status: "up-to-date" };
  }

  const worker = await waitForWorkerReady();
  if (!worker) {
    // No service worker.
    onResult?.({ status: "up-to-date" });
    return { status: "up-to-date" };
  }

  const result = await checkForUpdate(worker, DEFAULT_TIMEOUT_MS);
  onResult?.(result);
  return result;
};
