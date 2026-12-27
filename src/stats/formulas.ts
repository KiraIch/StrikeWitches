/** All formulas of 02. Pure functions; no runtime state. */
import { clamp } from '../core/math';
import type {
  CharacterData,
  DerivedStats,
  LoadState,
  StrikerData,
  Tuning,
  UpgradeData,
  UpgradeLevels,
  WeaponData,
} from '../core/types';

export interface UpgradeMods {
  mul(stat: string): number;
  add(stat: string): number;
}

/** U×(stat) and U+(stat) (02 §2.1). */
export function upgradeMods(
  upgrades: readonly UpgradeData[],
  levels: UpgradeLevels,
  target: 'striker' | 'weapon',
  weaponKind?: string,
): UpgradeMods {
  const collect = (stat: string, op: 'mul' | 'add'): number[] => {
    const values: number[] = [];
    for (const u of upgrades) {
      const level = Math.min(levels[u.id] ?? 0, u.maxLevel);
      if (level <= 0 || u.target !== target) continue;
      if (target === 'weapon' && !u.appliesToKinds.some((k) => k === weaponKind)) continue;
      for (const e of u.effects) if (e.stat === stat && e.op === op) values.push(e.valueByLevel[level - 1]!);
    }
    return values;
  };
  return {
    mul: (stat) => collect(stat, 'mul').reduce((a, b) => a * b, 1),
    add: (stat) => collect(stat, 'add').reduce((a, b) => a + b, 0),
  };
}

export function gripPenalty(t: Tuning, mainMassKg: number, gripLimitKg: number): number {
  const g = mainMassKg / Math.max(gripLimitKg, 1e-6);
  return clamp(1 + t.combat.gripPenaltySlope * Math.max(0, g - 1), 1, t.combat.gripPenaltyMax);
}

export const dualRecoilMul = (t: Tuning, dual: boolean, strength: number): number =>
  dual ? 1 + (t.combat.dualRecoilMul - 1) * (1 - strength) : 1;

export const dualSpreadMul = (t: Tuning, dual: boolean, strength: number): number =>
  dual ? 1 + (t.combat.dualSpreadMul - 1) * (1 - strength) : 1;

export function recoilPerShotDeg(
  t: Tuning,
  recoilDeg: number,
  totalMassKg: number,
  dual: boolean,
  strength: number,
  grip: number,
): number {
  return (
    recoilDeg *
    Math.sqrt(t.combat.recoilRefMassKg / Math.max(totalMassKg, 1e-6)) *
    dualRecoilMul(t, dual, strength) *
    grip *
    (1 - t.combat.strengthRecoilCut * strength)
  );
}

export function recoilPeakDeg(t: Tuning, perShotDeg: number, shotsPerSec: number): number {
  const denom = 1 - Math.exp(-1 / Math.max(shotsPerSec * t.combat.recoilTauSec, 1e-6));
  return Math.min(t.combat.recoilMaxDeg, perShotDeg / Math.max(denom, 1e-12));
}

export const loadState = (t: Tuning, load: number): LoadState =>
  load <= t.magic.loadWarn ? 'SAFE' : load <= t.magic.loadOver ? 'WARNING' : 'OVERLOAD';

export function overloadMultipliers(t: Tuning, load: number) {
  const x = Math.max(0, load - t.magic.loadOver);
  const m = t.magic;
  return {
    overload: x,
    mpCostMul: Math.min(m.overMpMax, 1 + m.overMpLinear * x + m.overMpQuad * x * x),
    shieldDecayMul: Math.max(m.overShieldMin, 1 / (1 + m.overShieldSlope * x)),
    mpRegenMul: Math.max(m.overRegenMin, 1 - m.overRegenSlope * x),
  };
}

export function magicLoad(
  t: Tuning,
  reqMpMax: number,
  reqMpRegen: number,
  reqMul: number,
  mpMax: number,
  mpRegen: number,
): number {
  const lMax = (reqMpMax * reqMul) / Math.max(mpMax, 1);
  const lReg = (reqMpRegen * reqMul) / Math.max(mpRegen, 0.1);
  return clamp(Math.max(lMax, lReg), 0, t.magic.loadMax);
}

/** Share of a unit's magic demand left to a pilot after the given number of cleared campaign missions. */
export const trainingMul = (t: Tuning, cleared: number): number =>
  Math.max(t.magic.trainMin, 1 - t.magic.trainPerMission * Math.max(0, cleared));

export interface DeriveInput {
  tuning: Tuning;
  character: CharacterData;
  striker: StrikerData;
  main: WeaponData;
  dualWield: boolean;
  secondary: WeaponData | null;
  upgrades: readonly UpgradeData[];
  strikerLevels?: UpgradeLevels;
  mainLevels?: UpgradeLevels;
  secondaryLevels?: UpgradeLevels;
  /** Campaign missions cleared. */
  training?: number;
}

