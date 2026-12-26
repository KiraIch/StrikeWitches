/**
 * Loadout from URL parameters. Development builds only: the hangar is the way to pick a loadout,
 * and these skip the save file (02 §2.3).
 */
import type { Selection } from '../core/types';
import type { Registry } from '../data/registry';
import { loadoutErrors } from '../hangar/rules';

export type { Selection };

export const QUERY_KEYS = ['character', 'striker', 'main', 'dual', 'secondary'] as const;

export function defaultSelection(registry: Registry): Selection {
  const character = registry.characters.find((c) => c.availability === 'mvp' && !c.requiresMissionId);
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

/** 03 §3.7 without the unlock checks, which need a save. */
export function sortieErrors(registry: Registry, { characterId, loadout }: Selection): string[] {
  const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;
  return loadoutErrors(registry, null, characterId, {
    ...loadout,
    mainAmmoType: 'ball',
    secondaryAmmoType: secondary?.ranged ? 'ball' : null,
  });
}
