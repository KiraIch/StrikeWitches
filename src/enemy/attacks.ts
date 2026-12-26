/** Beam and bolt attacks: telegraph, charge, active and hits on the player (04 §4.4). */
import {
  add,
  angleBetweenDeg,
  cross,
  DEG,
  dot,
  FORWARD,
  length,
  normalize,
  quatFromAxisAngle,
  RIGHT,
  rotate,
  scale,
  sub,
  turnTowards,
  UP,
  type Vec3,
} from '../core/math';
import type { DamagePort } from '../core/ports';
import { nextRandom } from '../core/rng';
import type { AttackState, EnemyAttackData, EnemyState, WitchState } from '../core/types';
import type { EnemyContext } from './enemies';
import { segmentDistance, worldPoint } from './hitbox';

/** Player hurt sphere, 04 §4.4 [設計假設]. */
export const PLAYER_RADIUS_M = 0.9;
/** The shield circle sits this far ahead of the body (02 §2.7). */
const SHIELD_OFFSET_M = 1;
/** Within this angle of the local up axis, the local right axis builds the pattern frame. */
const FRAME_LIMIT_DEG = 5;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const EPS = 1e-9;

const turn = (v: Vec3, axis: Vec3, deg: number): Vec3 => rotate(quatFromAxisAngle(axis, deg), v);

const orthogonal = (v: Vec3, axis: Vec3): Vec3 => normalize(sub(v, scale(axis, dot(v, axis))));

function frameUp(enemy: EnemyState, axis: Vec3): Vec3 {
  let reference = rotate(enemy.orientation, UP);
  const angle = angleBetweenDeg(axis, reference);
  if (angle < FRAME_LIMIT_DEG || angle > 180 - FRAME_LIMIT_DEG) reference = rotate(enemy.orientation, RIGHT);
  return orthogonal(reference, axis);
}

/** Even angles over the full spread; a single beam sits on the axis. */
const fanAngle = (i: number, count: number, spread: number): number =>
  count <= 1 ? 0 : -spread / 2 + (i * spread) / (count - 1);

/** Beam directions of a pattern for the current axis, frame and sweep angle. */
export function beamDirections(data: EnemyAttackData, attack: AttackState): Vec3[] {
  const d0 = attack.axis;
  const up = attack.up;
  const right = normalize(cross(d0, up));
  if (data.pattern === 'fan_sweep') {
    return Array.from({ length: data.count }, (_, i) =>
      turn(turn(d0, up, fanAngle(i, data.count, data.spreadDeg)), up, attack.angleDeg),
    );
  }
  if (data.pattern === 'grid_cross') {
    const half = data.count / 2;
    return Array.from({ length: data.count }, (_, i) => {
      const flat = i < half ? up : right;
      return turn(turn(d0, flat, fanAngle(i % half, half, data.spreadDeg)), d0, attack.angleDeg);
    });
  }
  return [d0];
}

export function startAttack(ctx: EnemyContext, enemy: EnemyState, attackId: string, offset: Vec3, target: Vec3): void {
  const data = ctx.attackData(attackId);
  const axis = normalize(sub(target, worldPoint(enemy, offset)));
  enemy.attack = {
    instanceId: ctx.ids.attack++,
    attackId,
    phase: 'TELEGRAPH',
    timer: data.telegraphSec,
    axis,
    emitterOffsetM: offset,
    up: frameUp(enemy, axis),
    angleDeg: 0,
    spinSign: 1,
    shotsFired: 0,
    cutSec: 0,
    cutBeams: [],
    beams: [],
  };
  updateBeams(enemy, data);
  announce(ctx, enemy, 'TELEGRAPH');
}

function announce(ctx: EnemyContext, enemy: EnemyState, phase: AttackState['phase'] | 'COOLDOWN'): void {
  const a = enemy.attack!;
  ctx.bus.emit('enemy:attackPhaseChanged', {
    actorId: enemy.actorId,
    attackInstanceId: a.instanceId,
    attackId: a.attackId,
    phase,
  });
}

function updateBeams(enemy: EnemyState, data: EnemyAttackData): void {
  const attack = enemy.attack!;
  if (data.kind !== 'beam') {
    // Bolt attacks only show their axis while warning.
    attack.beams =
      attack.phase === 'ACTIVE' ? [] : [{ origin: worldPoint(enemy, attack.emitterOffsetM), direction: attack.axis, lengthM: data.rangeM }];
    return;
  }
  const origin = worldPoint(enemy, attack.emitterOffsetM);
  attack.beams = beamDirections(data, attack).map((direction) => ({ origin, direction, lengthM: data.rangeM }));
}

/** Direction of one bolt: random inside the cone, or a golden-angle spiral over the sphere. */
function boltDirection(ctx: EnemyContext, data: EnemyAttackData, attack: AttackState, index: number): Vec3 {
  const d0 = attack.axis;
  const up = attack.up;
  const right = normalize(cross(d0, up));
  const around = (angle: number, radial: number, along: number) =>
    normalize(add(scale(d0, along), add(scale(up, radial * Math.cos(angle)), scale(right, radial * Math.sin(angle)))));
  if (data.pattern === 'radial') {
    const along = data.count <= 1 ? 1 : 1 - (2 * index) / (data.count - 1);
    return around(index * GOLDEN_ANGLE, Math.sqrt(Math.max(0, 1 - along * along)), along);
  }
  const cone = (data.spreadDeg / 2) * DEG;
  const off = cone * Math.sqrt(nextRandom(ctx.rng));
  return around(2 * Math.PI * nextRandom(ctx.rng), Math.sin(off), Math.cos(off));
}

