import { useTranslation } from "react-i18next";

import { Icon } from "../../ui/Icon";
import { UIAccordionContent, UIAccordionItem, UIAccordionTrigger } from "../../ui/UIAccordion";
import { UIButton } from "../../ui/buttons/UIButton";
import { UIInput } from "../../ui/UIInput";
import { UISelect } from "../../ui/UISelect";
import { tileSizeSelector, useGameStore } from "../../../core/stores/useGameStore";
import { useLevelEditorStore } from "../../../core/stores/useLevelEditorStore";
import { parseNumberInputOr } from "../../../utils/parseNumberInput";

import { EditorField } from "./EditorField";
import { EditorGridPositionFields } from "./EditorGridPositionFields";
import { EditorSection } from "./EditorSection";
import { EditorEmptyState } from "./EditorEmptyState";

export const LevelEditorBuildingSection = () => {
  const { t } = useTranslation();
  const tileSize = useGameStore(tileSizeSelector);
  // Atomic selectors (no full-store destructure): the store mutates on every
  // pointer move (`hoveredTile`), so a whole-store subscription would
  // re-render this panel on every hover.
  const draftLevel = useLevelEditorStore((state) => state.draftLevel);
  const selected = useLevelEditorStore((state) => state.selected);
  const updateSelectedBuilding = useLevelEditorStore(
    (state) => state.updateSelectedBuilding
  );
  const removeSelectedBuilding = useLevelEditorStore(
    (state) => state.removeSelectedBuilding
  );

  const selectedBuilding =
    selected?.type === "building"
      ? draftLevel.buildings.find((b) => b.id === selected.id) ?? null
      : null;

  return (
    <UIAccordionItem value="building">
      <UIAccordionTrigger>{t("editor.building")}</UIAccordionTrigger>
      <UIAccordionContent className="flex flex-col gap-3">
        {selectedBuilding ? (
          <EditorSection className="flex flex-col gap-3">
            <EditorGridPositionFields
              gridX={selectedBuilding.gridX}
              gridZ={selectedBuilding.gridZ}
              onChangeGridX={(gridX) => updateSelectedBuilding({ gridX }, tileSize)}
              onChangeGridZ={(gridZ) => updateSelectedBuilding({ gridZ }, tileSize)}
            />

            <EditorField label={t("editor.shape")}>
              <UISelect
                value={selectedBuilding.shape}
                onChange={(event) =>
                  updateSelectedBuilding(
                    { shape: event.target.value as "box" | "cylinder" | "rubble" },
                    tileSize
                  )
                }
              >
                <option value="box">{t("editor.box")}</option>
                <option value="cylinder">{t("editor.cylinder")}</option>
                <option value="rubble">{t("editor.rubble")}</option>
              </UISelect>
            </EditorField>

            <EditorField label={t("editor.style")} htmlFor="building-style">
              <UISelect
                id="building-style"
                aria-label={t("editor.style")}
                value={selectedBuilding.style ?? "kit"}
                onChange={(event) =>
                  updateSelectedBuilding(
                    { style: event.target.value as "kit" | "primitive" },
                    tileSize
                  )
                }
              >
                <option value="kit">{t("editor.styleKit")}</option>
                <option value="primitive">{t("editor.stylePrimitive")}</option>
              </UISelect>
            </EditorField>

            <div className="grid grid-cols-3 gap-2">
              <EditorField label={t("editor.width")}>
                <UIInput
                  type="number"
                  step="0.1"
                  value={selectedBuilding.width}
                  onChange={(event) =>
                    updateSelectedBuilding(
                      { width: parseNumberInputOr(event, 0.1) },
                      tileSize
                    )
                  }
                />
              </EditorField>
              <EditorField label={t("editor.depth")}>
                <UIInput
                  type="number"
                  step="0.1"
                  value={selectedBuilding.depth}
                  onChange={(event) =>
                    updateSelectedBuilding(
                      { depth: parseNumberInputOr(event, 0.1) },
                      tileSize
                    )
                  }
                />
              </EditorField>
              <EditorField label={t("editor.height")}>
                <UIInput
                  type="number"
                  step="0.1"
                  value={selectedBuilding.height}
                  onChange={(event) =>
                    updateSelectedBuilding(
                      { height: parseNumberInputOr(event, 0.1) },
                      tileSize
                    )
                  }
                />
              </EditorField>
            </div>

            <EditorField label={t("editor.color")}>
              <UIInput
                value={selectedBuilding.color}
                onChange={(event) =>
                  updateSelectedBuilding({ color: event.target.value }, tileSize)
                }
              />
            </EditorField>

            <UIButton variant="destructive" size="sm" onClick={removeSelectedBuilding}>
              <Icon name="Trash2" color="destructive" size={14} />
              {t("editor.removeBuilding")}
            </UIButton>
          </EditorSection>
        ) : (
          <EditorEmptyState message={t("editor.selectBuildingToEdit")} />
        )}
      </UIAccordionContent>
    </UIAccordionItem>
  );
};
