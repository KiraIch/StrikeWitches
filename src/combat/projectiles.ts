/** Friendly projectile pool: hits on practice targets and the armour and core rules of 02 §2.10. */
import { areaDamage } from '../stats/areaDamage';
import type { EventBus } from '../core/eventBus';
import { add, dot, length, normalize, scale, sub, v3, type Vec3 } from '../core/math';
import { Pool, type PoolItem } from '../core/pool';
import type { EnemyPort } from '../core/ports';
import type { AmmoData, RangedData, Tuning } from '../core/types';
import { armorEfficiency, overpenRatio, penetration, rangeFactor } from '../stats/formulas';

/** 01 §1.2 */
export const MAX_PROJECTILES = 400;
/** A round stops after crossing this many plates. */
const MAX_PLATES = 4;

export interface Target {
  targetId: string;
  position: Vec3;
  radiusM: number;
  hits: number;
  lastHitTime: number;
}

export interface Projectile extends PoolItem {
  position: Vec3;
  velocity: Vec3;
  traveledM: number;
  damage: number;
  effectiveRangeM: number;
  maxRangeM: number;
  /** W.ap × A.apMul */
  ap: number;
  armorMul: number;
  /** W.coreMul × A.coreMul */
  coreMul: number;
  /** Damage share left after over-penetrating plates. */
  phi: number;
  platesPassed: number;
  /** Parts already hit, so a round inside a box does not hit it again. */
  seen: string[];
  blastM: number;
  /** Who fired it. */
  sourceId: string;
}

export type ProjectilePool = Pool<Projectile>;

export const createProjectilePool = (): ProjectilePool =>
  new Pool<Projectile>(MAX_PROJECTILES, () => ({
    active: false,
    order: 0,
    position: v3(),
    velocity: v3(),
    traveledM: 0,
    damage: 0,
    effectiveRangeM: 0,
    maxRangeM: 0,
    ap: 0,
    armorMul: 1,
    coreMul: 1,
    phi: 1,
    platesPassed: 0,
    seen: [],
    blastM: 0,
    sourceId: 'player',
  }));

export function spawnProjectile(
  pool: ProjectilePool,
  muzzle: Vec3,
  direction: Vec3,
  ranged: RangedData,
  ammo: AmmoData,
  apMul = 1,
  sourceId = 'player',
): void {
  const p = pool.acquire();
  p.position = muzzle;
  p.velocity = scale(direction, ranged.muzzleVelocityMps);
  p.traveledM = 0;
  p.damage = ranged.damage;
  p.effectiveRangeM = ranged.effectiveRangeM;
  p.maxRangeM = ranged.maxRangeM;
  p.ap = ranged.ap * ammo.apMul * apMul;
  p.armorMul = ammo.armorMul;
  p.coreMul = ranged.coreMul * ammo.coreMul;
  p.phi = 1;
  p.platesPassed = 0;
  p.seen = [];
  p.blastM = ranged.blastRadiusM ?? 0;
  p.sourceId = sourceId;
}

/** Walks the enemy parts on this step's segment. Returns true when the round is spent. */
function hitEnemies(p: Projectile, direction: Vec3, maxDistance: number, enemies: EnemyPort, tuning: Tuning): boolean {
  for (const hit of enemies.raycast(p.position, direction, maxDistance)) {
    const key = `${hit.actorId}/${hit.plateId}`;
    if (p.seen.includes(key)) continue;
    const factor = rangeFactor(tuning, p.traveledM + hit.distance, p.effectiveRangeM, p.maxRangeM);
    if (factor <= 0) return true;
    const position = add(p.position, scale(direction, hit.distance));
    if (p.blastM > 0) {
      if (hit.part === 'core' && hit.coreHidden) continue;
      areaDamage(enemies, tuning, position, direction, p.blastM, 360, {
        damage: p.damage * factor,
        ap: p.ap,
        coreMul: p.coreMul,
      });
      return true;
    }
    if (hit.part === 'core') {
      // A hidden core is only reachable by over-penetration.
      if (hit.coreHidden && p.platesPassed === 0) continue;
      enemies.applyCoreDamage(hit.actorId, p.damage * p.coreMul * factor * hit.markMul * p.phi, position, p.sourceId);
      return true;
    }
    const power = penetration(p.ap, hit.armorValue);
    const efficiency = armorEfficiency(tuning, power);
    p.seen.push(key);
    enemies.applyPlateDamage(hit.actorId, hit.plateId, p.damage * p.armorMul * efficiency * factor * p.phi, efficiency, position, p.sourceId);
    // A regrowing plate takes damage but neither shields the core nor weakens the round.
    if (hit.regenerating) continue;
    p.phi *= overpenRatio(tuning, power);
    p.platesPassed += 1;
    if (p.phi <= 0 || p.platesPassed >= MAX_PLATES) return true;
  }
  return false;
}

/** Distance along a unit ray to the sphere, or null. */
export function raySphere(origin: Vec3, direction: Vec3, center: Vec3, radius: number): number | null {
  const toCenter = sub(center, origin);
  const along = dot(toCenter, direction);
  const miss2 = dot(toCenter, toCenter) - along * along;
  if (miss2 > radius * radius) return null;
  const half = Math.sqrt(radius * radius - miss2);
  if (along + half < 0) return null;
  return Math.max(0, along - half);
}

export function stepProjectiles(
  pool: ProjectilePool,
  targets: readonly Target[],
  tuning: Tuning,
  bus: EventBus,
  sourceId: string,
  simTime: number,
  dt: number,
  enemies?: EnemyPort,
): void {
  for (const p of pool.items) {
    if (!p.active) continue;
    const delta = scale(p.velocity, dt);
    const span = length(delta);
    const direction = normalize(delta);
    let hit: Target | null = null;
    let hitAt = span;
    for (const target of targets) {
      const d = raySphere(p.position, direction, target.position, target.radiusM);
      if (d !== null && d <= hitAt) {
        hit = target;
        hitAt = d;
      }
    }
    if (enemies && hitEnemies(p, direction, hitAt, enemies, tuning)) {
      pool.release(p);
      continue;
    }
    if (hit) {
      const factor = rangeFactor(tuning, p.traveledM + hitAt, p.effectiveRangeM, p.maxRangeM);
      if (factor > 0) {
        hit.hits += 1;
        hit.lastHitTime = simTime;
        bus.emit('combat:actorDamaged', { toSource: null,
          targetId: hit.targetId,
          sourceId,
          amount: p.damage * factor,
          position: add(p.position, scale(direction, hitAt)),
        });
      }
      pool.release(p);
      continue;
    }
    p.position = add(p.position, delta);
    p.traveledM += span;
    if (p.traveledM > p.maxRangeM) pool.release(p);
  }
}
