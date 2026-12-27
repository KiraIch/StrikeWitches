/**
 * Assault dash shared by close-range inherent magics: target choice, steering, contact against the
 * enemy's real parts and the impact. Flight does the movement [設計假設].
 */
import { add, angleBetweenDeg, FORWARD, length, normalize, rotate, scale, sub, type Quat, type Vec3 } from '../core/math';
import type { EnemyPort, MeleeHit } from '../core/ports';
import type { DashData, Tuning, WitchState } from '../core/types';
import { armorEfficiency, penetration } from './formulas';

const EPS = 1e-9;
/** Half angle of the contact test: everything in front of the shield. */
const CONTACT_ARC_DEG = 180;

export interface DashContext {
  enemies: EnemyPort;
  tuning: Tuning;
}

/** The locked enemy, else what the crosshair is on, else the nearest to it inside the cone. */
function chooseTarget(w: WitchState, look: Vec3, data: DashData, enemies: EnemyPort): { targetId: string | null; homing: boolean } {
  const locked = w.lockTargetId;
  if (locked) {
    const surface = enemies.surfaceDistance(locked, w.position);
    if (surface !== null && surface <= data.maxDistanceM) return { targetId: locked, homing: true };
  }
  // Straight at the aimed part, so a large enemy is hit where the crosshair is.
  const [aimed] = enemies.raycast(w.position, look, data.maxDistanceM);
  if (aimed) return { targetId: aimed.actorId, homing: false };
  let best: string | null = null;
  let bestScore = Infinity;
  for (const t of enemies.targets()) {
    const to = sub(t.position, w.position);
    const distance = length(to);
    if (distance - t.radiusM > data.maxDistanceM) continue;
    const spread = distance > t.radiusM ? (Math.asin(t.radiusM / distance) * 180) / Math.PI : 180;
    const angle = angleBetweenDeg(look, to);
    if (angle - spread > data.coneDeg || angle > 90) continue;
    if (angle < bestScore) {
      best = t.actorId;
      bestScore = angle;
    }
  }
  return { targetId: best, homing: best !== null };
}

export function startDash(w: WitchState, look: Quat, data: DashData, enemies: EnemyPort): void {
  const forward = rotate(look, FORWARD);
  const { targetId, homing } = chooseTarget(w, forward, data, enemies);
  w.lunge = null;
  w.dash = { data, targetId, homing, direction: forward, traveledM: 0, stepM: 0 };
}

function impact(w: WitchState, hit: MeleeHit, ctx: DashContext): void {
  const { data, direction } = w.dash!;
  if (hit.part === 'core') {
    ctx.enemies.applyCoreDamage(hit.actorId, data.damage * data.coreMul * hit.markMul, hit.position);
    return;
  }
  const efficiency = armorEfficiency(ctx.tuning, penetration(data.ap, hit.armorValue));
  const broke = ctx.enemies.applyPlateDamage(hit.actorId, hit.plateId, data.damage * efficiency, efficiency, hit.position);
  if (!broke) return;
  // The shield punches on into the core only when nothing whole (plate or cloud) is left in the way.
  const core = ctx.enemies
    .raycast(w.position, direction, data.hitRadiusM + data.pierceDepthM)
    .find((h) => h.actorId === hit.actorId && !h.regenerating);
  if (core?.part === 'core' && !core.coreHidden) {
    ctx.enemies.applyCoreDamage(core.actorId, data.damage * data.coreMul * core.markMul, add(w.position, scale(direction, core.distance)));
  }
}

/** One step before flight moves. `dt` is the movement time step. */
export function stepDash(w: WitchState, ctx: DashContext, dt: number): void {
  const dash = w.dash;
  if (!dash) return;
  const { data } = dash;
  if (w.exhausted || w.hp <= 0 || dash.traveledM >= data.maxDistanceM - EPS) {
    w.dash = null;
    // A miss drops back to cruise speed, so the dash does not carry on across the map.
    const speed = length(w.velocity);
    if (speed > w.derived.maxSpeedMps) w.velocity = scale(w.velocity, w.derived.maxSpeedMps / speed);
    return;
  }
  if (dash.homing && dash.targetId) {
    const point = ctx.enemies.aimPoint(dash.targetId, w.position);
    if (point) dash.direction = normalize(sub(point, w.position));
    else dash.homing = false;
  }
  if (data.boltClearRadiusM > 0) ctx.enemies.clearBolts(w.position, data.boltClearRadiusM);
  // The last step is a full one: a shortened step would leave flight with almost no speed.
  const step = data.speedMps * dt;
  const hits = ctx.enemies.meleeHits(w.position, dash.direction, step + data.hitRadiusM, CONTACT_ARC_DEG);
  const hit = hits.sort((a, b) => a.distance - b.distance)[0];
  if (hit) {
    // Stop short of the hull and bounce off, so the model is never entered.
    w.position = add(w.position, scale(dash.direction, Math.max(0, hit.distance - data.hitRadiusM)));
    impact(w, hit, ctx);
    w.velocity = scale(dash.direction, -data.recoilMps);
    w.dash = null;
    return;
  }
  dash.stepM = step;
  dash.traveledM += step;
}

/** Damage multiplier of the dash guard for a source in direction `toSource`. */
export function dashGuardMul(w: WitchState, toSource: Vec3): number {
  const dash = w.dash;
  if (!dash) return 1;
  return angleBetweenDeg(dash.direction, toSource) <= dash.data.guardHalfAngleDeg ? dash.data.guardDamageMul : 1;
}
