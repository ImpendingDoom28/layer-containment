import { useState } from "react";
import { useTranslation } from "react-i18next";

import { getWaveSpawnCap } from "../../../utils/waveEnemyCounts";
import { Icon } from "../../ui/Icon";
import { useEnemyTypeOptions } from "../../../core/hooks/useEnemyTypeOptions";
import { useLevelEditorStore } from "../../../core/stores/useLevelEditorStore";
import type { EnemyType } from "../../../core/types/game";
import { parseNumberInputOr } from "../../../utils/parseNumberInput";
import { UIAccordionContent, UIAccordionItem, UIAccordionTrigger } from "../../ui/UIAccordion";
import { UIButton } from "../../ui/buttons/UIButton";
import { UIInput } from "../../ui/UIInput";
import { UISelect } from "../../ui/UISelect";
import { UITypography } from "../../ui/UITypography";

import { EditorField } from "./EditorField";
import { EditorSection } from "./EditorSection";
import { EditorEmptyState } from "./EditorEmptyState";

export const LevelEditorWaveSection = () => {
  const { t } = useTranslation();
  const enemyTypeOptions = useEnemyTypeOptions();
  // Atomic selectors (no full-store destructure): the store mutates on every
  // pointer move (`hoveredTile`), so a whole-store subscription would
  // re-render this panel on every hover.
  const draftLevel = useLevelEditorStore((state) => state.draftLevel);
  const addWave = useLevelEditorStore((state) => state.addWave);
  const removeWave = useLevelEditorStore((state) => state.removeWave);
  const addWaveEnemyGroup = useLevelEditorStore(
    (state) => state.addWaveEnemyGroup
  );
  const updateWaveEnemyGroup = useLevelEditorStore(
    (state) => state.updateWaveEnemyGroup
  );
  const removeWaveEnemyGroup = useLevelEditorStore(
    (state) => state.removeWaveEnemyGroup
  );

  const pathCount = draftLevel.pathWaypoints.length;

  const [collapsedWaves, setCollapsedWaves] = useState<Set<number>>(new Set());

  const onToggleWave = (waveIndex: number) => {
    setCollapsedWaves((prev) => {
      const next = new Set(prev);
      if (next.has(waveIndex)) {
        next.delete(waveIndex);
      } else {
        next.add(waveIndex);
      }
      return next;
    });
  };

  return (
    <UIAccordionItem value="waves">
      <UIAccordionTrigger>{t("editor.waves")}</UIAccordionTrigger>
      <UIAccordionContent className="flex flex-col gap-3">
        <UIButton size="sm" variant="outline" onClick={addWave}>
          <Icon name="Plus" size={14} />
          {t("editor.addWave")}
        </UIButton>

        {draftLevel.waveConfigs.length === 0 ? (
          <EditorEmptyState message={t("editor.noWaves")} />
        ) : null}

        {draftLevel.waveConfigs.map((wave, waveIndex) => {
          const isCollapsed = collapsedWaves.has(waveIndex);
          const enemyCount = getWaveSpawnCap(wave);

          return (
            <EditorSection key={`wave-${waveIndex}`}>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="flex items-center gap-1.5 text-left"
                  onClick={() => onToggleWave(waveIndex)}
                >
                  {isCollapsed ? (
                    <Icon name="ChevronDown" color="muted" size={12} className="shrink-0" />
                  ) : (
                    <Icon name="ChevronUp" color="muted" size={12} className="shrink-0" />
                  )}
                  <UITypography variant="medium">
                    {t("editor.wave", { index: waveIndex + 1 })}
                  </UITypography>
                  <UITypography variant="verySmall" className="text-muted-foreground">
                    {t("editor.waveSummary", {
                      enemies: enemyCount,
                      enemiesPlural: t("editor.waveEnemies", { count: enemyCount }),
                      groups: wave.enemies.length,
                      groupsPlural: t("editor.waveGroups", { count: wave.enemies.length }),
                    })}
                  </UITypography>
                </button>
                <div className="flex gap-1.5">
                  <UIButton
                    size="icon-xs"
                    variant="outline"
                    onClick={() => addWaveEnemyGroup(waveIndex)}
                    title={t("editor.addEnemyGroup")}
                  >
                    <Icon name="Plus" size={12} />
                  </UIButton>
                  <UIButton
                    size="icon-xs"
                    variant="destructive"
                    onClick={() => removeWave(waveIndex)}
                    title={t("editor.removeWave")}
                  >
                    <Icon name="Trash2" color="destructive" size={12} />
                  </UIButton>
                </div>
              </div>

              {!isCollapsed ? (
                <div className="mt-3 flex flex-col gap-3">
                  {wave.enemies.length === 0 ? (
                    <EditorEmptyState message={t("editor.noEnemyGroups")} />
                  ) : null}

                  {wave.enemies.map((enemyGroup, enemyGroupIndex) => (
                    <div
                      key={`wave-${waveIndex}-group-${enemyGroupIndex}`}
                      className="flex flex-col gap-2 border-l-2 border-muted-foreground/20 pl-3"
                    >
                      <div className="flex items-center justify-between">
                        <UITypography variant="verySmall" className="text-muted-foreground">
                          {t("editor.group", { index: enemyGroupIndex + 1 })}
                        </UITypography>
                        <UIButton
                          size="icon-xs"
                          variant="destructive"
                          onClick={() => removeWaveEnemyGroup(waveIndex, enemyGroupIndex)}
                        >
                          <Icon name="Trash2" color="destructive" size={12} />
                        </UIButton>
                      </div>
                      <EditorField label={t("editor.type")}>
                        <UISelect
                          value={enemyGroup.type}
                          onChange={(event) =>
                            updateWaveEnemyGroup(waveIndex, enemyGroupIndex, {
                              type: event.target.value as EnemyType,
                            })
                          }
                        >
                          {enemyTypeOptions.map((enemyType) => (
                            <option key={enemyType} value={enemyType}>
                              {t(`enemies.${enemyType}.name`)}
                            </option>
                          ))}
                        </UISelect>
                      </EditorField>
                      <div className="grid grid-cols-2 gap-2">
                        <EditorField label={t("editor.count")}>
                          <UIInput
                            type="number"
                            min={0}
                            value={enemyGroup.count}
                            onChange={(event) =>
                              updateWaveEnemyGroup(waveIndex, enemyGroupIndex, {
                                count: parseNumberInputOr(event, 0),
                              })
                            }
                          />
                        </EditorField>
                        <EditorField label={t("editor.interval")}>
                          <UIInput
                            type="number"
                            step="0.1"
                            min={0.1}
                            value={enemyGroup.spawnInterval}
                            onChange={(event) =>
                              updateWaveEnemyGroup(waveIndex, enemyGroupIndex, {
                                spawnInterval: parseNumberInputOr(event, 0.1),
                              })
                            }
                          />
                        </EditorField>
                      </div>
                      <EditorField label={t("editor.portal")}>
                        <UISelect
                          value={enemyGroup.pathIndex ?? ""}
                          onChange={(event) =>
                            updateWaveEnemyGroup(waveIndex, enemyGroupIndex, {
                              pathIndex:
                                event.target.value === ""
                                  ? undefined
                                  : Number(event.target.value),
                            })
                          }
                        >
                          <option value="">
                            {t("editor.portalAll")}
                          </option>
                          {Array.from({ length: pathCount }, (_, pathIndex) => (
                            <option key={pathIndex} value={pathIndex}>
                              {t("editor.portalN", { index: pathIndex + 1 })}
                            </option>
                          ))}
                        </UISelect>
                      </EditorField>
                    </div>
                  ))}
                </div>
              ) : null}
            </EditorSection>
          );
        })}
      </UIAccordionContent>
    </UIAccordionItem>
  );
};
