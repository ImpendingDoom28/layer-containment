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
 * Maps the background-update store onto a toast pill. A "ready" update
 * mid-run shows a banner but does not reload until the player returns to
 * the menu (the GamePage's auto-reload handles that).
 */
type HUDUpdateNoticeProps = {
  /** The current game status. */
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
