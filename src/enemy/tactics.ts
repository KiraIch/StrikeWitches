/** Special behaviours of the later enemy types (11 §1): guards, mines, launches, cloaks and marked blasts. */
import { FORWARD, length, normalize, rotate, scale, sub, UP, add, type Vec3 } from '../core/math';
import { Pool } from '../core/pool';
import type { DamagePort, EnemyPort } from '../core/ports';
import type { Blast, EnemyData, EnemyState, EnemyTactics, WitchState } from '../core/types';
import { areaDamage } from '../stats/areaDamage';
import { nextRandom } from '../core/rng';
import { reflectBolt } from './attacks';
import { destroyEnemy, knitShell, LINK_SOURCE, reveal, shellShare, spawnEnemy, type EnemyContext } from './enemies';
import { isMarked, isOpen, toVec, worldPoint } from './hitbox';

export const MAX_BLASTS = 24;
/** Penetration of a mine against other enemies: enough for any hull [設計假設]. */
const MINE_AP = 60;
/** A stopped launch leaves the carrier unable to attack for this long. */
const LAUNCH_STAGGER_SEC = 4;

export const createBlastPool = (): Pool<Blast> =>
  new Pool<Blast>(MAX_BLASTS, () => ({
    active: false,
    order: 0,
    ownerId: '',
    position: { x: 0, y: 0, z: 0 },
    radiusM: 0,
    timer: 0,
    totalSec: 0,
    damage: 0,
  }));

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Children of this enemy still in the air. */
function brood(ctx: EnemyContext, parent: EnemyState): number {
  let n = 0;
  for (const e of ctx.list) if (e.alive && e.tethered && e.parentId === parent.actorId) n++;
  return n;
}

function release(ctx: EnemyContext, parent: EnemyState, enemyId: string, at: Vec3, facing: Vec3): void {
  const child = spawnEnemy(ctx, enemyId, at, facing, true);
  child.parentId = parent.actorId;
  child.tethered = true;
}

/** Hands the cover of every guard to its nearest companions; guards never cover each other. */
function coverCompanions(ctx: EnemyContext): void {
  for (const e of ctx.list) e.guardedBy = null;
  for (const guard of ctx.list) {
    const rule = guard.alive ? ctx.enemyData(guard.defId).tactics?.guard : undefined;
    if (!rule) continue;
    for (let n = 0; n < rule.count; n++) {
      let best: EnemyState | null = null;
      let bestAt = rule.rangeM;
      for (const e of ctx.list) {
        if (!e.alive || e.guardedBy !== null || e.optional) continue;
        const { tactics } = ctx.enemyData(e.defId);
        if (tactics?.guard || tactics?.fuse) continue;
        const d = distance(e.position, guard.position);
        if (d <= bestAt) {
          best = e;
          bestAt = d;
        }
      }
      if (!best) break;
      best.guardedBy = guard.actorId;
    }
  }
}

function stepLayer(ctx: EnemyContext, enemy: EnemyState, rule: NonNullable<EnemyTactics['layer']>, dt: number): void {
  if (enemy.aiState === 'APPROACH') return;
  enemy.tacticSec += dt;
  if (enemy.tacticSec < rule.intervalSec) return;
  enemy.tacticSec = 0;
  if (brood(ctx, enemy) >= rule.maxAlive) return;
  const back = rotate(enemy.orientation, FORWARD);
  release(ctx, enemy, rule.enemyId, sub(enemy.position, scale(back, 10)), back);
}

function stepLauncher(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, rule: NonNullable<EnemyTactics['launcher']>, dt: number): void {
  const hatches = data.plates.filter((p, i) => rule.hatchPlateIds.includes(p.id) && enemy.plates[i]!.state !== 'BROKEN');
  if (enemy.windupSec > 0) {
    if (hatches.length === 0) {
      enemy.windupSec = 0;
      enemy.attack = null;
      enemy.attackLock = LAUNCH_STAGGER_SEC;
      ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: data.id, kind: 'launch_stopped' });
      return;
    }
    enemy.windupSec = Math.max(0, enemy.windupSec - dt);
    if (enemy.windupSec > 0) return;
    for (let i = 0; i < rule.count; i++) {
      const at = worldPoint(enemy, toVec(hatches[i % hatches.length]!.offsetM));
      release(ctx, enemy, rule.enemyId, add(at, scale(UP, -8 - 6 * i)), rotate(enemy.orientation, FORWARD));
    }
    return;
  }
  if (enemy.aiState === 'APPROACH' || hatches.length === 0) return;
  enemy.tacticSec += dt;
  if (enemy.tacticSec < rule.intervalSec || brood(ctx, enemy) + rule.count > rule.maxAlive) return;
  enemy.tacticSec = 0;
  enemy.windupSec = rule.windupSec;
  ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: data.id, kind: 'launch' });
}

