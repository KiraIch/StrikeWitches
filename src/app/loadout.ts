/** Sortie loadout selection. The hangar (Phase 4) replaces the URL parameters. */
import type { Loadout } from '../core/types';
import type { Registry } from '../data/registry';
import { deriveStats } from '../stats/formulas';

export interface Selection {
  characterId: string;
  loadout: Loadout;
}

export function defaultSelection(registry: Registry): Selection {
  const character = registry.characters.find((c) => c.availability === 'mvp');
  if (!character) throw new Error('no selectable character');
  return { characterId: character.id, loadout: { ...character.defaultLoadout } };
}

/** ?character=&striker=&main=&dual=0|1&secondary= (secondary=none empties the slot). */
export function selectionFromQuery(registry: Registry, query: string): Selection {
  const params = new URLSearchParams(query);
  const base = defaultSelection(registry);
  const characterId = params.get('character') ?? base.characterId;
  const loadout = { ...registry.character(characterId).defaultLoadout };
  loadout.strikerId = params.get('striker') ?? loadout.strikerId;
  loadout.mainWeaponId = params.get('main') ?? loadout.mainWeaponId;
  const dual = params.get('dual');
  if (dual !== null) loadout.dualWield = dual === '1';
  const secondary = params.get('secondary');
  if (secondary !== null) loadout.secondaryWeaponId = secondary === 'none' ? null : secondary;
  return { characterId, loadout };
}

/** The subset of the 03 §3.7 error codes that does not need the hangar or a save. */
export function sortieErrors(registry: Registry, { characterId, loadout }: Selection): string[] {
  const errors: string[] = [];
  const character = registry.character(characterId);
  const main = registry.weapon(loadout.mainWeaponId);
  const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;
  if (character.availability === 'reserved') errors.push('E_RESERVED_CHARACTER');
  if (!main.slots.includes('main') || (secondary && !secondary.slots.includes('secondary'))) {
    errors.push('E_SLOT_MISMATCH');
  }
  if (loadout.dualWield && !main.dualWieldable) errors.push('E_DUAL_NOT_ALLOWED');
  for (const w of [main, secondary]) {
    if (w?.requiredCharacterTag && !character.tags.includes(w.requiredCharacterTag)) errors.push('E_TAG_REQUIRED');
  }
  const stats = deriveStats({
    tuning: registry.tuning,
    character,
    striker: registry.striker(loadout.strikerId),
    main,
    dualWield: loadout.dualWield,
    secondary,
    upgrades: registry.upgrades,
  });
  if (stats.twr < registry.tuning.flight.twrMinSortie) errors.push('E_TWR_TOO_LOW');
  return errors;
}

export const selectableCharacters = (registry: Registry) => registry.characters.filter((c) => c.availability === 'mvp');

/** Choosing a character starts from that character's default loadout; other parameters stay. */
export function characterQuery(query: string, characterId: string): string {
  const params = new URLSearchParams(query);
  for (const key of ['striker', 'main', 'dual', 'secondary']) params.delete(key);
  params.set('character', characterId);
  return `?${params.toString()}`;
}

/** The query for the next secondary weapon (or none) that this loadout may sortie with. */
export function nextSecondaryQuery(registry: Registry, selection: Selection, query: string, step = 1): string {
  const options = [null, ...registry.weapons.map((w) => w.id)].filter(
    (secondaryWeaponId) =>
      sortieErrors(registry, { ...selection, loadout: { ...selection.loadout, secondaryWeaponId } }).length === 0,
  );
  const at = options.indexOf(selection.loadout.secondaryWeaponId);
  const next = options[(at + step + options.length) % options.length] ?? null;
  const params = new URLSearchParams(query);
  params.set('secondary', next ?? 'none');
  return `?${params.toString()}`;
}
