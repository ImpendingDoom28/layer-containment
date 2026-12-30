import { errors, type Page } from "@playwright/test";

import { gamePlacementPoints } from "./canvasPoints";

const onPlaceBasicTower = async (
  page: Page,
  expectedMoneyAfter: number
): Promise<void> => {
  // The shop selection is sticky and the selected row toggles on re-click, so
  // only click the shop button when nothing is selected yet. The info panel
  // (shown only while a tower is selected) is the selection indicator.
  const isSelectionActive = await page
    .getByTestId("tower-info-panel")
    .isVisible()
    .catch(() => false);
  if (!isSelectionActive) {
    await page.getByRole("button", { name: /Basic Tower/i }).click();
  }

  const canvas = page.getByTestId("game-canvas");
  const expectedBalance = page
    .getByTestId("money-card-flash")
    .getByRole("heading", { name: String(expectedMoneyAfter), exact: true });

  for (const point of gamePlacementPoints) {
    await canvas.click({ position: point });

    // Let the animated balance reach its target before trying another tile.
    try {
      await expectedBalance.waitFor({ state: "visible", timeout: 1_500 });
      return;
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
    }
  }

  throw new Error(
    "Unable to place a tower using the configured canvas points."
  );
};

export const onPlaceMultipleBasicTowers = async (
  page: Page,
  expectedMoneyAfterPlacements: number[]
): Promise<void> => {
  for (const expectedMoney of expectedMoneyAfterPlacements) {
    await onPlaceBasicTower(page, expectedMoney);
  }
};
