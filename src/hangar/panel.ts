/** The four live figures of 03 §3.7 and the extra lines below them. */
import type { DerivedStats, SaveData, SavedLoadout, Selection } from '../core/types';
import type { Registry } from '../data/registry';
import { upgradeMods } from '../stats/formulas';
import { firepower, meleeHit, type Firepower } from '../stats/panel';
import { deriveLoadout, selectionOf } from './rules';

export type TwrGrade = 'blocked' | 'heavy' | 'normal' | 'agile';

export interface Panel extends Firepower {
  stats: DerivedStats;
  twrGrade: TwrGrade;
  boostMpPerSec: number;
  melee: { armor: number; core: number } | null;
}

export function panelOf(registry: Registry, selection: Selection): Panel {
  const { tuning } = registry;
  const { loadout, levels, ammo } = selection;
  const stats = deriveLoadout(registry, selection);
  const main = registry.weapon(loadout.mainWeaponId);
  const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;
  const f = tuning.flight;
  return {
    stats,
    twrGrade:
      stats.twr < f.twrMinSortie ? 'blocked' : stats.twr < f.twrCaution ? 'heavy' : stats.twr < f.twrAgile ? 'normal' : 'agile',
    boostMpPerSec:
      registry.striker(loadout.strikerId).boostMpPerSec *
      upgradeMods(registry.upgrades, levels?.striker ?? {}, 'striker').mul('boostMpPerSec') *
      stats.mpCostMul *
      (stats.boostCostMul ?? 1),
    ...firepower(
      tuning,
      main,
      registry.ammo(ammo?.main ?? 'ball'),
      loadout.dualWield,
      upgradeMods(registry.upgrades, levels?.main ?? {}, 'weapon', main.kind),
    ),
    melee: secondary?.melee ? meleeHit(tuning, secondary) : null,
  };
}

export const savedPanel = (registry: Registry, save: SaveData, characterId: string, loadout: SavedLoadout): Panel =>
  panelOf(registry, selectionOf(registry, save, characterId, loadout));
