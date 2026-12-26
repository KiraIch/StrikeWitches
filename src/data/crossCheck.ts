/** 05 §5.2 cross-field and cross-file rules that apply to the existing data. */
import type {
  AmmoData,
  AssetData,
  CharacterData,
  EnemyAttackData,
  EnemyData,
  PlateData,
  StrikerData,
  Tuning,
  UpgradeData,
  WeaponData,
} from '../core/types';
import type { Issue, RawData } from './schemaCheck';

export interface CheckResult {
  errors: Issue[];
  warnings: Issue[];
}

const FORBIDDEN_KEYS = ['rarity', 'affix', 'element', 'enchantment', 'helmet', 'accessory', 'amulet'];

/** 01 §1.7 required assets grouped by kind, ids separated by spaces. */
export type RequiredAssets = Readonly<Record<string, string>>;

const STRIKER_STATS: Record<string, 'up' | 'down'> = {
  thrustN: 'down',
  massKg: 'up',
  maxSpeedMps: 'down',
  turnRateDegPerSec: 'down',
  boostMpPerSec: 'up',
  reqMagic: 'up',
  shieldStrength: 'down',
  mpRegenPerSec: 'down',
};
const WEAPON_STATS: Record<string, 'up' | 'down'> = {
  massKg: 'up',
  magSize: 'down',
  reloadSec: 'up',
  heatPerShot: 'up',
  coolPerSec: 'down',
};

/** Whether this value of an upgrade effect is a price rather than a gain (05 §5.2). */
export function isCostEffect(target: 'striker' | 'weapon', stat: string, op: 'mul' | 'add', value: number): boolean {
  const direction = (target === 'striker' ? STRIKER_STATS : WEAPON_STATS)[stat];
  const neutral = op === 'mul' ? 1 : 0;
  return direction === 'up' ? value > neutral : direction === 'down' && value < neutral;
}

/** V-17 works on raw data and schemas, so it runs even when V-01 fails. */
export function checkForbiddenKeys(file: string, value: unknown, path = ''): Issue[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => checkForbiddenKeys(file, v, `${path}/${i}`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, v]) => [
    ...(FORBIDDEN_KEYS.includes(key)
      ? [{ file, path: `${path}/${key}`, rule: 'V-17', message: `forbidden key "${key}"` }]
      : []),
    ...checkForbiddenKeys(file, v, `${path}/${key}`),
  ]);
}