function stepFuse(ctx: EnemyContext, enemy: EnemyState, rule: NonNullable<EnemyTactics['fuse']>, w: WitchState, damage: DamagePort, dt: number): void {
  if (enemy.age >= rule.lifeSec) return destroyEnemy(ctx, enemy, LINK_SOURCE);
  const away = distance(w.position, enemy.position);
  if (enemy.fuseSec < 0) {
    if (enemy.age < rule.armSec || w.hp <= 0 || away > rule.triggerM) return;
    enemy.fuseSec = rule.fuseSec;
    ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: enemy.defId, kind: 'fuse' });
    return;
  }
  enemy.fuseSec = Math.max(0, enemy.fuseSec - dt);
  if (enemy.fuseSec > 0) return;
  burst(ctx, enemy.position, rule.blastRadiusM, rule.damage, enemy.actorId, w, damage);
  destroyEnemy(ctx, enemy, LINK_SOURCE);
}

function burst(ctx: EnemyContext, at: Vec3, radiusM: number, amount: number, sourceId: string, w: WitchState, damage: DamagePort): void {
  ctx.bus.emit('combat:blast', { position: { ...at }, radiusM });
  const to = sub(at, w.position);
  if (length(to) > radiusM) return;
  damage.applyToActor(w.actorId, amount * ctx.damageMul, { sourceId, toSource: length(to) > 1e-6 ? normalize(to) : UP });
}

function stepCloak(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, nearM: number, w: WitchState, dt: number): void {
  const away = distance(w.position, enemy.position);
  // Only a running search magic uncovers it; a passive radar merely shows the contact, whatever else is cast.
  const searched = !!w.sense?.searching && away <= w.sense.rangeM;
  if (enemy.attack || searched || away <= nearM || (isMarked(enemy, ctx.bus.simTime) && enemy.core!.markReveals)) return reveal(enemy, data);
  enemy.cloakSec = Math.max(0, enemy.cloakSec! - dt);
  if (enemy.cloakSec === 0) enemy.disguised = true;
}

/** Counts a warning down. True on the step it runs out. */
function warned(enemy: EnemyState, dt: number): boolean {
  enemy.windupSec = Math.max(0, enemy.windupSec - dt);
  return enemy.windupSec === 0;
}

/** The core slips into another whole section; with none left it has nowhere to hide. */
function stepShift(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, rule: NonNullable<EnemyTactics['shift']>, dt: number): void {
  const refuge = (i: number) => i !== enemy.coreSlot && !isOpen(enemy.plates[i]!);
  if (enemy.windupSec > 0) {
    // A mark pins the core down, and a refuge shot away in time is no refuge.
    if (isMarked(enemy, ctx.bus.simTime) || !refuge(enemy.coreNext!)) enemy.windupSec = 0;
    else if (warned(enemy, dt)) enemy.coreSlot = enemy.coreNext!;
    return;
  }
  if (enemy.aiState === 'APPROACH' || isMarked(enemy, ctx.bus.simTime)) return;
  enemy.tacticSec += dt;
  if (enemy.tacticSec < rule.intervalSec) return;
  enemy.tacticSec = 0;
  const free = data.plates.flatMap((p, i) => (rule.plateIds.includes(p.id) && refuge(i) ? [i] : []));
  if (free.length === 0) return;
  enemy.coreNext = free[Math.floor(nextRandom(ctx.rng) * free.length)]!;
  enemy.windupSec = rule.warnSec;
  ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: data.id, kind: 'core_shift' });
}

/** Warning, mirrors up, then a moment hanging open. It never attacks while they are up. */
function stepMirror(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, rule: NonNullable<EnemyTactics['mirror']>, w: WitchState, dt: number): void {
  if (enemy.mirrorSec) {
    const { count, intervalSec } = ctx.attackData(rule.attackId);
    // Spaced from the last bolt, so damage that arrives late is not handed back all at once.
    if (w.hp > 0 && enemy.mirrorSec <= enemy.mirrorNextSec! && enemy.mirrorShots! < Math.min(count, Math.floor(enemy.stress! / rule.heatPerBolt))) {
      enemy.mirrorShots!++;
      enemy.mirrorNextSec = enemy.mirrorSec - intervalSec;
      reflectBolt(ctx, enemy, rule.attackId, w);
    }
    enemy.mirrorSec = Math.max(0, enemy.mirrorSec - dt);
    if (enemy.mirrorSec === 0) enemy.recoverSec = data.tactics?.recover?.sec ?? 0;
    return;
  }
  if (enemy.windupSec > 0) {
    if (warned(enemy, dt)) Object.assign(enemy, { mirrorSec: rule.holdSec, mirrorNextSec: rule.holdSec, mirrorShots: 0, stress: 0 });
    return;
  }
  if (enemy.aiState === 'APPROACH') return;
  enemy.tacticSec += dt;
  if (enemy.tacticSec < rule.intervalSec || enemy.attack || enemy.attackLock > 0) return;
  enemy.tacticSec = 0;
  enemy.windupSec = rule.warnSec;
  enemy.attackLock = Math.max(enemy.attackLock, rule.warnSec + rule.holdSec);
  ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: data.id, kind: 'mirror' });
}

