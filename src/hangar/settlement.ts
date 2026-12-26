/** Writes a mission result into the save and says which missions are open (04 §4.6). */
import type { MissionResult, Rank, SaveData } from '../core/types';
import type { Registry } from '../data/registry';

const MAX_SUPPLY = 9999999;
const MAX_SALVAGE = 99999;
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
