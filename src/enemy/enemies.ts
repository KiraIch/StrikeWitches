/** Enemy spawning, part damage, regeneration and destruction (04 §4.2). */
import type { EventBus } from '../core/eventBus';
import { angleBetweenDeg, FORWARD, length, normalize, quatLookAt, rotate, sub, type Vec3 } from '../core/math';
import { Pool } from '../core/pool';
import { armorEfficiency, penetration } from '../stats/formulas';
import { WING_PREFIX, type EnemyPort, type ScorePort } from '../core/ports';
import { formationPoints } from '../core/formation';
import type { RngState } from '../core/rng';
import { nextRandom } from '../core/rng';
import type {
  Blast,
  ConvoyShip,
  CoreData,
  CoreStateName,
  EnemyAttackData,
  EnemyBolt,
  EnemyData,
  EnemyState,
  EnemyTactics,
  PlateStateName,
  Tuning,
} from '../core/types';
import {
  anySectorOpen,
  boundingRadius,
  CLOUD_ID,
  compareHits,
  coreDataOf,
  cutBeams,
  focusPoint,
  isMarked,
  isOpen,
  meleeHit,
  raycastEnemy,
  toVec,
  worldPoint,
} from './hitbox';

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
  /** Mission multipliers for flight speed, rate of fire and bolt speed; 1 when absent. */
  speedMul?: number;
  fireRateMul?: number;
  boltSpeedMul?: number;
  /** Running counters, kept in plain data so WorldState stays comparable. */
  ids: { actor: number; attack: number };
  /** Ships to protect; empty outside an escort mission. */
  convoy: readonly ConvoyShip[];
  /** Destroyed since the mission last looked. */
  destroyed: { actorId: string; enemyId: string; summoned?: boolean }[];
  /** Absent in the test scene. */
  score?: ScorePort;
  /** Difficulty: ships keep the mission multiplier; the rest defaults to standard. */
  shipDamageMul?: number;
  telegraphMul?: number;
  attackTokens?: number;
  /** Marked spots about to go off; absent in isolated tests. */
  blasts?: Pool<Blast>;
  /** Mines shot down this step, still to hurt what is around them. */
  detonations?: { position: Vec3; radiusM: number; damage: number; sourceId: string }[];
  /** Called for every enemy shot down by the player's side. */
  onKill?(enemy: EnemyState, data: EnemyData): void;
}

/** Everyone who fights for the player: the flyer herself and her companions. */
const isAlly = (sourceId: string): boolean => sourceId === 'player' || sourceId.startsWith(WING_PREFIX);
/** Source id of an enemy that falls with its parent. */
export const LINK_SOURCE = 'link';

const freshCore = (core: CoreData, hpMul: number) => ({
  state: 'HIDDEN' as const,
  hp: core.hp * hpMul,
  lowestHp: core.hp * hpMul,
  sinceHitSec: 0,
  markedUntil: 0,
  markMul: 1,
  markReveals: false,
});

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
    homingDegPerSec: 0,
    targetId: '',
  }));

export function spawnEnemy(ctx: EnemyContext, enemyId: string, position: Vec3, facing: Vec3, summoned = false): EnemyState {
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
    core: data.core ? freshCore(data.core, ctx.hpMul) : null,
    parentId: null,
    coreStage: 0,
    phaseIndex: -1,
    summoned,
    split: false,
    disguised: data.traits.disguise !== null || !!data.tactics?.cloak,
    cloud: data.traits.cloudShield ? { hp: data.traits.cloudShield.hp * ctx.hpMul, sinceHitSec: 0 } : null,
    attack: null,
    attackCooldowns: {},
    attackLock: 0,
    waitSec: 0,
    guardedBy: null,
    tethered: false,
    optional: false,
    withdrawn: false,
    cloakSec: data.tactics?.cloak ? 0 : null,
    tacticSec: 0,
    windupSec: 0,
    fuseSec: -1,
    recoverSec: 0,
    alive: true,
  };
  const wander = data.tactics?.shift;
  if (wander) {
    const start = wander.plateIds[Math.floor(nextRandom(ctx.rng) * wander.plateIds.length)];
    enemy.coreSlot = data.plates.findIndex((p) => p.id === start);
  }
  ctx.list.push(enemy);
  if (!summoned) ctx.score?.spawned(data.threat);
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

