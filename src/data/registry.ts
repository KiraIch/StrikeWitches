/** Validates the raw data once, freezes it and offers lookup by id (01 §1.4). */
import type {
  AmmoData,
  AssetData,
  CharacterData,
  EnemyAttackData,
  EnemyData,
  MissionData,
  StrikerData,
  Tuning,
  UpgradeData,
  VisualData,
  WeaponData,
} from '../core/types';
import { checkForbiddenKeys, crossCheck, type CheckResult, type RequiredAssets } from './crossCheck';
import { checkSchema, DATA_NAMES, type RawData, type Schemas } from './schemaCheck';

/** V-01 to V-12 and V-16 to V-18 over data and schemas. Reports every error at once. */
export function validateData(raw: RawData, schemas: Schemas, required?: RequiredAssets): CheckResult {
  const errors = DATA_NAMES.flatMap((name) => [
    ...checkSchema(name, raw[name], schemas[name]),
    ...checkForbiddenKeys(`${name}.json`, raw[name]),
    ...checkForbiddenKeys(`${name}.schema.json`, schemas[name]),
  ]);
  // Cross checks assume well-formed data.
  if (errors.some((e) => e.rule === 'V-01')) return { errors, warnings: [] };
  const cross = crossCheck(raw, required);
  return { errors: [...errors, ...cross.errors], warnings: cross.warnings };
}

export interface Registry {
  tuning: Tuning;
  contentVersion: string;
  characters: readonly CharacterData[];
  /** Units that can be researched; `striker()` also finds the lent ones. */
  strikers: readonly StrikerData[];
  /** Units only a mission lends (`loanOnly`). */
  loanStrikers: readonly StrikerData[];
  weapons: readonly WeaponData[];
  ammoTypes: readonly AmmoData[];
  upgrades: readonly UpgradeData[];
  assets: readonly AssetData[];
  visuals: VisualData;
  enemies: readonly EnemyData[];
  enemyAttacks: readonly EnemyAttackData[];
  /** The campaign and endless mode, sorted by order; side stories are apart. */
  missions: readonly MissionData[];
  /** Character side stories, sorted by order. */
  sideMissions: readonly MissionData[];
  /** Either kind. */
  mission(id: string): MissionData;
  enemy(id: string): EnemyData;
  enemyAttack(id: string): EnemyAttackData;
  character(id: string): CharacterData;
  striker(id: string): StrikerData;
  weapon(id: string): WeaponData;
  ammo(id: string): AmmoData;
  asset(id: string): AssetData | undefined;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Call only with data that passed validateData. */
export function createRegistry(raw: RawData): Registry {
  const data = deepFreeze(structuredClone(raw));
  const items = <T>(name: keyof RawData) => (data[name] as { items: T[] }).items;
  const lookup = <T extends { id: string }>(list: readonly T[], label: string) => {
    const map = new Map(list.map((i) => [i.id, i]));
    return (id: string): T => {
      const found = map.get(id);
      if (!found) throw new Error(`unknown ${label}: ${id}`);
      return found;
    };
  };
  const characters = items<CharacterData>('characters');
  const allStrikers = items<StrikerData>('strikers');
  const strikers = allStrikers.filter((s) => !s.loanOnly);
  const weapons = items<WeaponData>('weapons');
  const ammoTypes = items<AmmoData>('ammo_types');
  const assets = items<AssetData>('assets');
  const enemies = items<EnemyData>('enemies');
  const enemyAttacks = items<EnemyAttackData>('enemy_attacks');
  const allMissions = [...items<MissionData>('missions')].sort((a, b) => a.order - b.order);
  const missions = allMissions.filter((m) => !m.sideStory);
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  return {
    tuning: data.tuning as Tuning,
    contentVersion: (data.version as { contentVersion: string }).contentVersion,
    characters,
    strikers,
    loanStrikers: allStrikers.filter((s) => s.loanOnly),
    weapons,
    ammoTypes,
    upgrades: items<UpgradeData>('upgrades'),
    assets,
    visuals: data.visuals as VisualData,
    enemies,
    enemyAttacks,
    missions,
    sideMissions: allMissions.filter((m) => m.sideStory),
    mission: lookup(allMissions, 'mission'),
    enemy: lookup(enemies, 'enemy'),
    enemyAttack: lookup(enemyAttacks, 'enemy attack'),
    character: lookup(characters, 'character'),
    striker: lookup(allStrikers, 'striker'),
    weapon: lookup(weapons, 'weapon'),
    ammo: lookup(ammoTypes, 'ammo type'),
    asset: (id) => assetMap.get(id),
  };
}
