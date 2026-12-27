import type { Vec3 } from '../core/math';
import type { EnemyPort } from '../core/ports';
import type { Tuning } from '../core/types';
import { armorEfficiency, penetration } from './formulas';

/** One hit per enemy inside the arc; shared by swings, area magic and rocket blasts. */
export function areaDamage(
  enemies: EnemyPort,
  tuning: Tuning,
  origin: Vec3,
  forward: Vec3,
  rangeM: number,
  arcDeg: number,
  weapon: { damage: number; ap: number; coreMul: number },
  sourceId?: string,
): void {
  for (const hit of enemies.meleeHits(origin, forward, rangeM, arcDeg)) {
    if (hit.part === 'core') {
      enemies.applyCoreDamage(hit.actorId, weapon.damage * weapon.coreMul * hit.markMul, hit.position, sourceId);
    } else {
      const efficiency = armorEfficiency(tuning, penetration(weapon.ap, hit.armorValue));
      enemies.applyPlateDamage(hit.actorId, hit.plateId, weapon.damage * efficiency, efficiency, hit.position, sourceId);
    }
  }
}