export function destroyEnemy(ctx: EnemyContext, enemy: EnemyState, sourceId = 'player'): void {
  if (!enemy.alive) return;
  enemy.alive = false;
  enemy.hp = 0;
  enemy.attack = null;
  setCore(ctx, enemy, 'DESTROYED');
  for (const bolt of ctx.bolts.items) {
    if (bolt.active && bolt.ownerId === enemy.actorId && bolt.fadeSec === 0) bolt.fadeSec = BOLT_FADE_SEC;
  }
  for (const blast of ctx.blasts?.items ?? []) if (blast.active && blast.ownerId === enemy.actorId) ctx.blasts!.release(blast);
  const data = ctx.enemyData(enemy.defId);
  ctx.destroyed.push({ actorId: enemy.actorId, enemyId: enemy.defId, summoned: enemy.summoned });
  // A summon still keeps a chain going; its threat only never entered the total.
  if (sourceId === 'player') ctx.score?.killed(enemy.summoned ? 0 : data.threat);
  else if (isAlly(sourceId)) ctx.score?.assisted?.(enemy.summoned ? 0 : data.threat);
  if (isAlly(sourceId)) ctx.onKill?.(enemy, data);
  ctx.bus.emit('enemy:destroyed', { actorId: enemy.actorId, enemyId: enemy.defId, position: { ...enemy.position }, sourceId, sizeClass: data.sizeClass });
  if (sourceId !== LINK_SOURCE) lastAct(ctx, enemy, data, sourceId);
  for (const child of ctx.list) if (child.alive && child.tethered && child.parentId === enemy.actorId) destroyEnemy(ctx, child, LINK_SOURCE);
}

function holdFire(enemy: EnemyState, sec: number): void {
  enemy.attack = null;
  enemy.windupSec = 0;
  if (enemy.mirrorSec) enemy.mirrorSec = 0;
  enemy.attackLock = Math.max(enemy.attackLock, sec);
}

/** The small ones near a fallen leader go down with it, credited to whoever shot it; the rest lose the thread. */
function breakCommand(ctx: EnemyContext, leader: EnemyState, rule: NonNullable<EnemyTactics['command']>, sourceId: string): void {
  ctx.bus.emit('enemy:tactic', { actorId: leader.actorId, enemyId: leader.defId, kind: 'command_broken' });
  for (const e of [...ctx.list]) {
    if (!e.alive || e.optional || length(sub(e.position, leader.position)) > rule.rangeM) continue;
    const data = ctx.enemyData(e.defId);
    if (data.tactics?.fuse) continue;
    if (data.sizeClass === 'small') destroyEnemy(ctx, e, sourceId);
    else holdFire(e, rule.stunSec);
  }
}

/** What some types leave behind when they are shot down (11 §1). */
function lastAct(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, sourceId: string): void {
  const { pods, fuse, command } = data.tactics ?? {};
  if (command) breakCommand(ctx, enemy, command, sourceId);
  if (fuse) ctx.detonations?.push({ position: { ...enemy.position }, radiusM: fuse.blastRadiusM, damage: fuse.enemyDamage, sourceId });
  if (!pods) return;
  data.plates.forEach((plate, i) => {
    if (!pods.plateIds.includes(plate.id) || enemy.plates[i]!.state === 'BROKEN') return;
    const at = worldPoint(enemy, toVec(plate.offsetM));
    spawnEnemy(ctx, pods.childEnemyId, at, sub(at, enemy.position), true).parentId = enemy.actorId;
  });
}

/** Every plate and the cloud come back at full strength. */
function restoreShell(ctx: EnemyContext, enemy: EnemyState, data: EnemyData): void {
  enemy.plates.forEach((plate, i) => {
    plate.hp = data.plates[i]!.hp * ctx.hpMul;
    plate.timer = 0;
    setPlate(ctx, enemy, i, 'INTACT');
  });
  if (enemy.cloud && data.traits.cloudShield) enemy.cloud.hp = data.traits.cloudShield.hp * ctx.hpMul;
}