/** Expects data that already passed V-01. */
export function crossCheck(raw: RawData, required: RequiredAssets = {}): CheckResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const list = <T>(name: keyof RawData) => (raw[name] as { items: T[] }).items;
  const characters = list<CharacterData>('characters');
  const strikers = list<StrikerData>('strikers');
  const weapons = list<WeaponData>('weapons');
  const ammo = list<AmmoData>('ammo_types');
  const upgrades = list<UpgradeData>('upgrades');
  const assets = list<AssetData>('assets');
  const enemies = list<EnemyData>('enemies');
  const attacks = list<EnemyAttackData>('enemy_attacks');
  const tuning = raw.tuning as Tuning;
  const fail = (file: string, path: string, rule: string, message: string) =>
    errors.push({ file: `${file}.json`, path, rule, message });

  const files = { characters, strikers, weapons, ammo_types: ammo, upgrades, enemies, enemy_attacks: attacks, assets };
  for (const [name, items] of Object.entries(files)) {
    const seen = new Set<string>();
    items.forEach((item, i) => {
      if (seen.has(item.id)) fail(name, `/items/${i}/id`, 'V-02', `duplicate id ${item.id}`);
      seen.add(item.id);
    });
  }
  if (!/^\d+\.\d+\.\d+$/.test((raw.version as { contentVersion: string }).contentVersion)) {
    fail('version', '/contentVersion', 'V-02', 'not x.y.z');
  }

  const strikerById = new Map(strikers.map((s) => [s.id, s]));
  const weaponById = new Map(weapons.map((w) => [w.id, w]));
  const assetById = new Map(assets.map((a) => [a.id, a]));
  const ammoIds = new Set<string>(ammo.map((a) => a.id));

  const asset = (file: string, path: string, id: string, kinds: string[]) => {
    const found = assetById.get(id);
    if (!found) fail(file, path, 'V-04', `missing asset ${id}`);
    else if (!kinds.includes(found.kind)) fail(file, path, 'V-04', `asset ${id} has kind ${found.kind}`);
  };
  characters.forEach((c, i) => asset('characters', `/items/${i}/visualId`, c.visualId, ['mesh', 'sprite']));
  strikers.forEach((s, i) => asset('strikers', `/items/${i}/visualId`, s.visualId, ['mesh', 'sprite']));
  weapons.forEach((w, i) => {
    asset('weapons', `/items/${i}/visualId`, w.visualId, ['mesh', 'sprite']);
    asset('weapons', `/items/${i}/sfxId`, w.sfxId, ['sound']);
  });
  for (const [kind, ids] of Object.entries(required)) {
    for (const id of ids.split(' ')) asset('assets', '/items', id, [kind]);
  }

  strikers.forEach((s, i) => {
    s.prerequisiteStrikerIds.forEach((pre, j) => {
      const found = strikerById.get(pre);
      if (!found) fail('strikers', `/items/${i}/prerequisiteStrikerIds/${j}`, 'V-03', `unknown striker ${pre}`);
      else if (found.tier >= s.tier) {
        fail('strikers', `/items/${i}/prerequisiteStrikerIds/${j}`, 'V-05', `${pre} tier is not lower`);
      }
    });
    if (s.requiresMissionId !== null) {
      // Missions do not exist yet; this becomes an error from Phase 5 (05 §5.4).
      warnings.push({
        file: 'strikers.json',
        path: `/items/${i}/requiresMissionId`,
        rule: 'V-03',
        message: `mission ${s.requiresMissionId} is not defined yet`,
      });
    }
  });

  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (id: string): boolean => {
    if (state.get(id) === 'done') return false;
    if (state.get(id) === 'visiting') return true;
    state.set(id, 'visiting');
    const cyclic = (strikerById.get(id)?.prerequisiteStrikerIds ?? []).some(visit);
    state.set(id, 'done');
    return cyclic;
  };
  strikers.forEach((s, i) => {
    if (visit(s.id)) fail('strikers', `/items/${i}/prerequisiteStrikerIds`, 'V-05', 'prerequisite cycle');
  });

  const free = (cost: { supplyPoints: number; coreSalvage: number }) =>
    cost.supplyPoints === 0 && cost.coreSalvage === 0;

  characters.forEach((c, i) => {
    const at = `/items/${i}/defaultLoadout`;
    const { strikerId, mainWeaponId, dualWield, secondaryWeaponId } = c.defaultLoadout;
    const striker = strikerById.get(strikerId);
    if (!striker) fail('characters', `${at}/strikerId`, 'V-03', `unknown striker ${strikerId}`);
    const slots = [
      ['mainWeaponId', mainWeaponId, 'main'],
      ['secondaryWeaponId', secondaryWeaponId, 'secondary'],
    ] as const;
    for (const [key, id, slot] of slots) {
      if (id === null) continue;
      const weapon = weaponById.get(id);
      if (!weapon) {
        fail('characters', `${at}/${key}`, 'V-03', `unknown weapon ${id}`);
        continue;
      }
      if (!weapon.slots.includes(slot)) fail('characters', `${at}/${key}`, 'V-06', `${id} has no ${slot} slot`);
      if (weapon.requiredCharacterTag && !c.tags.includes(weapon.requiredCharacterTag)) {
        fail('characters', `${at}/${key}`, 'V-06', `${id} needs tag ${weapon.requiredCharacterTag}`);
      }
      if (c.availability !== 'reserved' && !free(weapon.unlockCost)) {
        fail('characters', `${at}/${key}`, 'V-06', `${id} is not initially unlocked`);
      }
    }
    if (dualWield && weaponById.get(mainWeaponId)?.dualWieldable === false) {
      fail('characters', `${at}/dualWield`, 'V-06', `${mainWeaponId} cannot be dual wielded`);
    }
    if (
      c.availability !== 'reserved' &&
      striker &&
      (!free(striker.unlockCost) || striker.prerequisiteStrikerIds.length > 0 || striker.requiresMissionId !== null)
    ) {
      fail('characters', `${at}/strikerId`, 'V-06', `${strikerId} is not initially unlocked`);
    }
    if (c.strengthOffset > 0 && !c.tags.includes('strength.superhuman')) {
      fail('characters', `/items/${i}/tags`, 'V-07', 'strengthOffset > 0 needs strength.superhuman');
    }
  });

  weapons.forEach((w, i) => {
    const at = `/items/${i}`;
    if (w.ranged) {
      if (w.ranged.maxRangeM <= w.ranged.effectiveRangeM) {
        fail('weapons', `${at}/ranged/maxRangeM`, 'V-08', 'maxRangeM must exceed effectiveRangeM');
      }
      if (!w.ranged.ammoTypes.includes('ball')) fail('weapons', `${at}/ranged/ammoTypes`, 'V-08', 'ball missing');
      for (const a of w.ranged.ammoTypes) {
        if (!ammoIds.has(a)) fail('weapons', `${at}/ranged/ammoTypes`, 'V-03', `unknown ammo ${a}`);
      }
    }
    if (w.melee && (w.melee.clearsBolts ? w.melee.clearRadiusM <= 0 : w.melee.clearRadiusM !== 0)) {
      fail('weapons', `${at}/melee/clearRadiusM`, 'V-09', 'clearRadiusM does not match clearsBolts');
    }
  });

  upgrades.forEach((u, i) => {
    const at = `/items/${i}`;
    const bad = (path: string, message: string) => fail('upgrades', `${at}/${path}`, 'V-10', message);
    const allowed = u.target === 'striker' ? STRIKER_STATS : WEAPON_STATS;
    if (u.costByLevel.length !== u.maxLevel) bad('costByLevel', 'length differs from maxLevel');
    if (u.unlockAmmoByLevel.length !== 0 && u.unlockAmmoByLevel.length !== u.maxLevel) {
      bad('unlockAmmoByLevel', 'length must be 0 or maxLevel');
    }
    if ((u.target === 'weapon') !== u.appliesToKinds.length > 0) bad('appliesToKinds', 'does not match target');
    let hasCost = false;
    u.effects.forEach((e, j) => {
      if (e.valueByLevel.length !== u.maxLevel) bad(`effects/${j}/valueByLevel`, 'length differs from maxLevel');
      if (e.op === 'mul' && e.valueByLevel.some((v) => v < 0.5 || v > 2)) {
        bad(`effects/${j}/valueByLevel`, 'mul value outside 0.5..2');
      }
      const direction = allowed[e.stat];
      if (!direction) bad(`effects/${j}/stat`, `${e.stat} is not allowed for ${u.target}`);
      const neutral = e.op === 'mul' ? 1 : 0;
      if (direction && e.valueByLevel.some((v) => (direction === 'up' ? v > neutral : v < neutral))) hasCost = true;
    });
    if (!hasCost) bad('effects', 'no trade-off effect');
  });

  checkEnemies(enemies, attacks, fail, (path, message) =>
    warnings.push({ file: 'enemies.json', path, rule: 'V-11', message }),
  );
  enemies.forEach((e, i) => asset('enemies', `/items/${i}/visualId`, e.visualId, ['mesh', 'sprite']));
  attacks.forEach((a, i) => {
    asset('enemy_attacks', `/items/${i}/visualId`, a.visualId, ['beam', 'particle']);
    asset('enemy_attacks', `/items/${i}/sfxId`, a.sfxId, ['sound']);
  });

  const t = tuning;
  const relations: [boolean, string, string][] = [
    [t.flight.evadeIframeSec <= t.flight.evadeDurationSec, '/flight/evadeIframeSec', 'must be <= evadeDurationSec'],
    [
      t.flight.twrMinSortie <= t.flight.twrCaution && t.flight.twrCaution <= t.flight.twrAgile,
      '/flight/twrCaution',
      'twrMinSortie <= twrCaution <= twrAgile',
    ],
    [t.magic.loadWarn < t.magic.loadOver && t.magic.loadOver < t.magic.loadMax, '/magic/loadOver', 'warn < over < max'],
    [t.combat.penStart < t.combat.overpenStart, '/combat/penStart', 'penStart < overpenStart'],
    [t.flight.climbMin <= t.flight.climbMax, '/flight/climbMin', 'climbMin <= climbMax'],
    [t.ai.disengageRangeMul > t.ai.engageRangeMul, '/ai/disengageRangeMul', 'must exceed engageRangeMul'],
  ];
  for (const [ok, path, message] of relations) if (!ok) fail('tuning', path, 'V-16', message);

  return { errors, warnings };
}

