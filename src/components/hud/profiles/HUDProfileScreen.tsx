import { FC, useState } from "react";
import { useTranslation } from "react-i18next";

import { Icon } from "../../ui/Icon";
import { UIButton } from "../../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardDescription,
  UICardHeader,
  UICardTitle,
} from "../../ui/UICard";
import { UIConfirmModal } from "../../ui/UIConfirmModal";
import { UITypography } from "../../ui/UITypography";
import {
  DIFFICULTY_IDS,
  type DifficultyId,
} from "../../../core/configs/difficultyConfig";
import {
  activeSlotSelector,
  createProfileSelector,
  deleteSlotSelector,
  selectSlotSelector,
  slotsSelector,
  useSaveStore,
} from "../../../core/stores/useSaveStore";
import { cn } from "../../ui/lib/twUtils";

const DIFFICULTY_LABEL_KEYS = {
  easy: "menu.difficultyEasy",
  normal: "menu.difficultyNormal",
  hard: "menu.difficultyHard",
} as const satisfies Record<DifficultyId, string>;

const NEW_PROFILE_DIFFICULTY_KEY = "menu.profileDifficultyTitle";

type HUDProfileScreenProps = {
  onBack: () => void;
  /** Called after an existing slot is selected, ready to open the sector list. */
  onContinue: () => void;
  /** Called after a new profile is created (difficulty already chosen). */
  onCreated: () => void;
};

/**
 * The profile (save slot) screen shown between the main menu and the sector
 * list: four slots, each either empty or holding a playthrough. Selecting a
 * filled slot continues into the sector list; pressing an empty slot opens the
 * difficulty chooser and creates the profile on continue. Deleting a slot asks
 * for confirmation first.
 */
