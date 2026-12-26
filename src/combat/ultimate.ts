/** The limited strike of a melee weapon: a visible draw, then a cone that only touches enemies. */
import type { EventBus } from '../core/eventBus';
import { FORWARD, rotate, type Quat } from '../core/math';
import type { EnemyPort } from '../core/ports';
import type { InputSnapshot, WeaponData, WitchState } from '../core/types';

const EPS = 1e-9;
/** Pause between two strikes [設計假設]. */
export const ULTIMATE_COOLDOWN_SEC = 1.5;

export interface UltimateContext {
  bus: EventBus;
  enemies: EnemyPort;
  weapon: WeaponData;
}

/** One step. Returns true while drawing, when ordinary swings are held back. */
export function stepUltimate(w: WitchState, look: Quat, input: InputSnapshot, ctx: UltimateContext, dt: number): boolean {
  const data = ctx.weapon.ultimate;
  const state = w.ultimate;
  if (!data || !state) return false;
  state.cooldownSec = state.cooldownSec > dt + EPS ? state.cooldownSec - dt : 0;
  const able = !w.exhausted && w.hp > 0 && (w.flightState === 'CRUISE' || w.flightState === 'BRAKE' || w.flightState === 'BOOST');

  if (state.chargeSec <= 0) {
    if (!input.ultimatePressed || !able || state.usesLeft <= 0 || state.cooldownSec > 0 || w.lunge) return false;
    state.chargeSec = data.chargeSec;
    ctx.bus.emit('ultimate:charging', { actorId: w.actorId });
    return true;
  }
  // An interrupted draw costs no use; an evade only delays it.
  if (w.exhausted || w.hp <= 0) {
    state.chargeSec = 0;
    return false;
  }
  state.chargeSec -= dt;
  if (state.chargeSec > EPS || !able) {
    state.chargeSec = Math.max(state.chargeSec, dt);
    return true;
  }
  state.chargeSec = 0;
  state.usesLeft -= 1;
  state.cooldownSec = ULTIMATE_COOLDOWN_SEC;
  const direction = rotate(look, FORWARD);
  const origin = { ...w.position };
  ctx.enemies.sweep(origin, direction, data.rangeM, data.arcDeg, data);
  ctx.bus.emit('ultimate:released', { actorId: w.actorId, weaponId: ctx.weapon.id, origin, direction, rangeM: data.rangeM, arcDeg: data.arcDeg });
  return true;
}