/** The outer box must fully contain the inner box of the same sector. */
function contains(outer: PlateData, inner: PlateData): boolean {
  return [0, 1, 2].every((k) => Math.abs(inner.offsetM[k]! - outer.offsetM[k]!) + inner.sizeM[k]! / 2 <= outer.sizeM[k]! / 2 + 1e-9);
}

/** V-03 (attacks and split children), V-11 and V-12. */
function checkEnemies(
  enemies: EnemyData[],
  attacks: EnemyAttackData[],
  fail: (file: string, path: string, rule: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const attackById = new Map(attacks.map((a) => [a.id, a]));
  const enemyIds = new Set(enemies.map((e) => e.id));

  enemies.forEach((e, i) => {
    const at = `/items/${i}`;
    const bad = (path: string, message: string) => fail('enemies', `${at}/${path}`, 'V-11', message);
    const plateIds = new Set<string>();
    const sectors = new Map<string, PlateData[]>();
    for (const plate of e.plates) {
      if (plateIds.has(plate.id)) bad('plates', `duplicate plate id ${plate.id}`);
      plateIds.add(plate.id);
      sectors.set(plate.sector, [...(sectors.get(plate.sector) ?? []), plate]);
    }
    for (const [sector, plates] of sectors) {
      const ordered = [...plates].sort((a, b) => a.layer - b.layer);
      if (ordered.some((p, layer) => p.layer !== layer)) bad('plates', `${sector} layers are not 0.. without gaps`);
      for (let k = 1; k < ordered.length; k++) {
        if (!contains(ordered[k - 1]!, ordered[k]!)) bad('plates', `${ordered[k - 1]!.id} does not contain ${ordered[k]!.id}`);
      }
    }
    if (e.core === null && e.attacks.some((a) => a.enableWhenCoreHpBelow !== 1)) {
      bad('attacks', 'enableWhenCoreHpBelow must be 1 without a core');
    }
    e.attacks.forEach((a, j) => {
      const found = attackById.get(a.attackId);
      const path = `${at}/attacks/${j}/attackId`;
      if (!found) return fail('enemies', path, 'V-03', `unknown attack ${a.attackId}`);
      if (found.rangeM < e.preferredRangeM) fail('enemies', path, 'V-12', `${a.attackId} is shorter than preferredRangeM`);
      if (found.pattern === 'single_track' && (found.sweepDegPerSec * Math.PI * e.preferredRangeM) / 180 > 85) {
        fail('enemies', path, 'V-12', `${a.attackId} cannot be dodged at preferredRangeM`);
      }
    });
    if (e.traits.split && !enemyIds.has(e.traits.split.childEnemyId)) {
      fail('enemies', `${at}/traits/split/childEnemyId`, 'V-03', `unknown enemy ${e.traits.split.childEnemyId}`);
    }
    for (const [name, value] of Object.entries(e.traits)) {
      if (value !== null) warn(`${at}/traits/${name}`, `trait ${name} is not implemented yet`);
    }
  });

  attacks.forEach((a, i) => {
    const at = `/items/${i}`;
    if (a.pattern === 'grid_cross' && a.count % 2 !== 0) fail('enemy_attacks', `${at}/count`, 'V-12', 'grid_cross needs an even count');
    if (a.kind === 'bolt' && Math.abs(a.activeSec - (a.count - 1) * a.intervalSec) > 0.001) {
      fail('enemy_attacks', `${at}/activeSec`, 'V-12', 'must equal (count - 1) x intervalSec');
    }
  });
}
