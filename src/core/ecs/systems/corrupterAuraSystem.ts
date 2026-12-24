import type { World } from "koota";

import { EnemyState, IsEnemy } from "../traits/enemy";
import { IsDisabled, IsTower } from "../traits/tower";
import { Position } from "../traits/position";

/**
 * Tags towers within any `corrupterAura` field's radius `IsDisabled` (the field
 * is data, not a type). Runs after enemy movement and before tower fire.
 */
export const runCorrupterAuraSystem = (world: World): void => {
  const fields: Array<{ x: number; z: number; radius: number }> = [];

  // The field is data, not a type: any enemy carrying the config projects one.
  world
    .query(IsEnemy, EnemyState, Position)
    .updateEach(([state, position]) => {
      const aura = state.corrupterAura;
      if (!aura) return;

      fields.push({ x: position.x, z: position.z, radius: aura.radius });
    });

  // No early-return: the tower pass must still run to clear `IsDisabled` when
  // the last field leaves.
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
