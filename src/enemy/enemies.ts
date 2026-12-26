/** Enemy spawning, part damage, regeneration and destruction (04 §4.2). */
import type { EventBus } from '../core/eventBus';
import { length, normalize, quatLookAt, sub, type Vec3 } from '../core/math';
import { Pool } from '../core/pool';
import type { EnemyPort } from '../core/ports';
import type { RngState } from '../core/rng';
import { nextRandom } from '../core/rng';
import type {
  CoreStateName,
  EnemyAttackData,
  EnemyBolt,
  EnemyData,
  EnemyState,
  PlateStateName,
  Tuning,
} from '../core/types';
import { anySectorOpen, boundingRadius, compareHits, cutBeams, isMarked, meleeHit, raycastEnemy } from './hitbox';

/** 01 §1.2 */
export const MAX_ENEMY_BOLTS = 300;
/** Bolts of a destroyed enemy fade out harmlessly (04 §4.4). */
const BOLT_FADE_SEC = 0.5;

export interface EnemyContext {
  tuning: Tuning;
  bus: EventBus;
  rng: RngState;
  enemyData(id: string): EnemyData;
  attackData(id: string): EnemyAttackData;
  list: EnemyState[];
  bolts: Pool<EnemyBolt>;
  /** Mission multipliers enemyHpMul and enemyDamageMul. */
  hpMul: number;
  damageMul: number;
  /** Running counters, kept in plain data so WorldState stays comparable. */
  ids: { actor: number; attack: number };
}

export const createBoltPool = (): Pool<EnemyBolt> =>
  new Pool<EnemyBolt>(MAX_ENEMY_BOLTS, () => ({
    active: false,
    order: 0,
    ownerId: '',
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: 0, y: 0, z: 0 },
    traveledM: 0,
    rangeM: 0,
    damage: 0,
    radiusM: 0,
    fadeSec: 0,
  }));

export function spawnEnemy(ctx: EnemyContext, enemyId: string, position: Vec3, facing: Vec3): EnemyState {
  const data = ctx.enemyData(enemyId);
  const coreHp = data.core ? data.core.hp * ctx.hpMul : 0;
  const hp = coreHp || data.plates.reduce((sum, p) => sum + p.hp * ctx.hpMul, 0);
  const a = 2 * Math.PI * nextRandom(ctx.rng);
  const tilt = (nextRandom(ctx.rng) - 0.5) * 1.2;
  const enemy: EnemyState = {
    actorId: `enemy_${ctx.ids.actor++}`,
    kind: 'enemy',
    faction: 'neuroi',
    defId: data.id,
    position: { ...position },
    orientation: quatLookAt(facing),
    velocity: { x: 0, y: 0, z: 0 },
    hp,
    hpMax: hp,
    aiState: 'APPROACH',
    aiTimer: 0,
    age: 0,
    ringAngle: 2 * Math.PI * nextRandom(ctx.rng),
    ringAxis: { x: Math.cos(a) * Math.sin(tilt), y: Math.cos(tilt), z: Math.sin(a) * Math.sin(tilt) },
    spawnY: position.y,
    plates: data.plates.map((p) => ({ plateId: p.id, state: 'INTACT', hp: p.hp * ctx.hpMul, timer: 0 })),
    core: data.core
      ? { state: 'HIDDEN', hp: coreHp, lowestHp: coreHp, sinceHitSec: 0, markedUntil: 0, markMul: 1, markReveals: false }
      : null,
    attack: null,
    attackCooldowns: {},
    attackLock: 0,
    waitSec: 0,
    alive: true,
  };
  ctx.list.push(enemy);
  ctx.bus.emit('enemy:spawned', { actorId: enemy.actorId, enemyId: data.id });
  return enemy;
}

function setPlate(ctx: EnemyContext, enemy: EnemyState, index: number, to: PlateStateName): void {
  const plate = enemy.plates[index]!;
  if (plate.state === to) return;
  ctx.bus.emit('enemy:plateStateChanged', { actorId: enemy.actorId, plateId: plate.plateId, from: plate.state, to });
  plate.state = to;
}

function setCore(ctx: EnemyContext, enemy: EnemyState, to: CoreStateName): void {
  if (!enemy.core || enemy.core.state === to) return;
  ctx.bus.emit('enemy:coreStateChanged', { actorId: enemy.actorId, from: enemy.core.state, to });
  enemy.core.state = to;
}

export function destroyEnemy(ctx: EnemyContext, enemy: EnemyState): void {
  if (!enemy.alive) return;
  enemy.alive = false;
  enemy.hp = 0;
  enemy.attack = null;
  setCore(ctx, enemy, 'DESTROYED');
  for (const bolt of ctx.bolts.items) {
    if (bolt.active && bolt.ownerId === enemy.actorId && bolt.fadeSec === 0) bolt.fadeSec = BOLT_FADE_SEC;
  }
  ctx.bus.emit('enemy:destroyed', { actorId: enemy.actorId, enemyId: enemy.defId, position: { ...enemy.position } });
}

