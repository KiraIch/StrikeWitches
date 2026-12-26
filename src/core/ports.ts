/** 01 §1.4: synchronous results between L3 modules go through these interfaces. */
import type { Vec3 } from './math';

export interface MagicPort {
  trySpend(actorId: string, baseCost: number, reason: string): boolean;
  spendContinuous(actorId: string, basePerSec: number, dt: number, reason: string): number;
  canSpend(actorId: string, baseCost: number): boolean;
  /** Threshold check, not multiplied by K_mp. */
  has(actorId: string, threshold: number): boolean;
  /** Ends exhaustion at the recovery threshold (sea impact). */
  recover(actorId: string): void;
  /** Returns the damage that got through. `toSource` points from the actor to the damage source. */
  absorb(actorId: string, damage: number, toSource: Vec3): number;
  /** Adds MP up to the maximum without ending exhaustion. */
  grant(actorId: string, amount: number): void;
}

/** Synchronous scoring (09 A5); events arrive too late for it. */
export interface ScorePort {
  hit(): void;
  plateBroken(): void;
  spawned(threat: number): void;
  killed(threat: number): void;
  damaged(amount: number): void;
  perfectEvade(): void;
}

/** Unlimited magic and no shield, for isolating flight and weapons in tests. */
export const allowAllMagicPort: MagicPort = {
  trySpend: () => true,
  spendContinuous: () => 1,
  canSpend: () => true,
  has: () => true,
  recover: () => {},
  absorb: (_actorId, damage) => damage,
  grant: () => {},
};

export interface DamageSource {
  sourceId: string;
  toSource: Vec3;
  /** Sea and miasma: not an attack that can be perfectly evaded. */
  ambient?: true;
}

export interface DamagePort {
  applyToActor(targetId: string, damage: number, source: DamageSource): void;
  /** Never above hpMax and never revives. */
  heal(targetId: string, amount: number): void;
  /** Lowers thrust for a while (freeze_cone). */
  slow(targetId: string, thrustMul: number, sec: number): void;
}

/** Multipliers of the running ability; every value is 1 when nothing is active. */
export interface ModifierPort {
  shieldStrengthMul(): number;
  spreadMul(): number;
  apMul(): number;
  worldTimeScale(): number;
  weaponTimeScale(): number;
  fireRateMul(): number;
  /** Added to the strength offset. 0 when inactive. */
  strengthBonus(): number;
  speedMul(): number;
  accelMul(): number;
  damageTakenMul(): number;
  aimAssistMul(): number;
}

export const identityModifiers: ModifierPort = {
  shieldStrengthMul: () => 1,
  spreadMul: () => 1,
  apMul: () => 1,
  worldTimeScale: () => 1,
  weaponTimeScale: () => 1,
  fireRateMul: () => 1,
  strengthBonus: () => 0,
  speedMul: () => 1,
  accelMul: () => 1,
  damageTakenMul: () => 1,
  aimAssistMul: () => 1,
};

export interface EnemySummary {
  actorId: string;
  position: Vec3;
  velocity: Vec3;
  radiusM: number;
  hasCore: boolean;
}

export interface MeleeHit extends EnemyHit {
  position: Vec3;
}

export interface EnemyHit {
  actorId: string;
  part: 'plate' | 'core';
  /** Plate id, or '' for the core. */
  plateId: string;
  distance: number;
  layer: number;
  armorValue: number;
  regenerating: boolean;
  coreHidden: boolean;
  /** k_mark of a marked core, otherwise 1. */
  markMul: number;
}

export interface EnemyPort {
  /** Parts crossed by the ray (unit direction) within maxDistance, nearest first. */
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): EnemyHit[];
  applyPlateDamage(actorId: string, plateId: string, damage: number, efficiency: number, position: Vec3, sourceId?: string): void;
  applyCoreDamage(actorId: string, damage: number, position: Vec3, sourceId?: string): void;
  /** Adds an enemy at a position, facing the given direction, and returns its actor id. */
  spawn(enemyId: string, position: Vec3, facing: Vec3): string;
  aliveCount(): number;
  /** Actor ids and definitions of enemies destroyed since the last call. */
  takeDestroyed(): { actorId: string; enemyId: string; summoned?: boolean }[];
  /** Living enemies among these actors and what split off from them; boss summons do not count. */
  countAlive(actorIds: readonly string[]): number;
  /** Living enemies. */
  targets(): EnemySummary[];
  /** Living enemies with a core within range. */
  countMarkable(center: Vec3, rangeM: number): number;
  markCores(
    center: Vec3,
    rangeM: number,
    untilSimTime: number,
    damageMul: number,
    reveals: boolean,
    skipDisguised?: boolean,
  ): number;
  clearMarks(): void;
  /** At most one part per enemy inside the swing: what is straight ahead, else the nearest in the arc. */
  meleeHits(origin: Vec3, forward: Vec3, rangeM: number, arcDeg: number): MeleeHit[];
  /**
   * A wide strike: breaks every shell part of each enemy inside the cone, and damages a core
   * only if it was already exposed.
   */
  sweep(origin: Vec3, forward: Vec3, rangeM: number, arcDeg: number, strike: { damage: number; ap: number; coreMul: number }): void;
  /** Distance from `from` to the first part of the enemy toward its centre, or null. */
  surfaceDistance(actorId: string, from: Vec3): number | null;
  /** Removes enemy bolts within the radius and returns how many. */
  clearBolts(center: Vec3, radiusM: number): number;
  /** Cuts active beams that pass within reach and come from inside the arc. */
  cutBeams(center: Vec3, forward: Vec3, arcDeg: number, reachM: number, sec: number): void;
}
