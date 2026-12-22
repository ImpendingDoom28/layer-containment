// @vitest-environment jsdom
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { i18n } from "../../core/i18n/i18n";
import { useUpdateStore } from "../../core/pwa/useUpdateStore";
import { HUDUpdateNotice } from "./HUDUpdateNotice";

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

let container: HTMLElement;
let root: Root;

beforeAll(() => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  );
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  useUpdateStore.getState().resetUpdateState();
});

const mount = (gameStatus = "menu"): void => {
  root = createRoot(container);
  act(() => {
    root.render(<HUDUpdateNotice gameStatus={gameStatus} />);
  });
};

const setUpdateStatus = (
  status: "idle" | "checking" | "updating" | "ready" | "failed"
): void => {
  act(() => {
    useUpdateStore.getState().setUpdateStatus(status);
  });
};

describe("HUDUpdateNotice", () => {
  it("shows an updating toast while the update is in flight", () => {
    mount();
    setUpdateStatus("checking");
    expect(
      container.querySelector('[data-testid="update-in-progress"]')
    ).not.toBeNull();
    setUpdateStatus("updating");
    expect(
      container.querySelector('[data-testid="update-in-progress"]')
    ).not.toBeNull();
  });

  it("renders nothing when up-to-date (idle)", () => {
    mount();
    expect(
      container.querySelector('[data-testid="update-in-progress"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="update-failure-banner"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="update-ready-banner"]')
    ).toBeNull();
  });

  it("shows no toast for a ready update in the main menu (it auto-reloads)", () => {
    mount("menu");
    setUpdateStatus("ready");
    expect(
      container.querySelector('[data-testid="update-ready-banner"]')
    ).toBeNull();
  });

  it("shows a restart toast for a ready update mid-run", () => {
    mount("playing");
    setUpdateStatus("ready");

    const toast = container.querySelector('[data-testid="update-ready-banner"]');
    expect(toast).not.toBeNull();
    // The toast says a new version is ready.
    expect(toast?.textContent).toContain(
      i18n.t("common.updateReadyTitle")
    );
  });

  it("shows the failure toast and dismisses it for this launch", () => {
    mount();
    setUpdateStatus("failed");

    const toast = container.querySelector(
      '[data-testid="update-failure-banner"]'
    );
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toContain(i18n.t("common.updateFailed"));

    const dismiss = container.querySelector(
      '[data-testid="update-failure-dismiss"]'
    ) as HTMLButtonElement;
    expect(dismiss).not.toBeNull();
    act(() => {
      dismiss.click();
    });
    expect(
      container.querySelector('[data-testid="update-failure-banner"]')
    ).toBeNull();
  });

  it("does not reshow the dismissed failure until the state is reset", () => {
    mount();
    setUpdateStatus("failed");
    act(() => {
      useUpdateStore.getState().dismissUpdateFailure();
    });
    expect(
      container.querySelector('[data-testid="update-failure-banner"]')
    ).toBeNull();

    // A recheck that fails again must not pop the toast back up...
    setUpdateStatus("idle");
    setUpdateStatus("failed");
    expect(
      container.querySelector('[data-testid="update-failure-banner"]')
    ).toBeNull();
  });

  it("renders a restart toast in the game menu (not just mid-run)", () => {
    mount("gameMenu");
    setUpdateStatus("ready");
    expect(
      container.querySelector('[data-testid="update-ready-banner"]')
    ).not.toBeNull();
  });
});
