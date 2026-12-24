import { useCallback, useSyncExternalStore } from "react";
import type { TFunction } from "i18next";

import { i18n } from "./i18n";

const subscribe = (onStoreChange: () => void) => {
  i18n.on("languageChanged", onStoreChange);
  return () => {
    i18n.off("languageChanged", onStoreChange);
  };
};

// `resolvedLanguage` is only replaced on a real change, so the store does not loop.
const getSnapshot = (): string => i18n.resolvedLanguage ?? "";

/**
 * Works outside of React context: the R3F canvas is a separate reconciler root and
 * does not receive the DOM tree's context, so `useTranslation` is unusable there.
 */
export const useTranslationInCanvas = (): TFunction<"translation", undefined> => {
  const language = useSyncExternalStore(subscribe, getSnapshot);
  return useCallback(i18n.t.bind(i18n), [language]) as TFunction<
    "translation",
    undefined
  >;
};
