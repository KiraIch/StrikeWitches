/** Hangar panel figures of 03 §3.7. Comparison estimates only; combat does not use them. */
import type { AmmoData, Tuning, WeaponData } from '../core/types';
import { armorEfficiency, penetration, type UpgradeMods } from './formulas';

export interface Firepower {
  armorBurst: number;
  armorSustained: number;
  /** Armour value that is penetrated at P = 1. */
  pierceArmor: number;
  coreBurst: number;
  coreSustained: number;
}

export function firepower(t: Tuning, weapon: WeaponData, ammo: AmmoData, dual: boolean, mods: UpgradeMods): Firepower {
  const w = weapon.ranged!;
  const n = dual ? 2 : 1;
  const rps = w.fireRateRpm / 60;
  const ap = w.ap * ammo.apMul;
  const eta = armorEfficiency(t, penetration(ap, t.combat.refArmorValue));
  const armorBurst = n * w.damage * ammo.armorMul * eta * rps;
  const coreBurst = n * w.damage * ammo.coreMul * w.coreMul * rps;

  const magTime = Math.floor(w.magSize * mods.mul('magSize') + 1e-9) / rps;
  const uMag = magTime / (magTime + w.reloadSec * mods.mul('reloadSec'));
  const heat = w.heatPerShot * mods.mul('heatPerShot') * ammo.heatMul;
  const uHeat = Math.min(1, (w.coolPerSec * mods.mul('coolPerSec')) / Math.max(heat * rps, 0.000001));
  const u = Math.min(uMag, uHeat);
  return { armorBurst, armorSustained: armorBurst * u, pierceArmor: ap, coreBurst, coreSustained: coreBurst * u };
}

/** Damage of one melee swing against reference armour and against a core. */
export function meleeHit(t: Tuning, weapon: WeaponData): { armor: number; core: number } {
  const m = weapon.melee!;
  return {
    armor: m.damage * armorEfficiency(t, penetration(m.ap, t.combat.refArmorValue)),
    core: m.damage * m.coreMul,
  };
}
