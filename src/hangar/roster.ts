/** Who has joined: derived from the cleared missions, so old saves follow the same rule. */
import type { CharacterData, SaveData } from '../core/types';
import type { Registry } from '../data/registry';

export function hasJoined(save: SaveData, character: CharacterData): boolean {
  if (character.availability !== 'mvp') return false;
  const mission = character.requiresMissionId ?? null;
  return mission === null || (save.missions[mission]?.clearCount ?? 0) > 0;
}

/** Nobody in the squad can use this tagged item yet: who could, and the mission after which she joins. */
export function waitingPilot(registry: Registry, save: SaveData, tag: string | null | undefined): CharacterData | null {
  if (!tag) return null;
  const able = registry.characters.filter((c) => c.availability === 'mvp' && c.tags.includes(tag));
  if (able.some((c) => save.unlocked.characterIds.includes(c.id))) return null;
  const order = (c: CharacterData) => (c.requiresMissionId ? registry.mission(c.requiresMissionId).order : 0);
  return able.sort((a, b) => order(a) - order(b))[0] ?? null;
}

export const joinedIds = (registry: Registry, save: SaveData): string[] =>
  registry.characters.filter((c) => hasJoined(save, c)).map((c) => c.id);
