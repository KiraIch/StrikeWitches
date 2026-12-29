/**
 * Loadout from URL parameters. Development builds only: the hangar is the way to pick a loadout,
 * and these skip the save file (02 §2.3).
 */
import type { Selection } from '../core/types';
import type { Registry } from '../data/registry';
import { loadoutErrors } from '../hangar/rules';
import { missionErrors } from '../hangar/sortieRules';

export type { Selection };

export const QUERY_KEYS = ['character', 'striker', 'main', 'dual', 'secondary', 'mission'] as const;

export function defaultSelection(registry: Registry): Selection {
  const character = registry.characters.find((c) => c.availability === 'mvp' && !c.requiresMissionId);
  if (!character) throw new Error('no selectable character');
  return { characterId: character.id, loadout: { ...character.defaultLoadout } };
}

/** ?mission=<id> flies that mission instead of the test scene. */
export const missionFromQuery = (query: string): string | null => new URLSearchParams(query).get('mission');

/**
 * ?character=&striker=&main=&dual=0|1&secondary= (secondary=none empties the slot).
 * With ?mission= the first allowed leader and the lent unit stand in for an absent character and striker.
 */
export function selectionFromQuery(registry: Registry, query: string): Selection {
  const params = new URLSearchParams(query);
  const base = defaultSelection(registry);
  const missionId = missionFromQuery(query);
  const rules = missionId ? registry.mission(missionId).restrictions : undefined;
  const characterId = params.get('character') ?? rules?.leaderIds?.[0] ?? base.characterId;
  const loadout = { ...registry.character(characterId).defaultLoadout };
  loadout.strikerId = params.get('striker') ?? rules?.loanStrikerId ?? loadout.strikerId;
  loadout.mainWeaponId = params.get('main') ?? loadout.mainWeaponId;
  const dual = params.get('dual');
  if (dual !== null) loadout.dualWield = dual === '1';
  const secondary = params.get('secondary');
  if (secondary !== null) loadout.secondaryWeaponId = secondary === 'none' ? null : secondary;
  return { characterId, loadout };
}

/** 03 §3.7 without the unlock checks, which need a save; with a mission, its restrictions too. */
export function sortieErrors(registry: Registry, { characterId, loadout }: Selection, missionId: string | null = null): string[] {
  const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;
  const mission = missionId ? registry.mission(missionId) : null;
  return [
    ...(mission ? missionErrors(mission, characterId, loadout.strikerId) : []),
    ...loadoutErrors(registry, null, characterId, {
      ...loadout,
      mainAmmoType: 'ball',
      secondaryAmmoType: secondary?.ranged ? 'ball' : null,
    }, mission?.restrictions?.loanStrikerId ?? null),
  ];
}
