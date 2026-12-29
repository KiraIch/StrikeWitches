/** Writes a mission result into the save and says which missions are open (04 §4.6). */
import type { MissionResult, Rank, SaveData, StrikerData } from '../core/types';
import type { Registry } from '../data/registry';

/** The most an account can hold; save.schema.json rejects anything above. */
export const MAX_SUPPLY = 9_999_999;
export const MAX_SALVAGE = 99_999;
const ORDER: Rank[] = ['S', 'A', 'B', 'C'];

export function missionUnlocked(registry: Registry, save: SaveData, missionId: string): boolean {
  const before = registry.mission(missionId).prerequisiteMissionId;
  return before === null || (save.missions[before]?.clearCount ?? 0) > 0;
}

/** The first open mission not yet cleared, else the last open one. */
export function nextMission(registry: Registry, save: SaveData): string {
  const open = registry.missions.filter((m) => missionUnlocked(registry, save, m.id));
  return (open.find((m) => !save.missions[m.id]?.clearCount) ?? open[open.length - 1]!).id;
}

/** The mission that opens after this one in the same line (campaign or side story), if the save may fly it. */
export const followingMission = (registry: Registry, save: SaveData, missionId: string): string | null =>
  (registry.mission(missionId).sideStory ? registry.sideMissions : registry.missions)
    .find((m) => m.prerequisiteMissionId === missionId && missionUnlocked(registry, save, m.id))?.id ?? null;

/** Units whose research waits for this mission. */
export const strikersOpenedBy = (registry: Registry, missionId: string): StrikerData[] =>
  registry.strikers.filter((s) => s.requiresMissionId === missionId);

/** Pure. The ammunition fee can empty the account but never takes it below zero. */
export function applySettlement(save: SaveData, result: MissionResult): SaveData {
  const next = structuredClone(save);
  const { supplyPoints, coreSalvage } = next.resources;
  next.resources.supplyPoints = Math.min(MAX_SUPPLY, Math.max(0, supplyPoints + result.gain.supplyPoints - result.ammoCost));
  next.resources.coreSalvage = Math.min(MAX_SALVAGE, coreSalvage + result.gain.coreSalvage);
  const record = next.missions[result.missionId] ?? { clearCount: 0, bestRank: null, bestTimeSec: null };
  if (result.success) {
    record.clearCount += 1;
    if (record.bestRank === null || ORDER.indexOf(result.rank!) < ORDER.indexOf(record.bestRank)) record.bestRank = result.rank;
    record.bestTimeSec = record.bestTimeSec === null ? result.timeSec : Math.min(record.bestTimeSec, result.timeSec);
  }
  next.missions[result.missionId] = record;
  if (result.endlessScore !== undefined || result.endlessWave !== undefined) {
    const prev = next.endlessRecord ?? { highScore: 0, bestWave: 0, bestTimeSec: 0 };
    next.endlessRecord = {
      highScore: Math.max(prev.highScore, result.endlessScore ?? 0),
      bestWave: Math.max(prev.bestWave, result.endlessWave ?? 0),
      bestTimeSec: Math.max(prev.bestTimeSec, result.timeSec),
    };
  }
  return next;
}
