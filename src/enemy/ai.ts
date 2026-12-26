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
import type { ConvoyShip, EnemyData, EnemyState, WitchState } from '../core/types';
import { advanceAttack, startAttack } from './attacks';
import { phaseOf, reveal, type EnemyContext } from './enemies';
import { coreDataOf, toVec } from './hitbox';

/** No attack right after a wave appears (04 §4.3). */
const SPAWN_GRACE_SEC = 2;
/** After one attack, another of the same enemy waits this long (04 §4.4). */
const ATTACK_GAP_SEC = 1;
/** Enemies never fly into the sea. */
const MIN_ALTITUDE_M = 30;
/** A fortress stops this close to the centre axis. */
const ANCHOR_M = 10;
/** A bomber circles this far above and around the convoy (04 §4.3). */
const CONVOY_ALTITUDE_M = 400;
const CONVOY_RING_M = 600;

const ships = (ctx: EnemyContext) => ctx.convoy.filter((s) => s.alive);

function nearest(list: ConvoyShip[], from: Vec3): ConvoyShip | null {
  let best: ConvoyShip | null = null;
  for (const s of list) {
    if (!best || length(sub(s.position, from)) < length(sub(best.position, from))) best = s;
  }
  return best;
}

/** Point a convoy bomber works around, or null when there is no convoy left. */
function convoyCentre(ctx: EnemyContext, data: EnemyData): Vec3 | null {
  if (data.behavior !== 'bomber_run') return null;
  const alive = ships(ctx);
  if (alive.length === 0) return null;
  const sum = alive.reduce((a, s) => add(a, s.position), v3());
  return add(scale(sum, 1 / alive.length), v3(0, CONVOY_ALTITUDE_M, 0));
}

function ringPoint(enemy: EnemyState, radius: number, center: Vec3, axis: Vec3): Vec3 {
  const helper = Math.abs(axis.y) < 0.9 ? UP : RIGHT;
  const u = normalize(cross(axis, helper));
  const v = cross(axis, u);
  return add(
    center,
    scale(add(scale(u, Math.cos(enemy.ringAngle)), scale(v, Math.sin(enemy.ringAngle))), radius),
  );
}

/** A bomb run heads for the point above its target at its own height. */
function runTarget(ctx: EnemyContext, enemy: EnemyState, w: WitchState): Vec3 {
  const at = (nearest(ships(ctx), enemy.position) ?? w).position;
  return v3(at.x, enemy.spawnY, at.z);
}

function move(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, w: WitchState, dt: number): void {
  const toPlayer = sub(w.position, enemy.position);
  const forward = rotate(enemy.orientation, FORWARD);
  if (data.behavior === 'fortress') {
    const toAxis = v3(-enemy.position.x, enemy.spawnY - enemy.position.y, -enemy.position.z);
    const desired = length(toAxis) > ANCHOR_M ? scale(normalize(toAxis), data.speedMps) : v3();
    enemy.velocity = add(enemy.velocity, clampLength(sub(desired, enemy.velocity), data.accelMps2 * dt));
    enemy.orientation = quatLookAt(turnTowards(forward, normalize(toPlayer), data.turnRateDegPerSec * (phaseOf(data, enemy)?.turnRateMul ?? 1) * dt));
  } else {
    const centre = convoyCentre(ctx, data);
    let desired = centre ? sub(centre, enemy.position) : toPlayer;
    if (data.behavior === 'bomb_run') {
      desired = enemy.aiState === 'REPOSITION' ? forward : sub(runTarget(ctx, enemy, w), enemy.position);
    } else if (enemy.aiState !== 'APPROACH' && data.behavior !== 'strafe_pass') {
      const radius = centre ? CONVOY_RING_M : data.preferredRangeM;
      enemy.ringAngle += (data.speedMps / radius) * dt;
      const axis = data.behavior === 'swarm' ? enemy.ringAxis : UP;
      desired = sub(ringPoint(enemy, radius, centre ?? w.position, axis), enemy.position);
    } else if (enemy.aiState === 'REPOSITION') desired = forward;
    const heading = turnTowards(forward, normalize(desired), data.turnRateDegPerSec * (phaseOf(data, enemy)?.turnRateMul ?? 1) * dt);
    const speed = Math.min(data.speedMps, length(enemy.velocity) + data.accelMps2 * dt);
    enemy.orientation = quatLookAt(heading);
    enemy.velocity = scale(heading, speed);
  }
  enemy.position = add(enemy.position, scale(enemy.velocity, dt));
  if (enemy.position.y < MIN_ALTITUDE_M) enemy.position.y = MIN_ALTITUDE_M;
}