/** Hit points left in the whole shell, as a share; an open plate counts as nothing. */
export function shellShare(ctx: EnemyContext, enemy: EnemyState, data: EnemyData): number {
  const full = data.plates.reduce((sum, p) => sum + p.hp * ctx.hpMul, 0);
  return enemy.plates.reduce((sum, p) => sum + (isOpen(p) ? 0 : p.hp), 0) / full;
}

/** Every plate gains this share of its strength, and an open one closes again. */
export function knitShell(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, share: number): void {
  enemy.plates.forEach((plate, i) => {
    const max = data.plates[i]!.hp * ctx.hpMul;
    plate.hp = Math.min(max, (isOpen(plate) ? 0 : plate.hp) + share * max);
    plate.timer = 0;
    setPlate(ctx, enemy, i, plate.hp <= max * ctx.tuning.combat.crackedRatio ? 'CRACKED' : 'INTACT');
  });
}

/** The first core falls but the true core takes over and the body re-forms (04 §4.0) [設計假設]. */
function revive(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, core: CoreData): void {
  setCore(ctx, enemy, 'HIDDEN');
  enemy.coreStage = 1;
  enemy.core = freshCore(core, ctx.hpMul);
  enemy.hp = enemy.hpMax = enemy.core.hp;
  restoreShell(ctx, enemy, data);
}

/**
 * Splitting hides the core among decoys [設計假設]: the body carrying the core re-forms its shell at
 * one point of a ring, and count − 1 decoys appear at the others.
 */
function split(ctx: EnemyContext, enemy: EnemyState, data: EnemyData): void {
  const rule = data.traits.split!;
  enemy.split = true;
  enemy.attack = null;
  const center = { ...enemy.position };
  const radius = 2 * boundingRadius(data);
  const slot = Math.floor(nextRandom(ctx.rng) * rule.count);
  for (let i = 0; i < rule.count; i++) {
    const a = (2 * Math.PI * i) / rule.count;
    const at = { x: center.x + radius * Math.cos(a), y: center.y, z: center.z + radius * Math.sin(a) };
    if (i === slot) enemy.position = at;
    else {
      const child = spawnEnemy(ctx, rule.childEnemyId, at, { x: Math.cos(a), y: 0, z: Math.sin(a) }, enemy.summoned);
      child.parentId = enemy.parentId ?? enemy.actorId;
    }
  }
  setCore(ctx, enemy, 'HIDDEN');
  restoreShell(ctx, enemy, data);
}

/** Posing ends when the player comes close, or on the first hit or mark (04 §4.0). */
export function reveal(enemy: EnemyState, data: EnemyData): void {
  enemy.disguised = false;
  if (data.tactics?.cloak) enemy.cloakSec = data.tactics.cloak.visibleSec;
}

/** Share of the damage that gets through a hull sealed by a boss stage [設計假設]. */
const SEALED_MUL = 0.1;

/** Share of the damage that reaches an enemy: sealed, behind mirrors, covered by a guard, or hanging still. */
function takenMul(ctx: EnemyContext, enemy: EnemyState, data: EnemyData): number {
  const open = (enemy.recoverSec > 0 ? (data.tactics?.recover?.damageMul ?? 1) : 1) * (enemy.sealSec ? SEALED_MUL : 1) * (enemy.mirrorSec ? (data.tactics?.mirror?.damageMul ?? 1) : 1);
  if (enemy.guardedBy === null || isMarked(enemy, ctx.bus.simTime)) return open;
  const guard = ctx.list.find((e) => e.alive && e.actorId === enemy.guardedBy);
  return open * (guard ? (ctx.enemyData(guard.defId).tactics?.guard?.damageMul ?? 1) : 1);
}

/** What a shot does besides its damage: it heats raised mirrors and shakes a mending thread. */
function feelHit(enemy: EnemyState, data: EnemyData, damage: number, sourceId: string): void {
  // Mirrors answer the flyer alone; companions and friendly guns only see their shots glance off.
  if (enemy.mirrorSec ? sourceId === 'player' : data.tactics?.mend && enemy.windupSec > 0) enemy.stress = (enemy.stress ?? 0) + damage;
}

