import { useEffect, useRef, useState } from "react";

import { UIAccordion } from "../../ui/UIAccordion";
import { UICard, UICardContent } from "../../ui/UICard";
import { useLevelEditorStore } from "../../../core/stores/useLevelEditorStore";
import type { LevelEditorMode, LevelEditorTool } from "../../../core/types/editor";
import { HUDWrapper } from "../HUDWrapper";

import { LevelEditorSelectionHeader } from "./LevelEditorSelectionHeader";
import { LevelEditorLevelSection } from "./LevelEditorLevelSection";
import { LevelEditorPathSection } from "./LevelEditorPathSection";
import { LevelEditorBuildingSection } from "./LevelEditorBuildingSection";
import { LevelEditorWaterSection } from "./LevelEditorWaterSection";
import { LevelEditorWaveSection } from "./LevelEditorWaveSection";
import { LevelEditorPublishSection } from "./LevelEditorPublishSection";

const TOOL_TO_MODE: Record<LevelEditorTool, LevelEditorMode> = {
  select: "select",
  placeBuilding: "building",
  drawPath: "path",
  setSpawn: "path",
  setBase: "path",
  erase: "erase",
  water: "water",
  canyon: "canyon",
};

export const LevelEditorInspector = () => {
  const activeTool = useLevelEditorStore((state) => state.activeTool);
  const selected = useLevelEditorStore((state) => state.selected);
  const activeMode = TOOL_TO_MODE[activeTool];

  const showPath =
    activeMode === "path" ||
    selected?.type === "path" ||
    selected?.type === "waypoint";

  const showBuilding = selected?.type === "building";
  const showWater = activeMode === "water";

  // Controlled state: `defaultValue` is read only on mount, so a section opens
  // on its first visibility flag turn-on and a manual close is preserved.
  const defaultOpen = ["level", "waves", "publish"];
  if (showPath) defaultOpen.push("path");
  if (showBuilding) defaultOpen.push("building");
  if (showWater) defaultOpen.push("water");

  const [open, setOpen] = useState<string[]>(defaultOpen);
  // Per-section false→true tracking: a closed section reopens only on the next
  // transition.
  const prevShow = useRef({ path: showPath, building: showBuilding, water: showWater });
  useEffect(() => {
    const flags = { path: showPath, building: showBuilding, water: showWater };
    const toOpen = (Object.keys(flags) as ("path" | "building" | "water")[]).filter(
      (section) => !prevShow.current[section] && flags[section]
    );
    prevShow.current = flags;
    if (toOpen.length === 0) return;
    setOpen((prev) => [...prev, ...toOpen.filter((section) => !prev.includes(section))]);
  }, [showPath, showBuilding, showWater]);

  return (
    <HUDWrapper className="pointer-events-none">
      <div className="flex h-full w-full justify-end">
        {/* Fixed full-height panel: content scrolls instead of overflowing; the
            left padding keeps it clear of the mode rail at narrow widths. */}
        <div className="h-full w-full max-w-xl pointer-events-auto pl-[72px] md:pl-[76px]">
          <UICard className="h-full w-full py-0">
            <LevelEditorSelectionHeader />
            <UICardContent className="min-h-0 flex-1 overflow-y-auto">
              <UIAccordion
                type="multiple"
                value={open}
                onValueChange={setOpen}
              >
                <LevelEditorLevelSection />
                {showPath ? <LevelEditorPathSection /> : null}
                {showBuilding ? <LevelEditorBuildingSection /> : null}
                {showWater ? <LevelEditorWaterSection /> : null}
                <LevelEditorWaveSection />
                <LevelEditorPublishSection />
              </UIAccordion>
            </UICardContent>
          </UICard>
        </div>
      </div>
    </HUDWrapper>
  );
};
