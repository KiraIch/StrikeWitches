/** Search, filter and order of the flying units across all nations. Pure, so the hangar only draws the result. */
import type { SaveData, StrikerData } from '../../core/types';
import type { Registry } from '../../data/registry';
import { researchStatus, type NodeStatus } from '../../hangar/tree';
import { CATEGORY, NATION, VARIANT_NOTE } from './labels';

export const STRIKER_FILTERS = [
  ['all', '全部'],
  ['owned', '已擁有'],
  ['ready', '可研發'],
  ['poor', '差資源'],
  ['mine', '★ 專用機'],
] as const;
export type StrikerFilter = (typeof STRIKER_FILTERS)[number][0];

export const STRIKER_SORTS = [
  ['tier', '階級'],
  ['speed', '極速'],
  ['turn', '迴轉'],
  ['accel', '推重'],
  ['payload', '負重'],
  ['cost', '費用'],
] as const;
export type StrikerSort = (typeof STRIKER_SORTS)[number][0];

export interface StrikerQuery {
  text: string;
  filter: StrikerFilter;
  sort: StrikerSort;
}

/** Full-width forms, case and punctuation do not matter. */
const fold = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\s\-‐–.・·/()（）「」]/g, '');

const haystacks = new WeakMap<StrikerData, string>();
function haystack(registry: Registry, s: StrikerData): string {
  let text = haystacks.get(s);
  if (text === undefined) {
    const pilots = (s.pilotBonus ?? []).flatMap((b) => b.characterIds.map((id) => registry.character(id).displayName));
    const parts = [s.displayName, s.id, NATION[s.nationality], CATEGORY[s.category], String(s.year), s.variantClass ? VARIANT_NOTE[s.variantClass] : '', ...pilots];
    // The separator cannot be typed, so a word never matches across two fields.
    text = parts.map(fold).join('\n');
    haystacks.set(s, text);
  }
  return text;
}

const accepts: Record<Exclude<StrikerFilter, 'all' | 'mine'>, readonly NodeStatus[]> = {
  owned: ['equipped', 'owned'],
  ready: ['researchable'],
  poor: ['poor'],
};

/** Best first, except tier and cost, which read from the cheapest up. */
const ORDER: Record<StrikerSort, (s: StrikerData) => number> = {
  tier: (s) => s.tier,
  speed: (s) => -s.maxSpeedMps,
  turn: (s) => -s.turnRateDegPerSec,
  accel: (s) => -s.thrustN / s.massKg,
  payload: (s) => -s.refPayloadKg,
  cost: (s) => s.unlockCost.supplyPoints,
};

/** Every word has to match somewhere: name, nation, category, year, class or a favoured pilot. */
export function findStrikers(registry: Registry, save: SaveData, characterId: string, query: StrikerQuery): StrikerData[] {
  const words = query.text.split(/\s+/).map(fold).filter(Boolean);
  const { filter } = query;
  const order = ORDER[query.sort];
  return registry.strikers
    .filter((s) => words.every((w) => haystack(registry, s).includes(w)))
    .filter((s) => {
      if (filter === 'all') return true;
      if (filter === 'mine') return !!s.pilotBonus?.some((b) => b.characterIds.includes(characterId));
      return accepts[filter].includes(researchStatus(registry, save, 'striker', s.id));
    })
    .sort((a, b) => order(a) - order(b) || a.tier - b.tier || a.year - b.year);
}
