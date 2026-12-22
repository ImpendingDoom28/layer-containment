// @vitest-environment jsdom
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { i18n } from "../../core/i18n/i18n";
import { UIPillToast } from "./UIPillToast";

(globalThis as unknown as Record<string, unknown>)["IS_REACT_ACT_ENVIRONMENT"] =
  true;

let container: HTMLElement;
let root: Root;

const matchMediaMock = (isMobile: boolean) =>
  vi.fn((query: string) => ({
    matches: isMobile ? query.includes("max-width") : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));

beforeAll(() => {
  vi.stubGlobal("matchMedia", matchMediaMock(false));
  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
});

const mount = (props: Partial<React.ComponentProps<typeof UIPillToast>> = {}) => {
  root = createRoot(container);
  act(() => {
    root.render(
      <UIPillToast
        icon="Download"
        message={i18n.t("common.updating")}
        dismissLabel={i18n.t("common.dismiss")}
        testId="toast"
        {...props}
      />
    );
  });
};

describe("UIPillToast", () => {
  it("renders the message and icon", () => {
    mount();
    const toast = container.querySelector('[data-testid="toast"]');
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toContain(i18n.t("common.updating"));
    expect(toast?.querySelector("img")).not.toBeNull();
  });

  it("renders no dismiss button without onDismiss", () => {
    mount();
    expect(
      container.querySelector('[data-testid="dismiss"]')
    ).toBeNull();
  });

  it("renders and fires the dismiss button", () => {
    const onDismiss = vi.fn();
    mount({ onDismiss, dismissTestId: "dismiss" });

    const dismiss = container.querySelector(
      '[data-testid="dismiss"]'
    ) as HTMLButtonElement;
    expect(dismiss).not.toBeNull();
    act(() => {
      dismiss.click();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("positions bottom-right on desktop", () => {
    mount();
    const toast = container.querySelector('[data-testid="toast"]');
    expect(toast?.className).toContain("bottom-4");
    expect(toast?.className).toContain("right-4");
  });

  it("positions top-center on mobile", () => {
    vi.stubGlobal("matchMedia", matchMediaMock(true));
    mount();
    const toast = container.querySelector('[data-testid="toast"]');
    expect(toast?.className).toContain("left-1/2");
    expect(toast?.className).toContain("top-2");
  });
});