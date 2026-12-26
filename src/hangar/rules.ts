/** Loadout rules of 03 §3.7 and the single path from a loadout to its stats. */
import type { AmmoType, DerivedStats, Levels, SaveData, SavedLoadout, Selection, WeaponData } from '../core/types';
import type { Registry } from '../data/registry';
import { deriveStats } from '../stats/formulas';

export const ERROR_CODES = [
  'E_NOT_UNLOCKED',
  'E_RESERVED_CHARACTER',
  'E_SLOT_MISMATCH',
  'E_DUAL_NOT_ALLOWED',
  'E_TAG_REQUIRED',
  'E_SECONDARY_AMMO',
  'E_TWR_TOO_LOW',
] as const;
export type LoadoutError = (typeof ERROR_CODES)[number];

/** Types gated by an upgrade open with its level; the others are always available. */
export function unlockedAmmo(registry: Registry, weapon: WeaponData, levels: Levels = {}): AmmoType[] {
  if (!weapon.ranged) return [];
  const gates = registry.upgrades.filter((u) => u.target === 'weapon' && u.appliesToKinds.includes(weapon.kind));
  const gated = new Set(gates.flatMap((u) => u.unlockAmmoByLevel));
  const open = new Set(gates.flatMap((u) => u.unlockAmmoByLevel.slice(0, levels[u.id] ?? 0)));
  return weapon.ranged.ammoTypes.filter((a) => !gated.has(a) || open.has(a));
}

/** The panel and the sortie both get their stats here (03 §3.7). */
export function deriveLoadout(registry: Registry, { characterId, loadout, levels }: Selection): DerivedStats {
  return deriveStats({
    tuning: registry.tuning,
    character: registry.character(characterId),
    striker: registry.striker(loadout.strikerId),
    main: registry.weapon(loadout.mainWeaponId),
    dualWield: loadout.dualWield,
    secondary: loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null,
    upgrades: registry.upgrades,
    strikerLevels: levels?.striker,
    mainLevels: levels?.main,
    secondaryLevels: levels?.secondary,
  });
}

/** Everything the save contributes to a sortie with this loadout. */
export function selectionOf(registry: Registry, save: SaveData, characterId: string, loadout: SavedLoadout): Selection {
  const weaponLevels = (id: string | null): Levels => (id && save.upgradeLevels.weapons[id]) || {};
  const allowed = (id: string | null) => (id ? unlockedAmmo(registry, registry.weapon(id), weaponLevels(id)) : []);
  const { strikerId, mainWeaponId, dualWield, secondaryWeaponId } = loadout;
  return {
    characterId,
    loadout: { strikerId, mainWeaponId, dualWield, secondaryWeaponId },
    levels: {
      striker: save.upgradeLevels.strikers[strikerId] ?? {},
      main: weaponLevels(mainWeaponId),
      secondary: weaponLevels(secondaryWeaponId),
    },
    ammo: {
      main: loadout.mainAmmoType,
      secondary: loadout.secondaryAmmoType,
      mainAllowed: allowed(mainWeaponId),
      secondaryAllowed: allowed(secondaryWeaponId),
    },
  };
}

/**
 * Every error of the loadout, in the order of 03 §3.7. Without a save the unlock checks are skipped.
 * Ids that no data file knows count as not unlocked.
 */
export function loadoutErrors(
  registry: Registry,
  save: SaveData | null,
  characterId: string,
  loadout: SavedLoadout,
): LoadoutError[] {
  const found = new Set<LoadoutError>();
  const character = registry.characters.find((c) => c.id === characterId);
  const striker = registry.strikers.find((s) => s.id === loadout.strikerId);
  const main = registry.weapons.find((w) => w.id === loadout.mainWeaponId);
  const secondaryId = loadout.secondaryWeaponId;
  const secondary = secondaryId === null ? null : registry.weapons.find((w) => w.id === secondaryId);
  if (!character || !striker || !main || secondary === undefined) return ['E_NOT_UNLOCKED'];

  if (save) {
    const { characterIds, strikerIds, weaponIds } = save.unlocked;
    const ammoLocked = (weapon: WeaponData, ammo: AmmoType | null) =>
      ammo !== null && !!weapon.ranged && !unlockedAmmo(registry, weapon, save.upgradeLevels.weapons[weapon.id]).includes(ammo);
    if (
      !characterIds.includes(characterId) ||
      !strikerIds.includes(striker.id) ||
      !weaponIds.includes(main.id) ||
      (secondary && !weaponIds.includes(secondary.id)) ||
      ammoLocked(main, loadout.mainAmmoType) ||
      (secondary && ammoLocked(secondary, loadout.secondaryAmmoType))
    ) {
      found.add('E_NOT_UNLOCKED');
    }
  }
  if (character.availability === 'reserved') found.add('E_RESERVED_CHARACTER');
  if (!main.slots.includes('main') || (secondary && !secondary.slots.includes('secondary'))) found.add('E_SLOT_MISMATCH');
  if (loadout.dualWield && !main.dualWieldable) found.add('E_DUAL_NOT_ALLOWED');
  for (const w of [main, secondary]) {
    if (w?.requiredCharacterTag && !character.tags.includes(w.requiredCharacterTag)) found.add('E_TAG_REQUIRED');
  }
  if (!!secondary?.ranged !== (loadout.secondaryAmmoType !== null)) found.add('E_SECONDARY_AMMO');
  // A slot mismatch can put a melee weapon in the main slot; stats need only its mass.
  const stats = deriveLoadout(registry, {
    characterId,
    loadout,
    levels: save ? selectionOf(registry, save, characterId, loadout).levels : undefined,
  });
  if (stats.twr < registry.tuning.flight.twrMinSortie) found.add('E_TWR_TOO_LOW');
  return ERROR_CODES.filter((code) => found.has(code));
}
