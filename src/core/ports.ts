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
}

/** Unlimited magic and no shield, for isolating flight and weapons in tests. */
export const allowAllMagicPort: MagicPort = {
  trySpend: () => true,
  spendContinuous: () => 1,
  canSpend: () => true,
  has: () => true,
  recover: () => {},
  absorb: (_actorId, damage) => damage,
};

export interface DamageSource {
  sourceId: string;
  toSource: Vec3;
}

export interface DamagePort {
  applyToActor(targetId: string, damage: number, source: DamageSource): void;
  /** Never above hpMax and never revives. */
  heal(targetId: string, amount: number): void;
}

/** Multipliers of the running ability; every value is 1 when nothing is active. */
export interface ModifierPort {
  shieldStrengthMul(): number;
  spreadMul(): number;
  apMul(): number;
  worldTimeScale(): number;
  weaponTimeScale(): number;
}

export const identityModifiers: ModifierPort = {
  shieldStrengthMul: () => 1,
  spreadMul: () => 1,
  apMul: () => 1,
  worldTimeScale: () => 1,
  weaponTimeScale: () => 1,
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
  applyPlateDamage(actorId: string, plateId: string, damage: number, efficiency: number, position: Vec3): void;
  applyCoreDamage(actorId: string, damage: number, position: Vec3): void;
  /** Living enemies. */
  targets(): EnemySummary[];
  /** Living enemies with a core within range. */
  countMarkable(center: Vec3, rangeM: number): number;
  markCores(center: Vec3, rangeM: number, untilSimTime: number, damageMul: number, reveals: boolean): number;
  clearMarks(): void;
  /** At most one part per enemy inside the swing: what is straight ahead, else the nearest in the arc. */
  meleeHits(origin: Vec3, forward: Vec3, rangeM: number, arcDeg: number): MeleeHit[];
  /** Distance from `from` to the first part of the enemy toward its centre, or null. */
  surfaceDistance(actorId: string, from: Vec3): number | null;
  /** Removes enemy bolts within the radius and returns how many. */
  clearBolts(center: Vec3, radiusM: number): number;
  /** Cuts active beams that pass within reach and come from inside the arc. */
  cutBeams(center: Vec3, forward: Vec3, arcDeg: number, reachM: number, sec: number): void;
}
