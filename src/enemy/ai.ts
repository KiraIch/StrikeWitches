/** Step 3 of 01 §1.5: enemy movement, attack choice and attack timing (04 §4.3). */
import {
  add,
  clampLength,
  cross,
  length,
  FORWARD,
  normalize,
  quatLookAt,
  rotate,
  scale,
  sub,
  turnTowards,
  RIGHT,
  UP,
  v3,
  type Vec3,
} from '../core/math';
import { nextRandom } from '../core/rng';
import type { EnemyData, EnemyState, WitchState } from '../core/types';
import { advanceAttack, startAttack } from './attacks';
import type { EnemyContext } from './enemies';
import { toVec } from './hitbox';

/** No attack right after a wave appears (04 §4.3). */
const SPAWN_GRACE_SEC = 2;
/** After one attack, another of the same enemy waits this long (04 §4.4). */
const ATTACK_GAP_SEC = 1;
/** Enemies never fly into the sea. */
const MIN_ALTITUDE_M = 30;
/** A fortress stops this close to the centre axis. */
const ANCHOR_M = 10;

function ringPoint(enemy: EnemyState, data: EnemyData, center: Vec3, axis: Vec3): Vec3 {
  const helper = Math.abs(axis.y) < 0.9 ? UP : RIGHT;
  const u = normalize(cross(axis, helper));
  const v = cross(axis, u);
  return add(
    center,
    scale(add(scale(u, Math.cos(enemy.ringAngle)), scale(v, Math.sin(enemy.ringAngle))), data.preferredRangeM),
  );
}

function move(enemy: EnemyState, data: EnemyData, w: WitchState, dt: number): void {
  const toPlayer = sub(w.position, enemy.position);
  const forward = rotate(enemy.orientation, FORWARD);
  if (data.behavior === 'fortress') {
    const toAxis = v3(-enemy.position.x, enemy.spawnY - enemy.position.y, -enemy.position.z);
    const desired = length(toAxis) > ANCHOR_M ? scale(normalize(toAxis), data.speedMps) : v3();
    enemy.velocity = add(enemy.velocity, clampLength(sub(desired, enemy.velocity), data.accelMps2 * dt));
    enemy.orientation = quatLookAt(turnTowards(forward, normalize(toPlayer), data.turnRateDegPerSec * dt));
  } else {
    let desired = toPlayer;
    if (enemy.aiState !== 'APPROACH' && data.behavior !== 'strafe_pass') {
      enemy.ringAngle += (data.speedMps / data.preferredRangeM) * dt;
      desired = sub(ringPoint(enemy, data, w.position, data.behavior === 'swarm' ? enemy.ringAxis : UP), enemy.position);
    } else if (enemy.aiState === 'REPOSITION') desired = forward;
    const heading = turnTowards(forward, normalize(desired), data.turnRateDegPerSec * dt);
    const speed = Math.min(data.speedMps, length(enemy.velocity) + data.accelMps2 * dt);
    enemy.orientation = quatLookAt(heading);
    enemy.velocity = scale(heading, speed);
  }
  enemy.position = add(enemy.position, scale(enemy.velocity, dt));
  if (enemy.position.y < MIN_ALTITUDE_M) enemy.position.y = MIN_ALTITUDE_M;
}

function think(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, distance: number, dt: number): void {
  const ai = ctx.tuning.ai;
  if (enemy.aiState === 'APPROACH') {
    if (distance <= data.preferredRangeM * ai.engageRangeMul) enemy.aiState = 'ENGAGE';
    return;
  }
  if (enemy.aiState === 'REPOSITION') {
    enemy.aiTimer -= dt;
    if (enemy.aiTimer <= 0) enemy.aiState = 'ENGAGE';
  }
  if (data.behavior === 'strafe_pass' && enemy.aiState === 'ENGAGE' && distance < ai.breakAwayM) {
    enemy.aiState = 'REPOSITION';
    enemy.aiTimer = ai.repositionSec;
  }
  if (enemy.aiState === 'ENGAGE' && distance > data.preferredRangeM * ai.disengageRangeMul) enemy.aiState = 'APPROACH';
}

