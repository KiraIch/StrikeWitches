import type { Vec3 } from '../core/math';
import type { EnemyState, WitchState } from '../core/types';

/** Enemies a detection magic reports, nearest first. A disguised one is a blind spot (04 §4.0); a cloaked one still answers (11 §1). */
export function senseContacts(
  enemies: readonly EnemyState[],
  at: Vec3,
  sense: NonNullable<WitchState['sense']>,
): { enemy: EnemyState; distanceM: number }[] {
  return enemies
    .filter((e) => !e.disguised || e.cloakSec !== null)
    .map((enemy) => ({
      enemy,
      distanceM: Math.hypot(enemy.position.x - at.x, enemy.position.y - at.y, enemy.position.z - at.z),
    }))
    .filter((c) => c.distanceM <= sense.rangeM)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, sense.count);
}
