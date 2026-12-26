/** Who has joined: derived from the cleared missions, so old saves follow the same rule. */
import type { CharacterData, SaveData } from '../core/types';
import type { Registry } from '../data/registry';

export function hasJoined(save: SaveData, character: CharacterData): boolean {
  if (character.availability !== 'mvp') return false;
  const mission = character.requiresMissionId ?? null;
  return mission === null || (save.missions[mission]?.clearCount ?? 0) > 0;
}

export const joinedIds = (registry: Registry, save: SaveData): string[] =>
  registry.characters.filter((c) => hasJoined(save, c)).map((c) => c.id);