function usableAttacks(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, distance: number) {
  const coreRatio = enemy.core && data.core ? enemy.core.hp / (data.core.hp * ctx.hpMul) : 1;
  return data.attacks.filter(
    (a) =>
      (enemy.attackCooldowns[a.attackId] ?? 0) <= 0 &&
      distance <= ctx.attackData(a.attackId).rangeM &&
      (a.enableWhenCoreHpBelow >= 1 || coreRatio <= a.enableWhenCoreHpBelow),
  );
}

/** Longest-waiting enemies take the free attack tokens; a fortress needs none. */
function chooseAttacks(ctx: EnemyContext, w: WitchState, dt: number): void {
  if (w.hp <= 0) return;
  const exempt = (e: EnemyState) => ctx.enemyData(e.defId).behavior === 'fortress';
  let busy = ctx.list.filter((e) => e.alive && e.attack && !exempt(e)).length;
  const ready = ctx.list
    .filter((e) => e.alive && !e.attack && e.aiState === 'ENGAGE' && e.age >= SPAWN_GRACE_SEC && e.attackLock <= 0)
    .map((enemy) => {
      const data = ctx.enemyData(enemy.defId);
      return { enemy, usable: usableAttacks(ctx, enemy, data, length(sub(w.position, enemy.position))) };
    })
    .filter((c) => c.usable.length > 0);
  for (const c of ready) c.enemy.waitSec += dt;
  ready.sort((a, b) => b.enemy.waitSec - a.enemy.waitSec);
  for (const { enemy, usable } of ready) {
    if (!exempt(enemy)) {
      if (busy >= ctx.tuning.ai.attackTokenCount) continue;
      busy++;
    }
    let roll = nextRandom(ctx.rng) * usable.reduce((sum, a) => sum + a.weight, 0);
    const pick = usable.find((a) => (roll -= a.weight) <= 0) ?? usable[usable.length - 1]!;
    enemy.waitSec = 0;
    startAttack(ctx, enemy, pick.attackId, toVec(pick.emitterOffsetM), w.position);
  }
}

/** Keeps enemies of the same type apart. */
function separate(ctx: EnemyContext): void {
  const min = ctx.tuning.ai.separationM;
  const alive = ctx.list.filter((e) => e.alive);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i]!;
      const b = alive[j]!;
      if (a.defId !== b.defId) continue;
      const gap = sub(b.position, a.position);
      const d = length(gap);
      if (d >= min) continue;
      const push = scale(d > 1e-6 ? normalize(gap) : RIGHT, (min - d) / 2);
      a.position = sub(a.position, push);
      b.position = add(b.position, push);
    }
  }
}

export function stepEnemyAi(ctx: EnemyContext, w: WitchState, dt: number): void {
  for (const enemy of ctx.list) {
    if (!enemy.alive) continue;
    const data = ctx.enemyData(enemy.defId);
    enemy.age += dt;
    enemy.attackLock = Math.max(0, enemy.attackLock - dt);
    for (const id of Object.keys(enemy.attackCooldowns)) {
      enemy.attackCooldowns[id] = Math.max(0, enemy.attackCooldowns[id]! - dt);
    }
    think(ctx, enemy, data, length(sub(w.position, enemy.position)), dt);
    move(enemy, data, w, dt);
    if (enemy.attack && advanceAttack(ctx, enemy, w.position, dt)) {
      enemy.attackLock = ATTACK_GAP_SEC;
      if (data.behavior === 'swarm') {
        // Move to another point on the ring, 60–120 degrees away.
        enemy.ringAngle += ((60 + 60 * nextRandom(ctx.rng)) * Math.PI) / 180;
        enemy.aiState = 'REPOSITION';
        enemy.aiTimer = ctx.tuning.ai.repositionSec;
      }
    }
  }
  separate(ctx);
  chooseAttacks(ctx, w, dt);
}