export function deriveStats(input: DeriveInput): DerivedStats {
  const { tuning: t, character: c, striker: k, main, secondary, dualWield, upgrades } = input;
  const f = t.flight;
  const uk = upgradeMods(upgrades, input.strikerLevels ?? {}, 'striker');
  const uw = upgradeMods(upgrades, input.mainLevels ?? {}, 'weapon', main.kind);
  const us = upgradeMods(upgrades, input.secondaryLevels ?? {}, 'weapon', secondary?.kind);

  const n = dualWield ? 2 : 1;
  const strength = c.strengthOffset;
  const mainMass = n * main.massKg * uw.mul('massKg');
  const payloadKg = mainMass + (secondary ? secondary.massKg * us.mul('massKg') : 0);
  const strikerMass = k.massKg * uk.mul('massKg') + uk.add('massKg');
  const totalMassKg = f.pilotMassKg + strikerMass + payloadKg;
  const thrustN = k.thrustN * uk.mul('thrustN');
  const twr = thrustN / (totalMassKg * f.gravityMps2);

  const refMass = f.pilotMassKg + k.massKg + k.refPayloadKg;
  const thrustRatio = thrustN / k.thrustN;
  const massRatio = (thrustRatio * refMass) / totalMassKg;
  const handlingMassKg =
    f.pilotMassKg + strikerMass + payloadKg * (1 - t.combat.strengthHandlingCut * strength);
  const handlingRatio = (thrustRatio * refMass) / handlingMassKg;

  // Suomus pilots and crews mix foreign equipment freely (03 §3.3).
  const sameNation =
    c.nationality === k.nationality ||
    c.nationality === 'suomus' ||
    !!k.universalAffinity ||
    c.tags.includes('affinity.universal');
  // Stacks with the same-nation bonus (10 §2).
  const bonus = k.pilotBonus?.find((b) => b.characterIds.includes(c.id));
  const maxSpeedMps =
    k.maxSpeedMps *
    (bonus?.speedMul ?? 1) *
    uk.mul('maxSpeedMps') *
    clamp(massRatio ** f.speedExp, f.speedFactorMin, f.speedFactorMax);
  const accelMps2 =
    ((f.accelCoef * thrustN) / totalMassKg) * (sameNation ? t.affinity.accelMul : 1) * (bonus?.accelMul ?? 1);
  const dualTurn = dualWield ? 1 - (1 - t.combat.dualTurnMul) * (1 - strength) : 1;
  const turnRateDegPerSec =
    k.turnRateDegPerSec *
    uk.mul('turnRateDegPerSec') *
    clamp(handlingRatio ** f.turnExp, f.turnFactorMin, f.turnFactorMax) *
    (sameNation ? t.affinity.turnMul : 1) *
    (bonus?.turnMul ?? 1) *
    dualTurn;
  const climbFactor = clamp(f.climbBase + f.climbPerTwr * twr, f.climbMin, f.climbMax);

  const load = magicLoad(
    t,
    k.reqMpMax,
    k.reqMpRegenPerSec,
    uk.mul('reqMagic') * (sameNation ? t.affinity.reqMul : 1) * (bonus?.reqMul ?? 1) * trainingMul(t, input.training ?? 0),
    c.mpMax,
    c.mpRegenPerSec,
  );
  const over = overloadMultipliers(t, load);
  const regen = bonus?.mpRegenMul ?? 1;
  const mpRegenPerSec = c.mpRegenPerSec * uk.mul('mpRegenPerSec') * over.mpRegenMul * regen;
  const shieldEff = c.shieldStrength * uk.mul('shieldStrength') * over.shieldDecayMul;

  const grip = gripPenalty(t, mainMass, c.gripLimitKg);
  const ranged = main.ranged;
  const perShot = ranged
    ? recoilPerShotDeg(t, ranged.recoilDeg, totalMassKg, dualWield, strength, grip)
    : 0;

  return {
    payloadKg,
    totalMassKg,
    handlingMassKg,
    thrustN,
    twr,
    massRatio,
    handlingRatio,
    maxSpeedMps,
    boostSpeedMps: maxSpeedMps * k.boostSpeedMul,
    accelMps2,
    turnRateDegPerSec,
    climbFactor,
    magicLoad: load,
    ...over,
    mpRegenMul: over.mpRegenMul * regen,
    mpRegenPerSec,
    ...(bonus?.boostCostMul !== undefined ? { boostCostMul: bonus.boostCostMul } : {}),
    ...(bonus?.faultMul !== undefined ? { faultMul: bonus.faultMul } : {}),
    ...(bonus?.searchMul !== undefined ? { searchMul: bonus.searchMul } : {}),
    blockMpPerDamage: t.magic.shieldBlockMpPerDamage / Math.max(shieldEff, 1e-6),
    gripPenalty: grip,
    recoilPerShotDeg: perShot,
    recoilPeakDeg: ranged ? recoilPeakDeg(t, perShot, (n * ranged.fireRateRpm) / 60) : 0,
    spreadDeg: ranged ? ranged.dispersionDeg * dualSpreadMul(t, dualWield, strength) * grip : 0,
    loadState: loadState(t, load),
  };
}

/** f_range (02 §2.10). */
export function rangeFactor(t: Tuning, distance: number, effective: number, max: number): number {
  if (distance <= effective) return 1;
  if (distance > max) return 0;
  return 1 - ((1 - t.combat.falloffMinMul) * (distance - effective)) / Math.max(max - effective, 1e-9);
}

export const penetration = (ap: number, armorValue: number): number => ap / Math.max(armorValue, 1e-6);

/** η(P) */
export const armorEfficiency = (t: Tuning, p: number): number =>
  clamp(t.combat.penFloor + t.combat.penSlope * (p - t.combat.penStart), t.combat.penFloor, t.combat.penMax);

/** ψ(P) */
export const overpenRatio = (t: Tuning, p: number): number =>
  clamp((p - t.combat.overpenStart) / t.combat.overpenRange, 0, t.combat.overpenMax);
