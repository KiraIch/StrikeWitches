/** Pure path helpers for unit-organized VRM character assets under `public/assets/characters/`. */

export const CHARACTER_UNIT_FOLDERS = ['501', '502', '503', '504', '505', '506', '507', '508', 'other'] as const;
export type CharacterUnitFolder = (typeof CHARACTER_UNIT_FOLDERS)[number];

/** Maps a character's `unit` field (e.g. `'501'`, `'502'`, `'508'`) to its folder name. */
export function characterUnitFolder(unit?: string | null): string {
  const trimmed = unit?.trim();
  if (!trimmed) return 'other';
  if ((CHARACTER_UNIT_FOLDERS as readonly string[]).includes(trimmed)) return trimmed;
  if (/^\d{3}$/.test(trimmed)) return trimmed;
  return 'other';
}

/** Relative path under `public/assets/` for a character's VRM model. */
export function characterVrmPath(unit: string | null | undefined, characterId: string): string {
  return `characters/${characterUnitFolder(unit)}/${characterId}.vrm`;
}

/** True if `url` matches the expected unit-organized VRM path for `characterId`. */
export function isVrmPathForCharacter(url: string, unit: string | null | undefined, characterId: string): boolean {
  return url === characterVrmPath(unit, characterId);
}
