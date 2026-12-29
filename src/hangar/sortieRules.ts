/**
 * Sortie restrictions of a mission (03 §3.7): who leads, who flies along and on which unit.
 * Pure. Nothing here writes the save: a lent unit and a called-in leader last one sortie only.
 */
import type { MissionData } from '../core/types';
import type { Registry } from '../data/registry';
import { chooseWingmen } from '../combat/wingmen';

export const MISSION_ERROR_CODES = ['E_LEADER_RESTRICTED', 'E_STRIKER_RESTRICTED'] as const;
export type MissionError = (typeof MISSION_ERROR_CODES)[number];

/**
 * Who leads the sortie: the wanted character while the mission allows her, else the first allowed one who has joined.
 * Null when nobody allowed has joined.
 */
export function sortieLeader(mission: MissionData, joined: readonly string[], wanted: string): string | null {
  const allowed = mission.restrictions?.leaderIds;
  if (!allowed || allowed.includes(wanted)) return wanted;
  return allowed.find((id) => joined.includes(id)) ?? null;
}

/** The loadout actually flown: a lent unit replaces the saved one, nothing else changes. */
export function flownLoadout<T extends { strikerId: string }>(mission: MissionData, loadout: T): T {
  const lent = mission.restrictions?.loanStrikerId;
  return lent ? { ...loadout, strikerId: lent } : loadout;
}

/** Restrictions a leader and the unit she would fly break. Check the flown loadout. */
export function missionErrors(mission: MissionData, characterId: string, strikerId: string): MissionError[] {
  const r = mission.restrictions;
  if (!r) return [];
  const found: MissionError[] = [];
  if (r.leaderIds && !r.leaderIds.includes(characterId)) found.push('E_LEADER_RESTRICTED');
  const units = r.loanStrikerId ? [r.loanStrikerId] : r.strikerIds;
  if (units && !units.includes(strikerId)) found.push('E_STRIKER_RESTRICTED');
  return found;
}

/**
 * Companions of a mission sortie. Fixed ones always fly; the rest come from the pool, or the usual choice,
 * while the player keeps companions on, up to the mission's limit.
 */
export function missionWingmen(
  registry: Registry,
  mission: MissionData,
  joined: readonly string[],
  leaderId: string,
  count: number,
  enabled: boolean,
): string[] {
  const rule = mission.restrictions?.wingmen;
  if (!rule) return enabled ? chooseWingmen(registry, joined, leaderId, count, mission.order) : [];
  const fixed = (rule.fixedIds ?? []).filter((id) => id !== leaderId).slice(0, rule.max);
  const room = enabled ? Math.min(rule.max, count) - fixed.length : 0;
  if (room <= 0) return fixed;
  const usual = chooseWingmen(registry, joined, leaderId, registry.characters.length, mission.order);
  const pool = rule.poolIds ? usual.filter((id) => rule.poolIds!.includes(id)) : usual;
  return [...fixed, ...pool.filter((id) => !fixed.includes(id)).slice(0, room)];
}

/** One line per restriction, for the mission list and the briefing. Empty without restrictions. */
export function restrictionLines(registry: Registry, mission: MissionData): string[] {
  const r = mission.restrictions;
  if (!r) return [];
  const names = (ids: readonly string[]) => ids.map((id) => registry.character(id).displayName).join('、');
  const units = (ids: readonly string[]) => ids.map((id) => registry.striker(id).displayName).join('、');
  const lines: string[] = [];
  if (r.leaderIds) lines.push(`限定出擊：${names(r.leaderIds)}`);
  if (r.wingmen) {
    const fixed = r.wingmen.fixedIds ?? [];
    if (r.wingmen.max === 0) lines.push('單機出擊：沒有僚機');
    else if (fixed.length > 0) lines.push(`固定僚機：${names(fixed)}（主角本人除外，最多 ${r.wingmen.max} 名）`);
    else lines.push(`僚機最多 ${r.wingmen.max} 名${r.wingmen.poolIds ? `，限 ${names(r.wingmen.poolIds)}` : ''}`);
  }
  if (r.loanStrikerId) lines.push(`任務借用機：${units([r.loanStrikerId])}（不需解鎖，出擊後歸還）`);
  if (r.strikerIds) lines.push(`限定機型：${units(r.strikerIds)}`);
  return lines;
}