export function createEnemyPort(ctx: EnemyContext): EnemyPort {
  const find = (actorId: string) => ctx.list.find((e) => e.alive && e.actorId === actorId);
  const living = () => ctx.list.filter((e) => e.alive);
  const inRange = (center: Vec3, rangeM: number) =>
    living().filter((e) => e.core && length(sub(e.position, center)) <= rangeM);
  const markMul = (actorId: string) => {
    const e = find(actorId);
    return e && isMarked(e, ctx.bus.simTime) ? e.core!.markMul : 1;
  };
  return {
    targets: () =>
      living().map((e) => ({
        actorId: e.actorId,
        position: e.position,
        velocity: e.velocity,
        radiusM: boundingRadius(ctx.enemyData(e.defId)),
        hasCore: e.core !== null,
      })),
    countMarkable: (center, rangeM) => inRange(center, rangeM).length,
    markCores(center, rangeM, until, mul, reveals) {
      const marked = inRange(center, rangeM);
      for (const e of marked) Object.assign(e.core!, { markedUntil: until, markMul: mul, markReveals: reveals });
      return marked.length;
    },
    clearMarks() {
      for (const e of ctx.list) if (e.core) Object.assign(e.core, { markedUntil: 0, markMul: 1, markReveals: false });
    },
    meleeHits(origin, forward, rangeM, arcDeg) {
      return living().flatMap((e) => {
        const hit = meleeHit(ctx.enemyData(e.defId), e, origin, forward, rangeM, arcDeg);
        return hit ? [hit.part === 'core' ? { ...hit, markMul: markMul(e.actorId) } : hit] : [];
      });
    },
    surfaceDistance(actorId, from) {
      const e = find(actorId);
      if (!e) return null;
      const direction = normalize(sub(e.position, from));
      const [hit] = raycastEnemy(ctx.enemyData(e.defId), e, from, direction, Number.MAX_SAFE_INTEGER);
      return hit?.distance ?? length(sub(e.position, from));
    },
    clearBolts(center, radiusM) {
      let count = 0;
      for (const bolt of ctx.bolts.items) {
        if (!bolt.active || length(sub(bolt.position, center)) > radiusM) continue;
        ctx.bolts.release(bolt);
        count++;
      }
      return count;
    },
    cutBeams: (center, forward, arcDeg, reachM, sec) =>
      cutBeams(ctx.list, ctx.attackData, center, forward, arcDeg, reachM, sec),

    raycast(origin, direction, maxDistance) {
      return ctx.list
        .filter((e) => e.alive)
        .flatMap((e) =>
          raycastEnemy(ctx.enemyData(e.defId), e, origin, direction, maxDistance).map((hit) =>
            hit.part === 'core' ? { ...hit, markMul: markMul(e.actorId) } : hit,
          ),
        )
        .sort(compareHits);
    },

    applyPlateDamage(actorId, plateId, damage, efficiency, position) {
      const enemy = find(actorId);
      if (!enemy) return;
      const data = ctx.enemyData(enemy.defId);
      const index = data.plates.findIndex((p) => p.id === plateId);
      const plate = enemy.plates[index];
      if (!plate || plate.state === 'BROKEN') return;
      const max = data.plates[index]!.hp * ctx.hpMul;
      plate.hp = Math.max(0, plate.hp - damage);
      ctx.bus.emit('enemy:plateHit', { actorId, plateId, damage, efficiency, position });
      if (plate.hp === 0) {
        setPlate(ctx, enemy, index, 'BROKEN');
        plate.timer = data.plateRegenDelaySec;
        if (!data.core && enemy.plates.every((p) => p.state === 'BROKEN')) destroyEnemy(ctx, enemy);
      } else if (plate.state === 'INTACT' && plate.hp <= max * ctx.tuning.combat.crackedRatio) {
        setPlate(ctx, enemy, index, 'CRACKED');
      }
    },

    applyCoreDamage(actorId, damage, position) {
      const enemy = find(actorId);
      const core = enemy?.core;
      if (!enemy || !core || damage <= 0) return;
      core.hp = Math.max(0, core.hp - damage);
      core.lowestHp = Math.min(core.lowestHp, core.hp);
      core.sinceHitSec = 0;
      enemy.hp = core.hp;
      ctx.bus.emit('enemy:coreHit', { actorId, damage, position });
      if (core.hp === 0) destroyEnemy(ctx, enemy);
    },
  };
}

/** Step 8 of 01 §1.5: plate and core regeneration and core exposure. */
export function updateEnemyParts(ctx: EnemyContext, dt: number): void {
  for (const enemy of ctx.list) {
    if (!enemy.alive) continue;
    const data = ctx.enemyData(enemy.defId);
    enemy.plates.forEach((plate, i) => {
      const max = data.plates[i]!.hp * ctx.hpMul;
      if (plate.state === 'BROKEN') {
        plate.timer -= dt;
        if (plate.timer <= 1e-9) {
          plate.timer = 0;
          setPlate(ctx, enemy, i, 'REGENERATING');
        }
      } else if (plate.state === 'REGENERATING') {
        plate.hp = Math.min(max, plate.hp + (max / data.plateRegenSec) * dt);
        if (plate.hp >= max - 1e-6) {
          plate.hp = max;
          setPlate(ctx, enemy, i, 'INTACT');
        }
      }
    });
    const core = enemy.core;
    if (!core || !data.core) continue;
    setCore(ctx, enemy, anySectorOpen(data, enemy) ? 'EXPOSED' : 'HIDDEN');
    core.sinceHitSec += dt;
    if (core.sinceHitSec >= data.core.regenDelaySec - 1e-9) {
      const max = data.core.hp * ctx.hpMul;
      const cap = Math.min(core.lowestHp + data.core.regenCapRatio * max, max);
      core.hp = Math.min(core.hp + data.core.regenPerSec * ctx.hpMul * dt, cap);
      enemy.hp = core.hp;
    }
  }
}
