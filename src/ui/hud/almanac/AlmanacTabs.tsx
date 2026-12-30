import { useRef, type FC, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../../kit/Icon";
import { UIButton } from "../../kit/buttons/UIButton";

const TABS = [
  { tab: "enemies", label: "almanac.tabEnemies", icon: "Skull" },
  { tab: "towers", label: "almanac.tabTowers", icon: "GitBranch" },
  { tab: "upgrades", label: "almanac.tabUpgrades", icon: "Zap" },
] as const;
export type AlmanacTab = (typeof TABS)[number]["tab"];
export const ALMANAC_PANEL_ID = "almanac-tabpanel";
export const getAlmanacTabId = (tab: AlmanacTab) => `almanac-tab-${tab}`;

type AlmanacTabsProps = {
  activeTab: AlmanacTab;
  onChange: (tab: AlmanacTab) => void;
};

export const AlmanacTabs: FC<AlmanacTabsProps> = ({ activeTab, onChange }) => {
  const { t } = useTranslation();
  const tabRefs = useRef<Partial<Record<AlmanacTab, HTMLButtonElement | null>>>(
    {}
  );

  const onSelectTab = (tab: AlmanacTab) => {
    onChange(tab);
    tabRefs.current[tab]?.focus();
  };

  // Roving tabindex + arrow-key navigation per the WAI-ARIA tabs pattern:
  // Home/End jump to the first/last tab, left/right move to the previous/next
  // tab (wrapping) and focus it.
  const onTablistKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const order = TABS.map(({ tab }) => tab);
    const index = order.indexOf(activeTab);
    let nextIndex: number;
    switch (event.key) {
      case "ArrowLeft":
        nextIndex = (index - 1 + order.length) % order.length;
        break;
      case "ArrowRight":
        nextIndex = (index + 1) % order.length;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = order.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    onSelectTab(order[nextIndex]);
  };

  return (
    <div
      role="tablist"
      aria-label={t("almanac.title")}
      onKeyDown={onTablistKeyDown}
      className="flex gap-1 rounded-md bg-muted/40 p-1"
    >
      {TABS.map(({ tab, label, icon }) => (
        <UIButton
          key={tab}
          ref={(element) => {
            tabRefs.current[tab] = element;
          }}
          role="tab"
          id={getAlmanacTabId(tab)}
          aria-selected={activeTab === tab}
          aria-controls={ALMANAC_PANEL_ID}
          tabIndex={activeTab === tab ? 0 : -1}
          onClick={() => onSelectTab(tab)}
          variant={activeTab === tab ? "default" : "ghost"}
          className="flex-1 gap-1.5 text-xs uppercase tracking-wider"
        >
          <Icon name={icon} size={14} className="shrink-0" />
          {t(label)}
        </UIButton>
      ))}
    </div>
  );
};
