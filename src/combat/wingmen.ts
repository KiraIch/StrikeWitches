/** Companions: they hold formation, pick the locked or nearest enemy and fire short bursts (11 §2) [設計假設]. */
import {
  add, angleBetweenDeg, clampLength, FORWARD, length, normalize, quatFromAxisAngle, quatIdentity, quatLookAt, RIGHT, rotate, scale, sub, turnTowards, UP, v3,
  type Vec3,
} from '../core/math';
import { WING_PREFIX, type EnemyPort, type EnemySummary } from '../core/ports';
import { nextRandom, type RngState } from '../core/rng';
import type { RangedData, Tuning, Wingman, WitchState } from '../core/types';
import type { Registry } from '../data/registry';
import { leadPoint } from './lock';
import { spawnProjectile, type ProjectilePool } from './projectiles';

/** Places beside and a little behind the leader, in body axes. */
const SLOTS: readonly Vec3[] = [v3(-14, 3, 9), v3(14, 3, 9), v3(0, 9, 20)];
const THINK_SEC = 0.6;
/** Further away than this, she rejoins at once (the leader may have been moved). */
const LOST_M = 700;

/** Who flies along: those already joined, the leader's own unit first, a different pair on every mission. */
export function chooseWingmen(registry: Registry, joined: readonly string[], leaderId: string, count: number, turn = 0): string[] {
  const unit = registry.character(leaderId).unit;
  const pool = registry.characters.filter((c) => c.availability === 'mvp' && c.id !== leaderId && joined.includes(c.id) && ['501', '502', '508'].includes(c.unit ?? ''));
  const near = pool.filter((c) => c.unit === unit);
  const rest = pool.filter((c) => c.unit !== unit);
  const shifted = near.map((_, i) => near[(i + turn) % near.length]!);
  return [...shifted, ...rest].slice(0, count).map((c) => c.id);
}

export function createWingmen(ids: readonly string[], leader: WitchState): Wingman[] {
  return ids.slice(0, SLOTS.length).map((characterId, i) => {
    const position = add(leader.position, SLOTS[i]!);
    return {
      actorId: `${WING_PREFIX}${i}`,
      characterId,
      position,
      previous: position,
      orientation: quatIdentity(),
      velocity: v3(),
      targetId: null,
      thinkSec: 0.2 * i,
      shotSec: 1 + 0.5 * i,
      roundsLeft: 0,
    };
  });
}

export interface WingmanContext {
  tuning: Tuning;
  enemies: EnemyPort;
  projectiles: ProjectilePool;
  /** Its own stream: companions never change what the enemies roll. */
  rng: RngState;
  gun(characterId: string): RangedData;
  registry: Pick<Registry, 'ammo'>;
}

function choose(w: Wingman, leader: WitchState, targets: readonly EnemySummary[], rangeM: number): string | null {
  let best: EnemySummary | null = null;
  let bestAt = rangeM;
  for (const t of targets) {
    const d = length(sub(t.position, w.position)) - t.radiusM;
    if (d > rangeM) continue;
    if (t.actorId === leader.lockTargetId) return t.actorId;
    if (d < bestAt) {
      best = t;
      bestAt = d;
    }
  }
  return best?.actorId ?? null;
}

export function stepWingmen(list: readonly Wingman[], leader: WitchState, ctx: WingmanContext, dt: number): void {
  if (list.length === 0) return;
  const k = ctx.tuning.wingman;
  const targets = ctx.enemies.targets();
  list.forEach((w, i) => {
    w.previous = w.position;
    const slot = add(leader.position, rotate(leader.orientation, SLOTS[i]!));
    const gap = sub(slot, w.position);
    if (length(gap) > LOST_M) {
      w.position = w.previous = slot;
      w.velocity = { ...leader.velocity };
    } else {
      w.velocity = add(leader.velocity, clampLength(scale(gap, 1.8), k.catchUpMps));
      w.position = add(w.position, scale(w.velocity, dt));
    }

    w.thinkSec -= dt;
    if (w.thinkSec <= 0) {
      w.thinkSec = THINK_SEC;
      w.targetId = leader.hp > 0 ? choose(w, leader, targets, k.rangeM) : null;
    }
    const target = targets.find((t) => t.actorId === w.targetId);
    const gun = ctx.gun(w.characterId);
    const aim = target && (leadPoint(w.position, ctx.enemies.aimPoint(target.actorId, w.position) ?? target.position, target.velocity, gun.muzzleVelocityMps) ?? target.position);
    const facing = rotate(w.orientation, FORWARD);
    const wanted = aim ? normalize(sub(aim, w.position)) : rotate(leader.orientation, FORWARD);
    w.orientation = quatLookAt(turnTowards(facing, wanted, k.turnRateDegPerSec * dt));

    w.shotSec -= dt;
    if (!aim || w.shotSec > 0 || angleBetweenDeg(rotate(w.orientation, FORWARD), wanted) > k.aimConeDeg) return;
    if (w.roundsLeft === 0) w.roundsLeft = k.burstRounds;
    const off = () => (nextRandom(ctx.rng) - 0.5) * k.spreadDeg;
    const direction = normalize(rotate(quatFromAxisAngle(UP, off()), rotate(quatFromAxisAngle(RIGHT, off()), wanted)));
    spawnProjectile(
      ctx.projectiles, add(w.position, scale(wanted, 1.5)), direction,
      { ...gun, damage: gun.damage * k.damageMul, blastRadiusM: 0 }, ctx.registry.ammo('ball'), 1, w.actorId,
    );
    w.roundsLeft -= 1;
    w.shotSec = w.roundsLeft > 0 ? 60 / gun.fireRateRpm : k.burstGapSec;
  });
}