/** Below this share of its shell a companion is worth mending. */
const MEND_BELOW = 0.75;

/** The most battered companion in reach. A fortress is too large to knit, and menders leave each other alone. */
function patientOf(ctx: EnemyContext, mender: EnemyState, rangeM: number): EnemyState | null {
  let best: EnemyState | null = null;
  let least = MEND_BELOW;
  for (const e of ctx.list) {
    if (!e.alive || !e.core || e.optional || e.disguised || distance(e.position, mender.position) > rangeM) continue;
    const data = ctx.enemyData(e.defId);
    if (data.tactics?.mend || data.sizeClass === 'fortress') continue;
    const share = shellShare(ctx, e, data);
    if (share < least) {
      best = e;
      least = share;
    }
  }
  return best;
}

function stepMend(ctx: EnemyContext, enemy: EnemyState, data: EnemyData, rule: NonNullable<EnemyTactics['mend']>, dt: number): void {
  const tell = (kind: 'mend' | 'mended' | 'mend_stopped') => ctx.bus.emit('enemy:tactic', { actorId: enemy.actorId, enemyId: data.id, kind });
  if (enemy.windupSec > 0) {
    const patient = ctx.list.find((e) => e.alive && e.actorId === enemy.mendTargetId);
    if (!patient) enemy.windupSec = 0;
    else if (enemy.stress! >= rule.stopDamage * ctx.hpMul) {
      enemy.windupSec = 0;
      enemy.attack = null;
      enemy.recoverSec = data.tactics?.recover?.sec ?? 0;
      tell('mend_stopped');
    } else if (warned(enemy, dt)) {
      knitShell(ctx, patient, ctx.enemyData(patient.defId), rule.shellShare);
      tell('mended');
    }
    return;
  }
  enemy.mendTargetId = null;
  if (enemy.aiState === 'APPROACH' || enemy.recoverSec > 0 || (enemy.mendUses ?? 0) >= rule.uses) return;
  enemy.tacticSec += dt;
  if (enemy.tacticSec < rule.intervalSec) return;
  const patient = patientOf(ctx, enemy, rule.rangeM);
  if (!patient) return;
  enemy.tacticSec = 0;
  enemy.windupSec = rule.warnSec;
  enemy.stress = 0;
  enemy.mendTargetId = patient.actorId;
  enemy.mendUses = (enemy.mendUses ?? 0) + 1;
  tell('mend');
}

/** Runs after the attacks of a step. Children appended while iterating wait for the next one. */
export function stepTactics(ctx: EnemyContext, w: WitchState, enemies: EnemyPort, damage: DamagePort, dt: number): void {
  coverCompanions(ctx);
  const count = ctx.list.length;
  for (let i = 0; i < count; i++) {
    const enemy = ctx.list[i]!;
    if (!enemy.alive) continue;
    const data = ctx.enemyData(enemy.defId);
    const { tactics } = data;
    if (!tactics) continue;
    if (tactics.fade && enemy.age >= tactics.fade.sec) {
      destroyEnemy(ctx, enemy, LINK_SOURCE);
      continue;
    }
    if (tactics.layer) stepLayer(ctx, enemy, tactics.layer, dt);
    if (tactics.launcher) stepLauncher(ctx, enemy, data, tactics.launcher, dt);
    if (tactics.cloak) stepCloak(ctx, enemy, data, tactics.cloak.nearM, w, dt);
    if (tactics.shift) stepShift(ctx, enemy, data, tactics.shift, dt);
    if (tactics.mirror) stepMirror(ctx, enemy, data, tactics.mirror, w, dt);
    if (tactics.mend) stepMend(ctx, enemy, data, tactics.mend, dt);
    if (tactics.fuse) stepFuse(ctx, enemy, tactics.fuse, w, damage, dt);
  }
  for (const blast of ctx.blasts?.items ?? []) {
    if (!blast.active) continue;
    blast.timer -= dt;
    if (blast.timer > 1e-9) continue;
    ctx.blasts!.release(blast);
    burst(ctx, blast.position, blast.radiusM, blast.damage, blast.ownerId, w, damage);
  }
  // A mine caught by another's blast joins the list and goes off in the next step.
  for (const d of ctx.detonations?.splice(0) ?? []) {
    ctx.bus.emit('combat:blast', { position: d.position, radiusM: d.radiusM });
    areaDamage(enemies, ctx.tuning, d.position, FORWARD, d.radiusM, 360, { damage: d.damage, ap: MINE_AP, coreMul: 1 }, d.sourceId);
  }
}
