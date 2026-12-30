// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, onTestFinished, vi } from "vitest";

import {
  hasSeenControlsIntro,
  markControlsIntroSeen,
} from "../../app/persistence/hasSeenControlsIntro";
import {
  useSaveStore,
  saveDifficultySelector,
} from "../../app/stores/useSaveStore";
import { HUDControlsIntroModal } from "./HUDControlsIntroModal";
import { HUDProfileScreen } from "./profiles/HUDProfileScreen";
import { HUDSettingsGeneralSection } from "./HUDSettingsGeneralSection";

const mount = () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const saved = useSaveStore.getState();
  const root = createRoot(
    document.body.appendChild(document.createElement("div"))
  );
  onTestFinished(() => {
    act(() => root.unmount());
    document.body.replaceChildren();
    useSaveStore.setState(saved, true);
    localStorage.clear();
    vi.unstubAllGlobals();
  });
  return (element: ReactNode) =>
    act(() => {
      root.render(element);
    });
};
const get = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
it("requires explicit dismissal and remembers the controls intro", async () => {
  const render = mount();
  const show = () =>
    render(
      <HUDControlsIntroModal
        open={!hasSeenControlsIntro()}
        onClose={markControlsIntroSeen}
      />
    );
  await show();
  expect(
    [...document.querySelectorAll("kbd")].map((k) => k.textContent)
  ).toEqual(expect.arrayContaining(["W", "Space"]));
  act(() => {
    document.body.dispatchEvent(
      new MouseEvent("pointerdown", { bubbles: true })
    );
  });
  expect(hasSeenControlsIntro()).toBe(false);
  act(() => {
    Array.from(document.querySelectorAll("button"))
      .find((b) => b.textContent === "Got it")!
      .click();
  });
  expect(hasSeenControlsIntro()).toBe(true);
  await show();
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("creates and reopens a profile with the difficulty saved in settings", async () => {
  const render = mount();
  const next = vi.fn();
  const profiles = <HUDProfileScreen onBack={vi.fn()} onContinue={next} />;
  await render(profiles);
  act(() => get("profile-slot-0").click());
  expect(
    get("profile-difficulty-option-normal").getAttribute("aria-checked")
  ).toBe("true");
  act(() => get("profile-difficulty-option-easy").click());
  act(() => get("profile-create-continue").click());
  expect(next).toHaveBeenCalledOnce();
  await render(<HUDSettingsGeneralSection />);
  const select = get("difficulty-select") as HTMLSelectElement;
  expect(select.value).toBe("easy");
  act(() => {
    select.value = "hard";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () => {
    await useSaveStore.persist.rehydrate();
  });
  await render(profiles);
  act(() => get("profile-slot-0").click());
  expect(next).toHaveBeenCalledTimes(2);
  expect(saveDifficultySelector(useSaveStore.getState())).toBe("hard");
});