function think(
  ctx: EnemyContext,
  enemy: EnemyState,
  data: EnemyData,
  distance: number,
  runOffset: Vec3,
  dt: number,
): void {
  const ai = ctx.tuning.ai;
  if (enemy.aiState === 'APPROACH') {
    if (distance <= data.preferredRangeM * ai.engageRangeMul) enemy.aiState = 'ENGAGE';
    return;
  }
  if (enemy.aiState === 'REPOSITION') {
    enemy.aiTimer -= dt;
    if (enemy.aiTimer <= 0) enemy.aiState = 'ENGAGE';
  }
  const passed =
    (data.behavior === 'strafe_pass' && distance < ai.breakAwayM) ||
    (data.behavior === 'bomb_run' && Math.hypot(runOffset.x, runOffset.z) < ai.breakAwayM);
  if (passed && enemy.aiState === 'ENGAGE') {
    enemy.aiState = 'REPOSITION';
    enemy.aiTimer = ai.repositionSec;
  }
  if (enemy.aiState === 'ENGAGE' && distance > data.preferredRangeM * ai.disengageRangeMul) enemy.aiState = 'APPROACH';
}

function usableAttacks(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, distance: number) {
  const core = coreDataOf(data, enemy);
  const coreRatio = enemy.core && core ? enemy.core.hp / (core.hp * ctx.hpMul) : 1;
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
    .filter((e) => e.alive && !e.attack && !e.disguised && e.aiState === 'ENGAGE' && e.age >= SPAWN_GRACE_SEC && e.attackLock <= 0)
    .map((enemy) => {
      const data = ctx.enemyData(enemy.defId);
      // A fortress only ever goes for the player (04 §4.3).
      const ship = exempt(enemy) ? null : nearest(ships(ctx), enemy.position);
      const usable = (to: Vec3) => usableAttacks(ctx, enemy, data, length(sub(to, enemy.position)));
      return { enemy, ship, atPlayer: usable(w.position), atShip: ship ? usable(ship.position) : [] };
    })
    .filter((c) => c.atPlayer.length > 0 || c.atShip.length > 0);
  for (const c of ready) c.enemy.waitSec += dt;
  ready.sort((a, b) => b.enemy.waitSec - a.enemy.waitSec);
  for (const { enemy, ship, atPlayer, atShip } of ready) {
    if (!exempt(enemy)) {
      if (busy >= (ctx.attackTokens ?? ctx.tuning.ai.attackTokenCount)) continue;
      busy++;
    }
    const wantsShip = atShip.length > 0 && nextRandom(ctx.rng) < ctx.tuning.ai.convoyTargetRatio;
    const toShip = wantsShip || atPlayer.length === 0;
    const usable = toShip ? atShip : atPlayer;
    let roll = nextRandom(ctx.rng) * usable.reduce((sum, a) => sum + a.weight, 0);
    const pick = usable.find((a) => (roll -= a.weight) <= 0) ?? usable[usable.length - 1]!;
    enemy.waitSec = 0;
    const target = toShip ? ship! : w;
    startAttack(ctx, enemy, pick.attackId, toVec(pick.emitterOffsetM), target);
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
    const reveals = data.traits.disguise?.revealRangeM ?? 0;
    if (enemy.disguised && length(sub(w.position, enemy.position)) <= reveals) reveal(enemy);
    enemy.attackLock = Math.max(0, enemy.attackLock - dt);
    for (const id of Object.keys(enemy.attackCooldowns)) {
      enemy.attackCooldowns[id] = Math.max(0, enemy.attackCooldowns[id]! - dt);
    }
    const centre = convoyCentre(ctx, data);
    const runOffset = sub(runTarget(ctx, enemy, w), enemy.position);
    // A convoy bomber measures its range to the convoy it circles.
    const distance = centre ? length(sub(centre, enemy.position)) : length(sub(w.position, enemy.position));
    think(ctx, enemy, data, distance, runOffset, dt);
    move(ctx, enemy, data, w, dt);
    // A sunk ship no longer moves, so its attack keeps aiming at where it went down.
    const target = ctx.convoy.find((s) => s.actorId === enemy.attack?.targetId) ?? w;
    if (enemy.attack && advanceAttack(ctx, enemy, target.position, dt)) {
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