export function createEnemyPort(ctx: EnemyContext): EnemyPort {
  const find = (actorId: string) => ctx.list.find((e) => e.alive && e.actorId === actorId);
  const living = () => ctx.list.filter((e) => e.alive);
  const inRange = (center: Vec3, rangeM: number) =>
    living().filter((e) => e.core && length(sub(e.position, center)) - boundingRadius(ctx.enemyData(e.defId)) <= rangeM);
  const markMul = (actorId: string) => {
    const e = find(actorId);
    return e && isMarked(e, ctx.bus.simTime) ? e.core!.markMul : 1;
  };
  return {
    spawn: (enemyId, position, facing) => spawnEnemy(ctx, enemyId, position, facing).actorId,
    spawnOptional(enemyId, position, facing) {
      const enemy = spawnEnemy(ctx, enemyId, position, facing, true);
      enemy.optional = true;
      return enemy.actorId;
    },
    withdraw(actorId) {
      const enemy = find(actorId);
      if (enemy) Object.assign(enemy, { alive: false, withdrawn: true, attack: null });
    },
    jam(sec, shellCut) {
      for (const enemy of living().filter((e) => !e.optional)) {
        const data = ctx.enemyData(enemy.defId);
        reveal(enemy, data);
        holdFire(enemy, sec);
        enemy.plates.forEach((plate, i) => {
          if (plate.state === 'BROKEN') return;
          const max = data.plates[i]!.hp * ctx.hpMul;
          // It cracks the shell and leaves the breaking to the player.
          plate.hp = Math.max(Math.min(1, plate.hp), plate.hp - shellCut * max);
          if (plate.state === 'INTACT' && plate.hp <= max * ctx.tuning.combat.crackedRatio) setPlate(ctx, enemy, i, 'CRACKED');
        });
      }
    },
    aliveCount: () => living().filter((e) => !e.optional).length,
    takeDestroyed: () => ctx.destroyed.splice(0),
    countAlive: (ids) =>
      living().filter((e) => !e.summoned && (ids.includes(e.actorId) || (e.parentId !== null && ids.includes(e.parentId)))).length,
    // A disguised enemy is not yet something to lock on to, and a mine would only steal the lock.
    targets: () =>
      living().filter((e) => !e.disguised && !ctx.enemyData(e.defId).tactics?.fuse).map((e) => ({
        actorId: e.actorId,
        position: focusPoint(ctx.enemyData(e.defId), e),
        velocity: e.velocity,
        radiusM: boundingRadius(ctx.enemyData(e.defId)),
        hasCore: e.core !== null,
        ...(e.sealSec ? { sealed: true } : {}),
      })),
    countMarkable: (center, rangeM) => inRange(center, rangeM).length,
    markCores(center, rangeM, until, mul, reveals, skipDisguised = false) {
      const marked = inRange(center, rangeM).filter((e) => !skipDisguised || !e.disguised || e.cloakSec !== null);
      for (const e of marked) {
        Object.assign(e.core!, { markedUntil: until, markMul: mul, markReveals: reveals });
        if (reveals) reveal(e, ctx.enemyData(e.defId));
      }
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
    sweep(origin, forward, rangeM, arcDeg, strike) {
      for (const e of ctx.list.filter((x) => x.alive)) {
        const data = ctx.enemyData(e.defId);
        const to = sub(e.position, origin);
        const dist = length(to);
        const radius = boundingRadius(data);
        if (dist - radius > rangeM) continue;
        const spread = dist > radius ? (Math.asin(radius / dist) * 180) / Math.PI : 180;
        if (angleBetweenDeg(forward, to) > arcDeg / 2 + spread) continue;
        const exposed = e.core?.state === 'EXPOSED';
        const position = { ...e.position };
        if (e.cloud) this.applyPlateDamage(e.actorId, CLOUD_ID, strike.damage, 1, position);
        data.plates.forEach((plate) => {
          const efficiency = armorEfficiency(ctx.tuning, penetration(strike.ap, plate.armorValue));
          this.applyPlateDamage(e.actorId, plate.id, strike.damage * efficiency, efficiency, position);
        });
        if (exposed && e.alive) this.applyCoreDamage(e.actorId, strike.damage * strike.coreMul * markMul(e.actorId), position);
      }
    },
    surfaceDistance(actorId, from) {
      const e = find(actorId);
      if (!e) return null;
      const direction = normalize(sub(e.position, from));
      const [hit] = raycastEnemy(ctx.enemyData(e.defId), e, from, direction, Number.MAX_SAFE_INTEGER);
      return hit?.distance ?? length(sub(e.position, from));
    },
    aimPoint(actorId) {
      const e = find(actorId);
      if (!e) return null;
      const data = ctx.enemyData(e.defId);
      const core = coreDataOf(data, e);
      return core && e.core && anySectorOpen(data, e) ? worldPoint(e, toVec(core.offsetM)) : { ...focusPoint(data, e) };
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

    applyPlateDamage(actorId, plateId, damage, efficiency, position, sourceId = 'player') {
      const enemy = find(actorId);
      if (!enemy) return false;
      const data = ctx.enemyData(enemy.defId);
      reveal(enemy, data);
      const taken = takenMul(ctx, enemy, data);
      damage *= taken;
      const kind = taken < 1 || efficiency <= 0.35 ? 'glance' : efficiency >= 1 ? 'pierce' : 'normal';
      const hit = { actorId, plateId, damage, efficiency, position, sourceId, kind } as const;
      if (plateId === CLOUD_ID) {
        if (!enemy.cloud) return false;
        feelHit(enemy, data, damage, sourceId);
        const held = enemy.cloud.hp > 0;
        enemy.cloud.hp = Math.max(0, enemy.cloud.hp - damage);
        enemy.cloud.sinceHitSec = 0;
        if (sourceId === 'player') ctx.score?.hit();
        ctx.bus.emit('enemy:plateHit', hit);
        return held && enemy.cloud.hp === 0;
      }
      const index = data.plates.findIndex((p) => p.id === plateId);
      const plate = enemy.plates[index];
      if (!plate || plate.state === 'BROKEN') return false;
      // A shot into a hole neither heats the mirrors nor breaks the knitting.
      feelHit(enemy, data, damage, sourceId);
      const max = data.plates[index]!.hp * ctx.hpMul;
      plate.hp = Math.max(0, plate.hp - damage);
      if (sourceId === 'player') ctx.score?.hit();
      ctx.bus.emit('enemy:plateHit', hit);
      if (plate.hp === 0) {
        // A regrown plate breaks again but never feeds the chain twice.
        if (sourceId === 'player' && !plate.scored) {
          plate.scored = true;
          ctx.score?.plateBroken();
        }
        setPlate(ctx, enemy, index, 'BROKEN');
        plate.timer = data.plateRegenDelaySec * (phaseOf(data, enemy)?.plateRegenDelayMul ?? 1);
        if (!data.core && enemy.plates.every((p) => p.state === 'BROKEN')) destroyEnemy(ctx, enemy, sourceId);
      } else if (plate.state === 'INTACT' && plate.hp <= max * ctx.tuning.combat.crackedRatio) {
        setPlate(ctx, enemy, index, 'CRACKED');
      }
      return plate.hp === 0;
    },

    applyCoreDamage(actorId, damage, position, sourceId = 'player') {
      const enemy = find(actorId);
      const core = enemy?.core;
      if (!enemy || !core || damage <= 0) return;
      const data = ctx.enemyData(enemy.defId);
      reveal(enemy, data);
      damage *= takenMul(ctx, enemy, data);
      feelHit(enemy, data, damage, sourceId);
      const hidden = !anySectorOpen(data, enemy);
      // One hit never carries past the next boss stage that has not been entered [設計假設].
      const next = data.phases?.[enemy.phaseIndex + 1];
      const full = coreDataOf(data, enemy)!.hp * ctx.hpMul;
      // The same holds for a split that has not happened yet: no hit kills past it.
      const floor = Math.max(
        next && next.coreStage === enemy.coreStage ? next.coreHpBelow * full : 0,
        data.traits.split && !enemy.split ? full * data.traits.split.triggerCoreHpBelow : 0,
      );
      core.hp = Math.max(Math.min(floor, core.hp), core.hp - damage);
      core.lowestHp = Math.min(core.lowestHp, core.hp);
      core.sinceHitSec = 0;
      enemy.hp = core.hp;
      if (sourceId === 'player') ctx.score?.hit();
      ctx.bus.emit('enemy:coreHit', { actorId, damage, position, sourceId, hidden });
      if (core.hp > 0) return;
      if (data.traits.trueCore && enemy.coreStage === 0) revive(ctx, enemy, data, data.traits.trueCore);
      else destroyEnemy(ctx, enemy, sourceId);
    },
  };
}

/** The boss stage in force, or undefined. */
export const phaseOf = (data: EnemyData, enemy: EnemyState) => data.phases?.[enemy.phaseIndex];

function enterPhase(ctx: EnemyContext, enemy: EnemyState, data: EnemyData): void {
  const core = enemy.core;
  const next = data.phases?.[enemy.phaseIndex + 1];
  const coreData = coreDataOf(data, enemy);
  if (!next || !core || !coreData || core.hp <= 0 || next.coreStage !== enemy.coreStage) return;
  if (core.lowestHp > next.coreHpBelow * coreData.hp * ctx.hpMul + 1e-6) return;
  enemy.phaseIndex += 1;
  enemy.attack = null;
  enemy.attackLock = Math.max(enemy.attackLock, next.staggerSec);
  if (next.restoreShell) restoreShell(ctx, enemy, data);
  if (next.sealSec) enemy.sealSec = next.sealSec;
  const s = next.summon;
  if (s) {
    for (const at of formationPoints(s.formation, s.count, enemy.position, s.spacingM)) {
      spawnEnemy(ctx, s.enemyId, at, rotate(enemy.orientation, FORWARD), true).parentId = enemy.actorId;
    }
  }
  ctx.bus.emit('enemy:phaseChanged', {
    actorId: enemy.actorId,
    enemyId: data.id,
    phaseId: next.id,
    index: enemy.phaseIndex,
    total: data.phases!.length,
  });
}

/** Step 8 of 01 §1.5: plate and core regeneration and core exposure. */
export function updateEnemyParts(ctx: EnemyContext, dt: number): void {
  // Summons are appended while iterating; they have no stages of their own to miss.
  for (const enemy of ctx.list) {
    if (!enemy.alive) continue;
    const data = ctx.enemyData(enemy.defId);
    if (enemy.sealSec) enemy.sealSec = Math.max(0, enemy.sealSec - dt);
    enterPhase(ctx, enemy, data);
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
    const cloud = data.traits.cloudShield;
    if (enemy.cloud && cloud) {
      enemy.cloud.sinceHitSec += dt;
      if (enemy.cloud.sinceHitSec >= cloud.regenDelaySec - 1e-9) enemy.cloud.hp = cloud.hp * ctx.hpMul;
    }
    const core = enemy.core;
    const coreData = coreDataOf(data, enemy);
    if (!core || !coreData) continue;
    const rule = data.traits.split;
    if (rule && !enemy.split && core.hp > 0 && core.hp <= coreData.hp * ctx.hpMul * rule.triggerCoreHpBelow) {
      split(ctx, enemy, data);
      continue;
    }
    setCore(ctx, enemy, anySectorOpen(data, enemy) ? 'EXPOSED' : 'HIDDEN');
    core.sinceHitSec += dt;
    if (core.sinceHitSec >= coreData.regenDelaySec - 1e-9) {
      const max = coreData.hp * ctx.hpMul;
      const cap = Math.min(core.lowestHp + coreData.regenCapRatio * max, max);
      core.hp = Math.min(core.hp + coreData.regenPerSec * ctx.hpMul * dt, cap);
      enemy.hp = core.hp;
    }
  }
}