export const HUDProfileScreen: FC<HUDProfileScreenProps> = ({
  onBack,
  onContinue,
  onCreated,
}) => {
  const { t } = useTranslation();
  const slots = useSaveStore(slotsSelector);
  const activeSlot = useSaveStore(activeSlotSelector);
  const createProfile = useSaveStore(createProfileSelector);
  const selectSlot = useSaveStore(selectSlotSelector);
  const deleteSlot = useSaveStore(deleteSlotSelector);

  // Difficulty chosen for the slot about to be created (null = not creating).
  const [pendingSlot, setPendingSlot] = useState<number | null>(null);
  const [newDifficulty, setNewDifficulty] = useState<DifficultyId>("normal");
  const [confirmDeleteSlot, setConfirmDeleteSlot] = useState<number | null>(
    null
  );

  const onCreate = (index: number) => {
    setPendingSlot(index);
    setNewDifficulty("normal");
  };

  const onCreateContinue = () => {
    if (pendingSlot === null) return;
    const created = createProfile(newDifficulty);
    setPendingSlot(null);
    if (created !== -1) onCreated();
  };

  const onSelectFilled = (index: number) => {
    selectSlot(index);
    onContinue();
  };

  const onConfirmDelete = () => {
    if (confirmDeleteSlot === null) return;
    deleteSlot(confirmDeleteSlot);
    setConfirmDeleteSlot(null);
  };

  const allFull = slots.every((slot) => slot !== null);

  return (
    <UICard className="h-full w-full bg-transparent" data-testid="profile-screen">
      <UICardHeader>
        <UICardTitle>
          <UIButton onClick={onBack} variant="ghost" size="icon">
            <Icon name="ArrowLeft" />
          </UIButton>
          <UITypography variant="h4">{t("menu.profiles")}</UITypography>
        </UICardTitle>
        <UICardDescription>{t("menu.profilesScreenDescription")}</UICardDescription>
      </UICardHeader>
      <UICardContent className="min-h-0 flex-1 flex flex-col gap-4 overflow-y-auto">
        <div className="grid grid-cols-2 gap-3">
          {slots.map((slot, index) => {
            const filled = slot !== null;
            const isActive = index === activeSlot;
            return (
              <div
                key={index}
                data-testid={`profile-slot-${index}`}
                className={cn(
                  "relative flex flex-col gap-2 rounded-xl border p-3 transition-all duration-300",
                  filled
                    ? "border-border/60 bg-card/90 hover:border-primary/35 hover:bg-muted/40"
                    : "border-dashed border-border/40 bg-card/40",
                  isActive && "border-primary/60 ring-1 ring-primary/35"
                )}
              >
                <button
                  type="button"
                  data-testid={`profile-slot-select-${index}`}
                  disabled={pendingSlot !== null || !filled}
                  onClick={() => filled && onSelectFilled(index)}
                  className="flex flex-1 flex-col gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-default"
                >
                  <div className="flex items-center gap-2">
                    <UITypography variant="medium" className="tracking-wide">
                      {index + 1}.{" "}
                      {filled
                        ? t(DIFFICULTY_LABEL_KEYS[slot.difficulty])
                        : t("menu.profileEmpty")}
                    </UITypography>
                    {isActive && (
                      <Icon name="Check" color="primary" size={14} className="shrink-0" />
                    )}
                  </div>
                  {filled && (
                    <UICardDescription className="p-0">
                      {t("menu.profileBeatenCount", {
                        count: slot.beatenLevelIndex + 1,
                      })}
                    </UICardDescription>
                  )}
                </button>
                {filled && (
                  <div className="flex items-center gap-1 self-end">
                    <UIButton
                      data-testid={`profile-slot-delete-${index}`}
                      onClick={() => setConfirmDeleteSlot(index)}
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("menu.profileDelete")}
                    >
                      <Icon name="Trash2" color="destructive" size={14} />
                    </UIButton>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {!allFull && pendingSlot === null && (
          <UIButton
            data-testid="profile-new"
            onClick={() => onCreate(slots.findIndex((slot) => slot === null))}
            variant="outline"
            className="w-full justify-center"
          >
            <Icon name="Plus" size={16} />
            {t("menu.profileNew")}
          </UIButton>
        )}

        {pendingSlot !== null && (
          <div
            data-testid="profile-create-form"
            className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-primary/5 p-3"
          >
            <UITypography variant="medium" className="tracking-wide">
              {t(NEW_PROFILE_DIFFICULTY_KEY)}
            </UITypography>
            <div
              role="radiogroup"
              aria-label={t("menu.difficulty")}
              className="flex flex-col gap-2"
            >
              {DIFFICULTY_IDS.map((id) => {
                const active = id === newDifficulty;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-testid={`profile-difficulty-option-${id}`}
                    onClick={() => setNewDifficulty(id)}
                    className={cn(
                      "flex items-center gap-2 rounded-lg border p-2 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                      active
                        ? "border-primary/60 bg-primary/10 ring-1 ring-primary/35"
                        : "border-border/60 bg-card/90 hover:border-primary/35 hover:bg-muted/40"
                    )}
                  >
                    <Icon
                      name={active ? "Check" : "ChevronRight"}
                      color={active ? "primary" : "muted"}
                      size={14}
                      className="shrink-0"
                    />
                    <UITypography variant="small" className="tracking-wide">
                      {t(DIFFICULTY_LABEL_KEYS[id])}
                    </UITypography>
                  </button>
                );
              })}
            </div>
            <div className="flex gap-2">
              <UIButton
                data-testid="profile-create-cancel"
                onClick={() => setPendingSlot(null)}
                variant="ghost"
                className="flex-1 justify-center"
              >
                {t("menu.profileBack")}
              </UIButton>
              <UIButton
                data-testid="profile-create-continue"
                onClick={onCreateContinue}
                variant="default"
                className="flex-1 justify-center"
              >
                {t("menu.difficultyContinue")}
              </UIButton>
            </div>
          </div>
        )}
      </UICardContent>

      <UIConfirmModal
        open={confirmDeleteSlot !== null}
        title={t("menu.profileDeleteConfirmTitle")}
        message={t("menu.profileDeleteConfirmMessage")}
        confirmLabel={t("menu.profileDelete")}
        cancelLabel={t("common.cancel")}
        onConfirm={onConfirmDelete}
        onOpenChange={(open) => {
          if (!open) setConfirmDeleteSlot(null);
        }}
      />
    </UICard>
  );
};