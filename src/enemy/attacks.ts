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
import type { AttackState, ConvoyShip, EnemyAttackData, EnemyState, WitchState } from '../core/types';
import type { EnemyContext } from './enemies';
import { rayBox, segmentDistance, worldPoint } from './hitbox';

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
  if (data.pattern === 'ring_spokes') {
    // Spokes of one flat wheel; the target starts in the middle of a gap.
    const gap = 360 / data.count;
    return Array.from({ length: data.count }, (_, i) => turn(d0, up, (i + 0.5) * gap + attack.angleDeg));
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

/** Difficulty scales only the warning, never below 0.35 s (09 A7). */
export const telegraph = (sec: number, mul: number): number => (mul === 1 ? sec : Math.max(0.35, sec * mul));

export function startAttack(
  ctx: EnemyContext,
  enemy: EnemyState,
  attackId: string,
  offset: Vec3,
  target: { actorId: string; position: Vec3 },
): void {
  const data = ctx.attackData(attackId);
  const axis = normalize(sub(target.position, worldPoint(enemy, offset)));
  enemy.attack = {
    instanceId: ctx.ids.attack++,
    attackId,
    phase: 'TELEGRAPH',
    timer: telegraph(data.telegraphSec, ctx.telegraphMul ?? 1),
    axis,
    targetId: target.actorId,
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
  if (data.kind !== 'beam' || data.pattern === 'ram') {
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
  // Rockets leave in the same cone as a burst and steer afterwards.
  const cone = (data.spreadDeg / 2) * DEG;
  const off = cone * Math.sqrt(nextRandom(ctx.rng));
  return around(2 * Math.PI * nextRandom(ctx.rng), Math.sin(off), Math.cos(off));
}

/** Marks the next spot: the first where the target is now, the others around it. */
function markBlast(ctx: EnemyContext, enemy: EnemyState, data: EnemyAttackData, target: Vec3): void {
  const blast = ctx.blasts?.acquire();
  if (!blast) return;
  const off = enemy.attack!.shotsFired === 0 ? 0 : data.scatterM!;
  const jitter = () => off * (2 * nextRandom(ctx.rng) - 1);
  blast.ownerId = enemy.actorId;
  blast.position = { x: target.x + jitter(), y: target.y + jitter() / 2, z: target.z + jitter() };
  blast.radiusM = data.blastRadiusM!;
  blast.timer = blast.totalSec = telegraph(data.fuseSec!, ctx.telegraphMul ?? 1);
  blast.damage = data.damage;
}

function fireBolts(ctx: EnemyContext, enemy: EnemyState, data: EnemyAttackData, elapsed: number, target: Vec3): void {
  if (data.pattern === 'ram') return;
  const attack = enemy.attack!;
  if (data.pattern === 'barrage') {
    while (attack.shotsFired < data.count && elapsed >= attack.shotsFired * data.intervalSec - EPS) {
      markBlast(ctx, enemy, data, target);
      attack.shotsFired += 1;
    }
    return;
  }
  while (attack.shotsFired < data.count && elapsed >= attack.shotsFired * data.intervalSec - EPS) {
    const bolt = ctx.bolts.acquire();
    bolt.ownerId = enemy.actorId;
    bolt.position = worldPoint(enemy, attack.emitterOffsetM);
    bolt.velocity = scale(boltDirection(ctx, data, attack, attack.shotsFired), data.speedMps * (ctx.boltSpeedMul ?? 1));
    bolt.traveledM = 0;
    bolt.rangeM = data.rangeM;
    bolt.damage = data.damage;
    bolt.radiusM = data.widthM / 2;
    bolt.fadeSec = 0;
    bolt.homingDegPerSec = data.pattern === 'rocket_salvo' ? data.homingDegPerSec! : 0;
    bolt.targetId = attack.targetId;
    attack.shotsFired += 1;
  }
}

/** A mirror sends one bolt back to where the flyer is now; it flies straight, so moving on is enough. */
export function reflectBolt(ctx: EnemyContext, enemy: EnemyState, attackId: string, w: WitchState): void {
  const data = ctx.attackData(attackId);
  const bolt = ctx.bolts.acquire();
  bolt.ownerId = enemy.actorId;
  bolt.position = { ...enemy.position };
  bolt.velocity = scale(normalize(sub(w.position, enemy.position)), data.speedMps * (ctx.boltSpeedMul ?? 1));
  bolt.traveledM = 0;
  bolt.rangeM = data.rangeM;
  bolt.damage = data.damage;
  bolt.radiusM = data.widthM / 2;
  bolt.fadeSec = 0;
  bolt.homingDegPerSec = 0;
  bolt.targetId = w.actorId;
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
      if (data.kind === 'bolt') fireBolts(ctx, enemy, data, 0, target);
    }
  } else {
    if (data.pattern === 'single_track') {
      attack.axis = turnTowards(attack.axis, toTarget(), data.sweepDegPerSec * dt);
    } else if (data.kind === 'beam') attack.angleDeg += data.sweepDegPerSec * attack.spinSign * dt;
    if (data.kind === 'bolt') fireBolts(ctx, enemy, data, data.activeSec - attack.timer, target);
    if (attack.timer <= EPS) {
      announce(ctx, enemy, 'COOLDOWN');
      const phase = ctx.enemyData(enemy.defId).phases?.[enemy.phaseIndex];
      enemy.attackCooldowns[attack.attackId] = (data.cooldownSec * (phase?.attackCooldownMul ?? 1)) / (ctx.fireRateMul ?? 1);
      enemy.attack = null;
      return true;
    }
  }
  updateBeams(enemy, data);
  return false;
}

/** Hull box of a convoy ship (04 §4.4) [設計假設]. */
export const SHIP_SIZE_M: readonly [number, number, number] = [12, 10, 80];

/** Distance along the ray to a ship widened by the shot radius, or null. */
const shipHit = (ship: ConvoyShip, origin: Vec3, direction: Vec3, radius: number): number | null => {
  const [x, y, z] = SHIP_SIZE_M;
  return rayBox(origin, direction, ship.position, [x + 2 * radius, y + 2 * radius, z + 2 * radius]);
};

const inCone = (point: Vec3, origin: Vec3, axis: Vec3, rangeM: number, spreadDeg: number): boolean => {
  const to = sub(point, origin);
  return length(to) <= rangeM && angleBetweenDeg(axis, to) <= spreadDeg / 2;
};

/** A ram counts once, when the hull sweeps over the player. */
function ramHit(ctx: EnemyContext, enemy: EnemyState, data: EnemyAttackData, w: WitchState, damage: DamagePort, dt: number): void {
  const attack = enemy.attack!;
  if (attack.shotsFired > 0) return;
  const span = length(enemy.velocity) * dt;
  const from = sub(enemy.position, scale(enemy.velocity, dt));
  if (segmentDistance(w.position, from, attack.axis, span).distance > data.widthM / 2 + PLAYER_RADIUS_M) return;
  attack.shotsFired = 1;
  damage.applyToActor(w.actorId, data.damage * ctx.damageMul, { sourceId: enemy.actorId, toSource: scale(attack.axis, -1) });
}

/** Step 7: beam and bolt hits on the player and the convoy. Damage goes through the DamagePort only. */
export function resolveEnemyHits(ctx: EnemyContext, w: WitchState, damage: DamagePort, halfAngleDeg: number, dt: number): void {
  const forward = rotate(w.orientation, FORWARD);
  const shielded = (toSource: Vec3) => w.shieldState === 'UP' && angleBetweenDeg(forward, toSource) <= halfAngleDeg;
  for (const enemy of ctx.list) {
    const attack = enemy.attack;
    if (!enemy.alive || !attack || attack.phase !== 'ACTIVE') continue;
    const data = ctx.attackData(attack.attackId);
    if (data.pattern === 'ram') {
      ramHit(ctx, enemy, data, w, damage, dt);
      continue;
    }
    if (data.kind !== 'beam') continue;
    const cone = data.pattern === 'freeze_cone';
    let toSource: Vec3 | null = null;
    /** Ship to the direction back along the beam that reached it. */
    const hitShips = new Map<ConvoyShip, Vec3>();
    const hitShip = (ship: ConvoyShip, back: Vec3) => {
      // As for the player, a beam the shield faces wins over one it does not.
      if (!hitShips.has(ship) || shielded(back)) hitShips.set(ship, back);
    };
    const cut = attack.cutSec > EPS;
    if (cut) attack.cutSec -= dt;
    for (const [index, beam] of attack.beams.entries()) {
      const { distance, along } = segmentDistance(w.position, beam.origin, beam.direction, beam.lengthM);
      let onPlayer = false;
      // A cut beam ends at the player's position and hurts nobody there (02 §2.10).
      if (cut && attack.cutBeams.includes(index)) {
        beam.lengthM = Math.min(beam.lengthM, Math.max(0, along - SHIELD_OFFSET_M));
      } else if (cone) {
        onPlayer = inCone(w.position, beam.origin, beam.direction, beam.lengthM, data.spreadDeg);
        const back = normalize(sub(beam.origin, w.position));
        if (onPlayer) {
          toSource = back;
          // A shield facing the breath keeps the cold off.
          if (!shielded(back)) damage.slow(w.actorId, data.thrustMul!, data.slowSec!);
        }
      } else if (distance <= data.widthM / 2 + PLAYER_RADIUS_M) {
        onPlayer = true;
        const back = scale(beam.direction, -1);
        // Overlapping beams of one attack only count once per step.
        toSource ??= back;
        // A raised shield facing the beam ends it on the shield.
        if (shielded(back)) {
          beam.lengthM = Math.max(0, along - SHIELD_OFFSET_M);
          toSource = back;
        }
      }
      for (const ship of ctx.convoy) {
        if (!ship.alive) continue;
        if (cone) {
          if (inCone(ship.position, beam.origin, beam.direction, beam.lengthM, data.spreadDeg)) hitShip(ship, normalize(sub(beam.origin, ship.position)));
          continue;
        }
        const at = shipHit(ship, beam.origin, beam.direction, data.widthM / 2);
        // A beam stopped by a shield or blade reaches nothing further.
        if (at !== null && at <= beam.lengthM && !(onPlayer && shielded(scale(beam.direction, -1)) && at > along)) {
          hitShip(ship, scale(beam.direction, -1));
        }
      }
    }
    const amount = data.damage * ctx.damageMul * dt;
    if (toSource) damage.applyToActor(w.actorId, amount, { sourceId: enemy.actorId, toSource });
    for (const [ship, back] of hitShips) {
      damage.applyToActor(ship.actorId, data.damage * (ctx.shipDamageMul ?? ctx.damageMul) * dt, { sourceId: enemy.actorId, toSource: back });
    }
  }

  for (const bolt of ctx.bolts.items) {
    if (!bolt.active) continue;
    if (bolt.homingDegPerSec > 0 && bolt.fadeSec === 0) {
      const ship = ctx.convoy.find((s) => s.actorId === bolt.targetId);
      // A sunk target ends the homing; the rocket flies on straight and never turns on the player.
      if (ship && !ship.alive) bolt.homingDegPerSec = 0;
      else {
        const to = normalize(sub((ship ?? w).position, bolt.position));
        const heading = turnTowards(normalize(bolt.velocity), to, bolt.homingDegPerSec * dt);
        bolt.velocity = scale(heading, length(bolt.velocity));
      }
    }
    const step = scale(bolt.velocity, dt);
    const span = length(step);
    if (bolt.fadeSec > 0) {
      bolt.fadeSec -= dt;
      bolt.position = add(bolt.position, step);
      if (bolt.fadeSec <= EPS) ctx.bolts.release(bolt);
      continue;
    }
    const direction = normalize(step);
    const source = { sourceId: bolt.ownerId, toSource: scale(direction, -1) };
    const { distance } = segmentDistance(w.position, bolt.position, direction, span);
    if (distance <= bolt.radiusM + PLAYER_RADIUS_M) {
      damage.applyToActor(w.actorId, bolt.damage * ctx.damageMul, source);
      ctx.bolts.release(bolt);
      continue;
    }
    const ship = ctx.convoy.find((s) => {
      if (!s.alive) return false;
      const at = shipHit(s, bolt.position, direction, bolt.radiusM);
      return at !== null && at <= span;
    });
    if (ship) {
      damage.applyToActor(ship.actorId, bolt.damage * (ctx.shipDamageMul ?? ctx.damageMul), source);
      ctx.bolts.release(bolt);
      continue;
    }
    bolt.position = add(bolt.position, step);
    bolt.traveledM += span;
    if (bolt.traveledM > bolt.rangeM) ctx.bolts.release(bolt);
  }
}
