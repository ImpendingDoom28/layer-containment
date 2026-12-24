import { type FC, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { Icon } from "../../ui/Icon";
import { UIButton } from "../../ui/buttons/UIButton";
import {
  UICard,
  UICardContent,
  UICardHeader,
  UICardTitle,
} from "../../ui/UICard";
import { UICardButton } from "../../ui/UICardButton";
import { UIConfirmModal } from "../../ui/UIConfirmModal";
import { UITypography } from "../../ui/UITypography";
import { cn } from "../../ui/lib/twUtils";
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

const DIFFICULTY_LABEL_KEYS = {
  easy: "menu.difficultyEasy",
  normal: "menu.difficultyNormal",
  hard: "menu.difficultyHard",
} as const satisfies Record<DifficultyId, string>;

/** Per-tier bullet lines shown on the difficulty panel (reference-style). */
const DIFFICULTY_BULLET_KEYS = {
  easy: [
    "menu.difficultyEasyBullet1",
    "menu.difficultyEasyBullet2",
    "menu.difficultyEasyBullet3",
  ],
  normal: [
    "menu.difficultyNormalBullet1",
    "menu.difficultyNormalBullet2",
    "menu.difficultyNormalBullet3",
    "menu.difficultyNormalBullet4",
  ],
  hard: [
    "menu.difficultyHardBullet1",
    "menu.difficultyHardBullet2",
    "menu.difficultyHardBullet3",
    "menu.difficultyHardBullet4",
  ],
} as const satisfies Record<DifficultyId, readonly string[]>;

/** Per-tier accent color and icon for the difficulty panel. */
const DIFFICULTY_ACCENT = {
  easy: { icon: "Shield", color: "emerald", border: "border-emerald-500/50" },
  normal: { icon: "Swords", color: "primary", border: "border-primary/50" },
  hard: { icon: "Skull", color: "destructive", border: "border-destructive/50" },
} as const satisfies Record<
  DifficultyId,
  {
    icon: "Shield" | "Swords" | "Skull";
    color: "emerald" | "primary" | "destructive";
    border: string;
  }
>;

type HUDProfileScreenProps = {
  onBack: () => void;
  /** Called after a slot (existing or newly created) is selected. */
  onContinue: () => void;
};

/**
 * The profile (save slot) screen shown between the main menu and the sector
 * list: four full-width slots, each either empty or holding a playthrough.
 * Pressing a filled slot continues into the sector list; pressing an empty
 * slot opens the difficulty chooser and creates the profile on continue.
 * Deleting a slot asks for confirmation first.
 */
export const HUDProfileScreen: FC<HUDProfileScreenProps> = ({
  onBack,
  onContinue,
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
  // Roving-tabindex refs for the difficulty radios: only the selected option
  // is a Tab stop, and Arrow keys move the selection (and focus) across it.
  const difficultyRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onDifficultyKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = DIFFICULTY_IDS.length - 1;
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      next = index === last ? 0 : index + 1;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      next = index === 0 ? last : index - 1;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = last;
    }
    if (next === null) return;
    event.preventDefault();
    const id = DIFFICULTY_IDS[next];
    setNewDifficulty(id);
    difficultyRefs.current[next]?.focus();
  };

  const onSlotPress = (index: number) => {
    if (pendingSlot !== null) return;
    const slot = slots[index];
    if (slot === null) {
      // Empty slot: open the difficulty chooser to create it.
      setPendingSlot(index);
      setNewDifficulty("normal");
      return;
    }
    selectSlot(index);
    onContinue();
  };

  const onCreateContinue = () => {
    if (pendingSlot === null) return;
    const created = createProfile(newDifficulty, pendingSlot);
    setPendingSlot(null);
    if (created !== -1) onContinue();
  };

  const onConfirmDelete = () => {
    if (confirmDeleteSlot === null) return;
    deleteSlot(confirmDeleteSlot);
    setConfirmDeleteSlot(null);
  };

  return (
    <UICard
      className="h-full w-full bg-transparent"
      data-testid="profile-screen"
    >
      <UICardHeader>
        <UICardTitle>
          <UIButton
            onClick={onBack}
            variant="ghost"
            size="icon"
            aria-label={t("menu.profileBack")}
          >
            <Icon name="ArrowLeft" />
          </UIButton>
          <UITypography variant="h4">{t("menu.selectProfile")}</UITypography>
        </UICardTitle>
      </UICardHeader>
      <UICardContent className="min-h-0 flex-1 flex flex-col gap-3 overflow-y-auto">
        {slots.map((slot, index) => {
          const filled = slot !== null;
          const isActive = index === activeSlot;
          return (
            <div key={index} className="relative">
              <UICardButton
                testId={`profile-slot-${index}`}
                animationDelayMs={index * 70}
                onClick={() => onSlotPress(index)}
                centerContent={!filled}
                title={
                  <>
                    <UITypography variant="medium" className="tracking-wide">
                      {index + 1}.{" "}
                      {filled
                        ? t(DIFFICULTY_LABEL_KEYS[slot.difficulty])
                        : t("menu.profileEmpty")}
                    </UITypography>
                    {isActive && (
                      <Icon name="Check" color="primary" size={14} className="shrink-0" />
                    )}
                  </>
                }
                descriptions={
                  filled
                    ? [
                        t("menu.profileBeatenCount", {
                          count: slot.beatenLevelIndex + 1,
                        }),
                      ]
                    : // An invisible line keeps empty slots the same height as
                      // filled ones (which always show the beaten count).
                      ["\u00A0"]
                }
              />
              {!filled && (
                // Absolutely positioned so the centered title stays centered
                // in the button; a trailing icon would anchor it to the left.
                <Icon
                  name="Plus"
                  color="muted"
                  size={16}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
                />
              )}
              {filled && (
                <UIButton
                  data-testid={`profile-slot-delete-${index}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    setConfirmDeleteSlot(index);
                  }}
                  variant="ghost"
                  size="icon-xs"
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-10"
                  aria-label={t("menu.profileDelete")}
                >
                  <Icon name="Trash2" color="destructive" size={14} />
                </UIButton>
              )}
            </div>
          );
        })}

      </UICardContent>

      {/* Portalled to <body>: the profile screen lives inside the menu's
          3D-tilt wrapper, whose transform would otherwise turn `fixed` into a
          position relative to that wrapper instead of the viewport. */}
      {pendingSlot !== null &&
        createPortal(
          <div
            data-testid="profile-create-form"
            className="fixed inset-0 z-(--z-modal) flex items-center justify-center p-4"
          >
          {/* Backdrop mirrors the upgrade panel's treatment. */}
          <div aria-hidden className="absolute inset-0 animate-in fade-in duration-300 ease-out">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-xl" />
            <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/50" />
          </div>

          <UICard className="relative z-10 w-full max-w-3xl max-h-[90vh] overflow-y-auto animate-in fade-in slide-in-from-bottom-10 zoom-in-95 duration-300 ease-out">
            <UICardHeader>
              <UICardTitle className="flex flex-row items-center gap-2">
                <UIButton
                  data-testid="profile-create-cancel"
                  onClick={() => setPendingSlot(null)}
                  variant="ghost"
                  size="icon"
                  aria-label={t("menu.profileBack")}
                >
                  <Icon name="ArrowLeft" />
                </UIButton>
                <UITypography variant="medium" className="tracking-wide">
                  {t("menu.profileDifficultyTitle")}
                </UITypography>
              </UICardTitle>
            </UICardHeader>
            <UICardContent className="flex flex-col gap-4">
              <div
                role="radiogroup"
                aria-label={t("menu.difficulty")}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
              >
              {DIFFICULTY_IDS.map((id, index) => {
                const active = id === newDifficulty;
                const accent = DIFFICULTY_ACCENT[id];
                return (
                  <button
                    key={id}
                    type="button"
                    ref={(el) => {
                      difficultyRefs.current[index] = el;
                    }}
                    data-testid={`profile-difficulty-option-${id}`}
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setNewDifficulty(id)}
                    onKeyDown={(event) => onDifficultyKeyDown(event, index)}
                    className={cn(
                      "flex flex-col rounded-lg border p-3 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 [&>ul]:flex-1",
                      active
                        ? cn(accent.border, "bg-card/80")
                        : "border-border/40 bg-card/40 hover:border-border/70"
                    )}
                    style={{ animationDelay: `${index * 70}ms` }}
                  >
                    <div className="flex flex-col items-center gap-2">
                      <Icon
                        name={accent.icon}
                        color={active ? accent.color : "muted"}
                        size={28}
                      />
                      <UITypography
                        variant="medium"
                        className={cn(
                          "tracking-widest uppercase",
                          active ? "text-foreground" : "text-muted-foreground"
                        )}
                      >
                        {t(DIFFICULTY_LABEL_KEYS[id])}
                      </UITypography>
                    </div>
                    <ul className="mt-3 flex flex-col gap-1.5">
                      {DIFFICULTY_BULLET_KEYS[id].map((key) => (
                        <li
                          key={key}
                          className="flex items-start gap-1.5 text-xs/relaxed text-muted-foreground"
                        >
                          <span className="mt-1 size-1 shrink-0 rounded-full bg-primary/70" />
                          <span>{t(key)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 flex justify-end">
                      <Icon
                        name={active ? "CheckCircle2" : "Circle"}
                        color={active ? "emerald" : "muted"}
                        size={18}
                      />
                    </div>
                  </button>
                );
              })}
              </div>
              <div className="flex items-center justify-end">
                <UIButton
                  data-testid="profile-create-continue"
                  onClick={onCreateContinue}
                  variant="default"
                >
                  {t("menu.difficultyContinue")}
                </UIButton>
              </div>
            </UICardContent>
          </UICard>
        </div>,
          document.body
        )}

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
