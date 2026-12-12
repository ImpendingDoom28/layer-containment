import type { World } from "koota";

import { EnemyState, IsEnemy } from "../traits/enemy";
import { IsDisabled, IsTower } from "../traits/tower";
import { Position } from "../traits/position";

/**
 * Projects every electromagnetic field onto the tower set. Any enemy carrying
 * a `corrupterAura` config projects one (the Corrupter in the default game
 * config; the field is data, not a type). A tower standing flat-distance
 * within a field's radius is tagged `IsDisabled` (no fire, no tracking — the
 * combat system skips disabled towers), and the tag is removed the same frame
 * the tower leaves the field (or the emitter dies, since the query then no
 * longer contains it).
 *
 * Runs after enemy movement and before tower fire, so a field gates the same
 * frame's shots with its updated position. Each field is a flat (x/z) circle;
 * towers are few, so the per-emitter sweep is cheap.
 */
export const runCorrupterAuraSystem = (world: World): void => {
  const fields: Array<{ x: number; z: number; radius: number }> = [];

  // Collect the field from any enemy carrying a `corrupterAura` config — the
  // field is data, not a type, so this stays in sync with the schema (which
  // allows it on any enemy) and the renderer (which draws the ring off the
  // same field). A `basic` enemy with the field set disables towers exactly
  // like a Corrupter would.
  world
    .query(IsEnemy, EnemyState, Position)
    .updateEach(([state, position]) => {
      const aura = state.corrupterAura;
      if (!aura) return;

      fields.push({ x: position.x, z: position.z, radius: aura.radius });
    });

  // No early-return when there are no fields: the tower pass must still run so
  // it can clear `IsDisabled` the moment the last corrupter leaves (or dies) —
  // the system owns every tag it sets, so "no fields" means "no disabled
  // towers". `insideAnyField` is false everywhere with an empty field list, so
  // the pass simply removes any leftover tags.
  const insideAnyField = (x: number, z: number): boolean =>
    fields.some((field) => {
      const dx = x - field.x;
      const dz = z - field.z;
      return dx * dx + dz * dz <= field.radius * field.radius;
    });

  world
    .query(IsTower, Position)
    .updateEach(([position], entity) => {
      const disabled = insideAnyField(position.x, position.z);
      if (disabled && !entity.has(IsDisabled)) {
        entity.add(IsDisabled);
      } else if (!disabled && entity.has(IsDisabled)) {
        entity.remove(IsDisabled);
      }
    });
};