function fireBolts(ctx: EnemyContext, enemy: EnemyState, data: EnemyAttackData, elapsed: number): void {
  const attack = enemy.attack!;
  while (attack.shotsFired < data.count && elapsed >= attack.shotsFired * data.intervalSec - EPS) {
    const bolt = ctx.bolts.acquire();
    bolt.ownerId = enemy.actorId;
    bolt.position = worldPoint(enemy, attack.emitterOffsetM);
    bolt.velocity = scale(boltDirection(ctx, data, attack, attack.shotsFired), data.speedMps);
    bolt.traveledM = 0;
    bolt.rangeM = data.rangeM;
    bolt.damage = data.damage;
    bolt.radiusM = data.widthM / 2;
    bolt.fadeSec = 0;
    attack.shotsFired += 1;
  }
}

/** Advances the running attack of one enemy. Returns true when it just finished. */
export function advanceAttack(ctx: EnemyContext, enemy: EnemyState, target: Vec3, dt: number): boolean {
  const attack = enemy.attack!;
  const data = ctx.attackData(attack.attackId);
  const toTarget = () => normalize(sub(target, worldPoint(enemy, attack.emitterOffsetM)));
  attack.timer -= dt;

  if (attack.phase === 'TELEGRAPH') {
    attack.axis = turnTowards(attack.axis, toTarget(), data.trackDegPerSec * dt);
    attack.up = frameUp(enemy, attack.axis);
    if (attack.timer <= EPS) {
      attack.phase = 'CHARGE';
      attack.timer = data.chargeSec;
      attack.spinSign = nextRandom(ctx.rng) < 0.5 ? -1 : 1;
      announce(ctx, enemy, 'CHARGE');
    }
  } else if (attack.phase === 'CHARGE') {
    if (attack.timer <= EPS) {
      attack.phase = 'ACTIVE';
      attack.timer = data.activeSec;
      announce(ctx, enemy, 'ACTIVE');
      if (data.kind === 'bolt') fireBolts(ctx, enemy, data, 0);
    }
  } else {
    if (data.pattern === 'single_track') {
      attack.axis = turnTowards(attack.axis, toTarget(), data.sweepDegPerSec * dt);
    } else if (data.kind === 'beam') attack.angleDeg += data.sweepDegPerSec * attack.spinSign * dt;
    if (data.kind === 'bolt') fireBolts(ctx, enemy, data, data.activeSec - attack.timer);
    if (attack.timer <= EPS) {
      announce(ctx, enemy, 'COOLDOWN');
      enemy.attackCooldowns[attack.attackId] = data.cooldownSec;
      enemy.attack = null;
      return true;
    }
  }
  updateBeams(enemy, data);
  return false;
}

/** Step 7: beam and bolt hits on the player. Damage goes through the DamagePort only. */
export function resolveEnemyHits(ctx: EnemyContext, w: WitchState, damage: DamagePort, halfAngleDeg: number, dt: number): void {
  const forward = rotate(w.orientation, FORWARD);
  for (const enemy of ctx.list) {
    const attack = enemy.attack;
    if (!enemy.alive || !attack || attack.phase !== 'ACTIVE') continue;
    const data = ctx.attackData(attack.attackId);
    if (data.kind !== 'beam') continue;
    let toSource: Vec3 | null = null;
    const cut = attack.cutSec > EPS;
    if (cut) attack.cutSec -= dt;
    for (const [index, beam] of attack.beams.entries()) {
      const { distance, along } = segmentDistance(w.position, beam.origin, beam.direction, beam.lengthM);
      // A cut beam ends at the player's position and hurts nobody there (02 §2.10).
      if (cut && attack.cutBeams.includes(index)) {
        beam.lengthM = Math.min(beam.lengthM, Math.max(0, along - SHIELD_OFFSET_M));
        continue;
      }
      if (distance > data.widthM / 2 + PLAYER_RADIUS_M) continue;
      const back = scale(beam.direction, -1);
      // Overlapping beams of one attack only count once per step.
      toSource ??= back;
      // A raised shield facing the beam ends it on the shield.
      if (w.shieldState === 'UP' && angleBetweenDeg(forward, back) <= halfAngleDeg) {
        beam.lengthM = Math.max(0, along - SHIELD_OFFSET_M);
        toSource = back;
      }
    }
    if (toSource) {
      damage.applyToActor(w.actorId, data.damage * ctx.damageMul * dt, { sourceId: enemy.actorId, toSource });
    }
  }

  for (const bolt of ctx.bolts.items) {
    if (!bolt.active) continue;
    const step = scale(bolt.velocity, dt);
    const span = length(step);
    if (bolt.fadeSec > 0) {
      bolt.fadeSec -= dt;
      bolt.position = add(bolt.position, step);
      if (bolt.fadeSec <= EPS) ctx.bolts.release(bolt);
      continue;
    }
    const direction = normalize(step);
    const { distance } = segmentDistance(w.position, bolt.position, direction, span);
    if (distance <= bolt.radiusM + PLAYER_RADIUS_M) {
      damage.applyToActor(w.actorId, bolt.damage * ctx.damageMul, { sourceId: bolt.ownerId, toSource: scale(direction, -1) });
      ctx.bolts.release(bolt);
      continue;
    }
    bolt.position = add(bolt.position, step);
    bolt.traveledM += span;
    if (bolt.traveledM > bolt.rangeM) ctx.bolts.release(bolt);
  }
}
