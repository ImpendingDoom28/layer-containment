import { FC } from "react";
import { useTranslation } from "react-i18next";

import { UIPillToast } from "../ui/UIPillToast";
import {
  dismissUpdateFailureSelector,
  isUpdateFailureDismissedSelector,
  updateStatusSelector,
  useUpdateStore,
} from "../../core/pwa/useUpdateStore";

/**
 * Maps the background-update store onto a small toast pill (one slot —
 * statuses are mutually exclusive, so at most one toast ever shows):
 * - "checking" / "updating": the background update is in flight. Shown
 *   anywhere (menu or mid-run) — the check can still be running when a run
 *   starts.
 * - "failed": the new version could not be downloaded in time (the game keeps
 *   running on the last saved version; the retry happens on the next launch).
 *   Dismissible for this launch.
 * - "ready" mid-run: a new version is fully cached but the run is in progress,
 *   so the page reloads itself as soon as the player returns to the main menu
 *   (the GamePage's auto-reload effect handles that).
 * Returns null when nothing needs to be said: a "ready" update in the main
 * menu auto-reloads instead of prompting.
 */
type HUDUpdateNoticeProps = {
  /**
   * The current game status — a "ready" update mid-run must not reload the
   * page, it waits for the player to return to the main menu.
   */
  gameStatus: string;
};

export const HUDUpdateNotice: FC<HUDUpdateNoticeProps> = ({ gameStatus }) => {
  const { t } = useTranslation();
  const status = useUpdateStore(updateStatusSelector);
  const isFailureDismissed = useUpdateStore(isUpdateFailureDismissedSelector);
  const dismissUpdateFailure = useUpdateStore(dismissUpdateFailureSelector);

  if (status === "checking" || status === "updating") {
    return (
      <UIPillToast
        icon="Download"
        message={t("common.updating")}
        dismissLabel={t("common.dismiss")}
        testId="update-in-progress"
      />
    );
  }

  if (status === "failed" && !isFailureDismissed) {
    return (
      <UIPillToast
        icon="AlertTriangle"
        iconColor="destructive"
        message={t("common.updateFailed")}
        onDismiss={dismissUpdateFailure}
        dismissLabel={t("common.dismiss")}
        testId="update-failure-banner"
        dismissTestId="update-failure-dismiss"
      />
    );
  }

  if (status === "ready" && gameStatus !== "menu") {
    return (
      <UIPillToast
        icon="CheckCircle2"
        iconColor="emerald"
        message={t("common.updateReadyTitle")}
        dismissLabel={t("common.dismiss")}
        testId="update-ready-banner"
      />
    );
  }

  return null;
};

HUDUpdateNotice.displayName = "HUDUpdateNotice";
