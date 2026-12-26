/** Melee magic weapons: swing timing, dash, hit, bolt clearing and beam cutting (02 §2.10). */
import type { EventBus } from '../core/eventBus';
import { add, clampLength, FORWARD, length, normalize, rotate, scale, sub, type Vec3 } from '../core/math';
import type { EnemyPort, MagicPort } from '../core/ports';
import type { InputSnapshot, MeleeData, Tuning, WeaponData, WitchState } from '../core/types';
import { armorEfficiency, penetration } from '../stats/formulas';

const EPS = 1e-9;
/** A dash stops this share of the reach short of the target. */
const STOP_RATIO = 0.8;
/** Slack on the dash time limit, for targets that keep moving away [設計假設]. */
const LUNGE_SLACK = 1.5;

export interface MeleeContext {
  tuning: Tuning;
  bus: EventBus;
  magic: MagicPort;
  enemies: EnemyPort;
  weapon: WeaponData;
}

/** Where the dash has to go so the target's surface is STOP_RATIO × reach away, or null. */
function dashPoint(w: WitchState, targetId: string, melee: MeleeData, ctx: MeleeContext): Vec3 | null {
  const target = ctx.enemies.targets().find((t) => t.actorId === targetId);
  const surface = ctx.enemies.surfaceDistance(targetId, w.position);
  if (!target || surface === null) return null;
  const toTarget = normalize(sub(target.position, w.position));
  return add(w.position, scale(toTarget, surface - melee.rangeM * STOP_RATIO));
}

function swing(w: WitchState, melee: MeleeData, ctx: MeleeContext, targetId: string | null): void {
  const t = ctx.tuning;
  const origin = w.position;
  const target = targetId ? ctx.enemies.targets().find((e) => e.actorId === targetId) : undefined;
  const forward = target ? normalize(sub(target.position, origin)) : rotate(w.orientation, FORWARD);
  ctx.bus.emit('melee:swung', { actorId: w.actorId, weaponId: ctx.weapon.id, origin, direction: forward });

  for (const hit of ctx.enemies.meleeHits(origin, forward, melee.rangeM, melee.arcDeg)) {
    if (hit.part === 'core') {
      ctx.enemies.applyCoreDamage(hit.actorId, melee.damage * melee.coreMul * hit.markMul, hit.position);
    } else {
      const efficiency = armorEfficiency(t, penetration(melee.ap, hit.armorValue));
      ctx.enemies.applyPlateDamage(hit.actorId, hit.plateId, melee.damage * efficiency, efficiency, hit.position);
    }
  }
  if (melee.clearsBolts) {
    const count = ctx.enemies.clearBolts(origin, melee.clearRadiusM);
    if (count > 0) ctx.bus.emit('melee:boltsCleared', { actorId: w.actorId, center: origin, count });
  }
  if (melee.beamCutSec > 0) {
    const reach = Math.max(melee.rangeM, melee.clearRadiusM);
    ctx.enemies.cutBeams(origin, forward, melee.arcDeg, reach, melee.beamCutSec);
  }
}

/** One step of the secondary slot when it holds a melee weapon. `dt` is the weapon time step. */
export function stepMelee(w: WitchState, input: InputSnapshot, ctx: MeleeContext, dt: number): void {
  const melee = ctx.weapon.melee;
  const state = w.weapons.secondary;
  if (!melee || !state) return;
  state.swingTimer = state.swingTimer > dt + EPS ? state.swingTimer - dt : 0;

  const able = w.flightState === 'CRUISE' || w.flightState === 'BRAKE' || w.flightState === 'BOOST';
  const lunge = w.lunge;
  if (lunge) {
    const point = dashPoint(w, lunge.targetId, melee, ctx);
    const surface = point ? ctx.enemies.surfaceDistance(lunge.targetId, w.position)! : 0;
    if (point && surface > melee.rangeM * STOP_RATIO + 0.5 && lunge.timeLeft > 0 && !w.exhausted) {
      lunge.point = point;
      return;
    }
    w.lunge = null;
    w.velocity = clampLength(w.velocity, w.derived.maxSpeedMps);
    if (able) swing(w, melee, ctx, lunge.targetId);
    return;
  }

  if (!input.fireSecondary || state.swingTimer > 0 || !able || w.exhausted) return;
  if (!ctx.magic.trySpend(w.actorId, melee.mpPerSwing, 'melee')) return;
  state.swingTimer = melee.swingSec;

  const locked = w.lockTargetId;
  const surface = locked ? ctx.enemies.surfaceDistance(locked, w.position) : null;
  const inDashRange = surface !== null && surface <= melee.rangeM + melee.lungeM;
  // A swing that emptied the MP pool still happens, but without a dash.
  if (locked && inDashRange && surface > melee.rangeM * STOP_RATIO && !w.exhausted && ctx.tuning.combat.meleeLungeSpeedMps > 0) {
    const point = dashPoint(w, locked, melee, ctx);
    if (point) {
      const time = (length(sub(point, w.position)) / ctx.tuning.combat.meleeLungeSpeedMps) * LUNGE_SLACK + 0.1;
      w.lunge = { targetId: locked, point, timeLeft: time };
      return;
    }
  }
  swing(w, melee, ctx, inDashRange ? locked : null);
}
