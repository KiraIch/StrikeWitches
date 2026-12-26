/** Research and upgrades (03 §3.3, §3.7). Pure: a refusal leaves the save untouched. */
import { isOwned } from './rules';
import type { Cost, Levels, RejectReason, SaveData } from '../core/types';
import type { Registry } from '../data/registry';

export type UnlockKind = 'striker' | 'weapon';
export type TransactionResult = { ok: true; save: SaveData; cost: Cost } | { ok: false; reason: RejectReason };

const refuse = (reason: RejectReason): TransactionResult => ({ ok: false, reason });
const affordable = (save: SaveData, cost: Cost) =>
  save.resources.supplyPoints >= cost.supplyPoints && save.resources.coreSalvage >= cost.coreSalvage;

/** Level records hold every upgrade of their target, all starting at 0 (01 §1.8). */
export function zeroLevels(registry: Registry, target: 'striker' | 'weapon'): Levels {
  return Object.fromEntries(registry.upgrades.filter((u) => u.target === target).map((u) => [u.id, 0]));
}

function pay(save: SaveData, cost: Cost): SaveData {
  const next = structuredClone(save);
  next.resources.supplyPoints -= cost.supplyPoints;
  next.resources.coreSalvage -= cost.coreSalvage;
  return next;
}

/** Names of what is still missing before a striker can be researched. */
export function missingRequirements(registry: Registry, save: SaveData, strikerId: string) {
  const striker = registry.striker(strikerId);
  return {
    strikerIds: striker.prerequisiteStrikerIds.filter((id) => !save.unlocked.strikerIds.includes(id)),
    missionId:
      striker.requiresMissionId !== null && (save.missions[striker.requiresMissionId]?.clearCount ?? 0) < 1
        ? striker.requiresMissionId
        : null,
  };
}

export function unlock(registry: Registry, save: SaveData, kind: UnlockKind, id: string): TransactionResult {
  const item = (kind === 'striker' ? registry.strikers : registry.weapons).find((i) => i.id === id);
  if (!item) return refuse('not_found');
  if (kind === 'striker') {
    const missing = missingRequirements(registry, save, id);
    if (missing.strikerIds.length > 0 || missing.missionId !== null) return refuse('prerequisite');
  }
  const owned = kind === 'striker' ? save.unlocked.strikerIds : save.unlocked.weaponIds;
  if (owned.includes(id)) return refuse('already_owned');
  if (!affordable(save, item.unlockCost)) return refuse('insufficient');

  const next = pay(save, item.unlockCost);
  if (kind === 'striker') {
    next.unlocked.strikerIds.push(id);
    // Issued gear may have been upgraded by its owner before anyone researched it.
    next.upgradeLevels.strikers[id] = { ...zeroLevels(registry, 'striker'), ...next.upgradeLevels.strikers[id] };
  } else {
    next.unlocked.weaponIds.push(id);
    // Melee weapons have no upgrade record.
    if (registry.weapon(id).ranged) {
      next.upgradeLevels.weapons[id] = { ...zeroLevels(registry, 'weapon'), ...next.upgradeLevels.weapons[id] };
    }
  }
  return { ok: true, save: next, cost: { ...item.unlockCost } };
}

export function upgrade(
  registry: Registry,
  save: SaveData,
  target: 'striker' | 'weapon',
  itemId: string,
  upgradeId: string,
): TransactionResult {
  const data = registry.upgrades.find((u) => u.id === upgradeId && u.target === target);
  const weapon = target === 'weapon' ? registry.weapons.find((w) => w.id === itemId) : null;
  const exists = target === 'striker' ? registry.strikers.some((s) => s.id === itemId) : !!weapon;
  if (!data || !exists || (weapon && !data.appliesToKinds.includes(weapon.kind))) return refuse('not_found');
  if (!isOwned(registry, save, save.activeCharacterId, target, itemId)) return refuse('prerequisite');
  const records = target === 'striker' ? save.upgradeLevels.strikers : save.upgradeLevels.weapons;
  const level = records[itemId]?.[upgradeId] ?? 0;
  if (level >= data.maxLevel) return refuse('max_level');
  const cost = data.costByLevel[level]!;
  if (!affordable(save, cost)) return refuse('insufficient');

  const next = pay(save, cost);
  const bucket = target === 'striker' ? next.upgradeLevels.strikers : next.upgradeLevels.weapons;
  bucket[itemId] = { ...zeroLevels(registry, target), ...bucket[itemId], [upgradeId]: level + 1 };
  return { ok: true, save: next, cost: { ...cost } };
}
