import { type Page } from "@playwright/test";

import { gamePlacementPoints } from "./canvasPoints";

export const MONEY_AFTER_FIRST_BASIC_TOWER = 100;

export const onPlaceBasicTower = async (
  page: Page,
  expectedMoneyAfter: number
): Promise<void> => {
  // Sticky placement selection: the selection may already be active from a
  // previous placement, and clicking the selected shop row toggles it off —
  // so only click the shop button when nothing is selected yet.
  const isSelectionActive = await page
    .getByRole("button", { name: "Cancel Selection" })
    .isVisible()
    .catch(() => false);
  if (!isSelectionActive) {
    await page.getByRole("button", { name: /Basic Tower/i }).click();
  }

  const canvas = page.getByTestId("game-canvas");

  for (const point of gamePlacementPoints) {
    await canvas.click({ position: point });

    // Sticky placement selection: the shop selection stays active after a
    // successful placement, so the tower is detected by the money drop alone
    // (the "Cancel Selection" button remains visible by design).
    const towerWasPlaced = await page
      .getByRole("heading", { name: String(expectedMoneyAfter) })
      .isVisible()
      .catch(() => false);

    if (towerWasPlaced) {
      return;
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
