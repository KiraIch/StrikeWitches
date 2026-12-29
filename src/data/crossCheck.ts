/** 05 §5.2 cross-field and cross-file rules that apply to the existing data. */
import type {
  AmmoData,
  AssetData,
  CharacterData,
  EnemyAttackData,
  EnemyData,
  MissionData,
  PlateData,
  StrikerData,
  Tuning,
  VisualData,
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
  const missions = list<MissionData>('missions');
  const tuning = raw.tuning as Tuning;
  const fail = (file: string, path: string, rule: string, message: string) =>
    errors.push({ file: `${file}.json`, path, rule, message });

  const files = { characters, strikers, weapons, ammo_types: ammo, upgrades, enemies, enemy_attacks: attacks, missions, assets };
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
  // Every shipped mesh has exactly one look recipe (V-04).
  const visuals = raw.visuals as VisualData;
  const placed = new Set<string>();
  visuals.theaters.forEach((t, i) => {
    for (const id of t.missions) {
      if (!missions.some((m) => m.id === id) || placed.has(id)) fail('visuals', `/theaters/${i}/missions`, 'V-04', `unknown or repeated mission ${id}`);
      placed.add(id);
    }
    for (const id of t.nest) if (!t.missions.includes(id)) fail('visuals', `/theaters/${i}/nest`, 'V-04', `${id} is not in this group`);
  });
  const recipes: [string, { assetId: string }[], string[]][] = [
    ['characters', visuals.characters, characters.map((c) => c.visualId)],
    ['strikers', visuals.strikers, strikers.map((s) => s.visualId)],
    ['weapons', visuals.weapons, weapons.map((w) => w.visualId)],
    ['enemies', visuals.enemies, enemies.map((e) => e.visualId)],
    ['ships', visuals.ships, missions.flatMap((m) => (m.convoy ? [m.convoy.visualId] : []))],
  ];
  for (const [group, looks, used] of recipes) {
    for (const id of new Set(used)) {
      const count = looks.filter((l) => l.assetId === id).length;
      if (count !== 1) fail('visuals', `/${group}`, 'V-04', `${id} has ${count} recipes`);
    }
    looks.forEach((l, i) => {
      if (!assetById.has(l.assetId)) fail('visuals', `/${group}/${i}/assetId`, 'V-04', `missing asset ${l.assetId}`);
    });
  }
  for (const [kind, ids] of Object.entries(required)) {
    for (const id of ids.split(' ')) asset('assets', '/items', id, [kind]);
  }
  const characterByVisual = new Map(characters.map((c) => [c.visualId, c]));
  assets.forEach((a, i) => {
    const src = a.source;
    if (!src) return;
    if (src.format === 'vrm') {
      if (!src.url.endsWith('.vrm')) fail('assets', `/items/${i}/source/url`, 'V-04', `vrm asset ${a.id} must point to a .vrm file`);
      const owner = characterByVisual.get(a.id);
      if (owner) {
        const expected = `characters/${owner.unit ?? 'other'}/${owner.id}.vrm`;
        if (src.url !== expected) {
          warnings.push({ file: 'assets.json', path: `/items/${i}/source/url`, rule: 'V-04', message: `expected unit path ${expected}, got ${src.url}` });
        }
      }
    } else if (src.vrmFit !== undefined) {
      warnings.push({ file: 'assets.json', path: `/items/${i}/source/vrmFit`, rule: 'V-04', message: `vrmFit ignored for non-vrm format ${src.format}` });
    }
  });

  strikers.forEach((s, i) => {
    s.prerequisiteStrikerIds.forEach((pre, j) => {
      const found = strikerById.get(pre);
      if (!found) fail('strikers', `/items/${i}/prerequisiteStrikerIds/${j}`, 'V-03', `unknown striker ${pre}`);
      // A refit may sit on the same tier as what it is rebuilt from.
      else if (s.variantOf ? found.tier > s.tier : found.tier >= s.tier) {
        fail('strikers', `/items/${i}/prerequisiteStrikerIds/${j}`, 'V-05', `${pre} tier is not lower`);
      }
    });
    if (s.requiresMissionId !== null && !missions.some((m) => m.id === s.requiresMissionId)) {
      fail('strikers', `/items/${i}/requiresMissionId`, 'V-03', `unknown mission ${s.requiresMissionId}`);
    }
  });

  checkVariants(strikers, new Set(characters.map((c) => c.id)), fail);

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
      if (c.availability !== 'reserved' && !c.issuedDefaultLoadout && !free(weapon.unlockCost)) {
        fail('characters', `${at}/${key}`, 'V-06', `${id} is not initially unlocked`);
      }
    }
    if (dualWield && weaponById.get(mainWeaponId)?.dualWieldable === false) {
      fail('characters', `${at}/dualWield`, 'V-06', `${mainWeaponId} cannot be dual wielded`);
    }
    if (dualWield && !c.tags.includes('weapon.dual')) {
      fail('characters', `${at}/dualWield`, 'V-06', `${c.id} needs tag weapon.dual`);
    }
    if (
      c.availability !== 'reserved' &&
      !c.issuedDefaultLoadout &&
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

  checkEnemies(enemies, attacks, fail);
  const knownMission = (id: string) => missions.some((m) => m.id === id);
  characters.forEach((c, i) => {
    const id = c.requiresMissionId ?? null;
    if (id !== null && !knownMission(id)) fail('characters', `/items/${i}/requiresMissionId`, 'V-03', `unknown mission ${id}`);
  });
  if (!characters.some((c) => c.availability === 'mvp' && !c.requiresMissionId)) {
    fail('characters', '/items', 'V-06', 'no character is playable from the start');
  }
  weapons.forEach((w, i) => {
    const id = w.ultimate?.requiresMissionId;
    if (id && !knownMission(id)) fail('weapons', `/items/${i}/ultimate/requiresMissionId`, 'V-03', `unknown mission ${id}`);
    if (w.ultimate && !w.melee) fail('weapons', `/items/${i}/ultimate`, 'V-06', 'only melee weapons have an ultimate');
  });
  checkMissions(missions, enemies, characters, strikers, fail, asset);
  checkSideStories(raw, fail);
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
    (e.phases ?? []).forEach((phase, j) => {
      const path = `${at}/phases/${j}`;
      const prev = e.phases![j - 1];
      const ordered = !prev || prev.coreStage < phase.coreStage || (prev.coreStage === phase.coreStage && phase.coreHpBelow < prev.coreHpBelow);
      if (!e.core || (phase.coreStage === 1 && !e.traits.trueCore) || !ordered) fail('enemies', path, 'V-11', 'phase needs a core and a falling threshold');
      if (phase.summon && !enemyIds.has(phase.summon.enemyId)) fail('enemies', `${path}/summon/enemyId`, 'V-03', `unknown enemy ${phase.summon.enemyId}`);
    });
    const t = e.tactics ?? {};
    const children = { pods: t.pods?.childEnemyId, layer: t.layer?.enemyId, launcher: t.launcher?.enemyId };
    for (const [key, id] of Object.entries(children)) {
      if (id !== undefined && !enemyIds.has(id)) fail('enemies', `${at}/tactics/${key}`, 'V-03', `unknown enemy ${id}`);
    }
    for (const id of [...(t.pods?.plateIds ?? []), ...(t.launcher?.hatchPlateIds ?? []), ...(t.shift?.plateIds ?? [])]) {
      if (!plateIds.has(id)) bad('tactics', `unknown plate ${id}`);
    }
    if (t.shift && !e.core) bad('tactics/shift', 'needs a core');
    // These share one clock and one warning.
    if ([t.layer, t.launcher, t.shift, t.mirror, t.mend].filter(Boolean).length > 1) bad('tactics', 'only one of layer, launcher, shift, mirror and mend');
    if (t.mirror) {
      const back = attackById.get(t.mirror.attackId);
      if (back?.kind !== 'bolt') fail('enemies', `${at}/tactics/mirror/attackId`, 'V-03', `${t.mirror.attackId} is not a bolt attack`);
    }
    // Only what cannot attack by itself may come without an attack.
    if (e.attacks.length === 0 && e.behavior !== 'static' && e.behavior !== 'evasive') bad('attacks', 'missing');
    if (e.traits.split && !enemyIds.has(e.traits.split.childEnemyId)) {
      fail('enemies', `${at}/traits/split/childEnemyId`, 'V-03', `unknown enemy ${e.traits.split.childEnemyId}`);
    }
  });

  attacks.forEach((a, i) => {
    const at = `/items/${i}`;
    if (a.pattern === 'grid_cross' && a.count % 2 !== 0) fail('enemy_attacks', `${at}/count`, 'V-12', 'grid_cross needs an even count');
    if (a.kind === 'bolt' && a.pattern !== 'ram' && Math.abs(a.activeSec - (a.count - 1) * a.intervalSec) > 0.001) {
      fail('enemy_attacks', `${at}/activeSec`, 'V-12', 'must equal (count - 1) x intervalSec');
    }
  });
}

/** V-18: families of refits and the pilots named on them (10 §1.2). */
function checkVariants(
  strikers: StrikerData[],
  characterIds: ReadonlySet<string>,
  fail: (file: string, path: string, rule: string, message: string) => void,
): void {
  const byId = new Map(strikers.map((s) => [s.id, s]));
  strikers.forEach((s, i) => {
    const bad = (path: string, message: string) => fail('strikers', `/items/${i}/${path}`, 'V-18', message);
    if (s.variantOf !== undefined) {
      const base = byId.get(s.variantOf);
      if (!base) bad('variantOf', `unknown striker ${s.variantOf}`);
      else if (base.nationality !== s.nationality) bad('variantOf', 'base belongs to another nation');
      else if (base.variantOf !== undefined) bad('variantOf', 'base is itself a variant');
      const [pre, ...more] = s.prerequisiteStrikerIds;
      if (pre === undefined || more.length > 0 || (pre !== s.variantOf && byId.get(pre)?.variantOf !== s.variantOf)) {
        bad('prerequisiteStrikerIds', 'a variant needs exactly one prerequisite from its own family');
      }
    } else {
      if (s.variantClass !== undefined && s.variantClass !== 'paper') bad('variantClass', `${s.variantClass} needs variantOf`);
    }
    if (s.variantOf !== undefined && s.variantClass === undefined) bad('variantClass', 'a variant needs a class');
    const special = (id: string) => ['unit', 'ace'].includes(byId.get(id)?.variantClass ?? '');
    if (s.prerequisiteStrikerIds.some(special)) bad('prerequisiteStrikerIds', 'squadron and ace units are side branches');
    const seen = new Set<string>();
    for (const id of (s.pilotBonus ?? []).flatMap((b) => b.characterIds)) {
      if (!characterIds.has(id)) bad('pilotBonus', `unknown character ${id}`);
      if (seen.has(id)) bad('pilotBonus', `${id} appears twice`);
      seen.add(id);
    }
  });
}

/** V-03, V-04, V-05 and V-13 for data/missions.json. */
function checkMissions(
  missions: MissionData[],
  enemies: EnemyData[],
  characters: CharacterData[],
  strikers: StrikerData[],
  fail: (file: string, path: string, rule: string, message: string) => void,
  asset: (file: string, path: string, id: string, kinds: string[]) => void,
): void {
  const byId = new Map(missions.map((m) => [m.id, m]));
  const enemyById = new Map(enemies.map((e) => [e.id, e]));
  const characterIds = new Set(characters.map((c) => c.id));
  const strikerIds = new Set(strikers.map((s) => s.id));
  missions.forEach((m, i) => {
    const at = `/items/${i}`;
    const bad = (path: string, message: string) => fail('missions', `${at}/${path}`, 'V-13', message);
    if (m.prerequisiteMissionId !== null && !byId.has(m.prerequisiteMissionId)) {
      fail('missions', `${at}/prerequisiteMissionId`, 'V-03', `unknown mission ${m.prerequisiteMissionId}`);
    }
    const seen = new Set<string>();
    for (let id: string | null = m.id; id !== null; id = byId.get(id)?.prerequisiteMissionId ?? null) {
      if (seen.has(id)) {
        fail('missions', `${at}/prerequisiteMissionId`, 'V-05', 'prerequisite cycle');
        break;
      }
      seen.add(id);
    }
    asset('missions', `${at}/bgmId`, m.bgmId, ['music']);
    if (m.convoy) asset('missions', `${at}/convoy/visualId`, m.convoy.visualId, ['mesh', 'sprite']);
    const { s, a, b } = m.rankTimeSec;
    if (!(s < a && a < b && b <= (m.timeLimitSec ?? Infinity))) bad('rankTimeSec', 'need s < a < b <= timeLimitSec');
    if ((m.objective.type === 'protect_convoy') !== (m.convoy !== null)) bad('convoy', 'does not match the objective');
    if (m.convoy && m.convoy.minSurvivors > m.convoy.count) bad('convoy/minSurvivors', 'exceeds count');
    if ((m.objective.type === 'survive') !== (m.objective.surviveSec !== undefined)) bad('objective/surviveSec', 'only for survive');
    if ((m.objective.surviveSec ?? 0) > (m.timeLimitSec ?? Infinity)) bad('objective/surviveSec', 'exceeds timeLimitSec');
    m.waves.forEach((w, j) => {
      const rem = w.remainingAtMost ?? 0;
      if (rem === 0) return;
      // Split children count toward the survivors of a wave.
      const before = m.waves[j - 1]?.spawns.reduce((n, x) => n + x.count * (enemyById.get(x.enemyId)?.traits.split?.count ?? 1), 0) ?? 0;
      if (w.trigger !== 'previous_wave_cleared' || rem >= before) bad(`waves/${j}/remainingAtMost`, 'must be below the previous wave');
    });
    if (m.waves[0]?.trigger === 'previous_wave_cleared') bad('waves/0/trigger', 'the first wave has no previous wave');
    m.waves.forEach((w, j) =>
      w.spawns.forEach((spawn, k) => {
        if (!enemyById.has(spawn.enemyId)) {
          fail('missions', `${at}/waves/${j}/spawns/${k}/enemyId`, 'V-03', `unknown enemy ${spawn.enemyId}`);
        }
      }),
    );
    if (m.bounty) {
      if (!enemyById.has(m.bounty.enemyId)) fail('missions', `${at}/bounty/enemyId`, 'V-03', `unknown enemy ${m.bounty.enemyId}`);
      if (m.bounty.afterWave >= m.waves.length) bad('bounty/afterWave', 'no such wave');
    }
    const eventIds = new Set<string>();
    (m.events ?? []).forEach((e, j) => {
      if (eventIds.has(e.id)) bad(`events/${j}/id`, `duplicate event id ${e.id}`);
      eventIds.add(e.id);
      if (e.afterWave >= m.waves.length) bad(`events/${j}/afterWave`, 'no such wave');
      if (e.kind !== 'relay') return;
      if (!enemyById.has(e.enemyId)) fail('missions', `${at}/events/${j}/enemyId`, 'V-03', `unknown enemy ${e.enemyId}`);
      if (Math.hypot(e.centerM[0], e.centerM[2]) > m.arenaRadiusM) bad(`events/${j}/centerM`, 'outside the arena');
    });
    const race = m.objective.type === 'race';
    if (!race && m.waves.length === 0) bad('waves', 'must have at least one wave');
    if (race !== (m.objective.checkpoints !== undefined)) bad('objective/checkpoints', 'only for race');
    if (race !== (m.objective.rival !== undefined)) bad('objective/rival', 'only for race');
    if (m.objective.rival) {
      if (!characterIds.has(m.objective.rival.characterId)) {
        fail('missions', `${at}/objective/rival/characterId`, 'V-03', `unknown character ${m.objective.rival.characterId}`);
      }
      if (!strikerIds.has(m.objective.rival.strikerId)) {
        fail('missions', `${at}/objective/rival/strikerId`, 'V-03', `unknown striker ${m.objective.rival.strikerId}`);
      }
    }
    const recon = m.objective.type === 'recon';
    if (recon !== (m.objective.reconPoints !== undefined)) bad('objective/reconPoints', 'only for recon');
    if (recon !== (m.objective.reconDwellSec !== undefined)) bad('objective/reconDwellSec', 'only for recon');
    if ((m.objective.type === 'hunt') !== (m.objective.targetCount !== undefined)) bad('objective/targetCount', 'only for hunt');
    const target = m.objective.targetEnemyId;
    if (target !== null && !enemyById.has(target)) {
      fail('missions', `${at}/objective/targetEnemyId`, 'V-03', `unknown enemy ${target}`);
    }
    if (m.objective.type === 'destroy_core') {
      const total = m.waves.flatMap((w) => w.spawns).filter((x) => x.enemyId === target).reduce((n, x) => n + x.count, 0);
      if (total !== 1 || !enemyById.get(target ?? '')?.core) bad('objective/targetEnemyId', 'needs exactly one enemy with a core');
    } else if (m.objective.type === 'hunt') {
      const total = m.waves.flatMap((w) => w.spawns).filter((x) => x.enemyId === target).reduce((n, x) => n + x.count, 0);
      if (target === null || total < (m.objective.targetCount ?? 0)) bad('objective/targetCount', 'not enough of the target in the waves');
    } else if (target !== null) bad('objective/targetEnemyId', 'must be null for this objective');
    const outside = (p: readonly number[]) => Math.hypot(p[0]!, p[2]!) > m.arenaRadiusM;
    if (m.bounty && outside(m.bounty.centerM)) bad('bounty/centerM', 'outside the arena');
    if (outside(m.playerSpawnM)) bad('playerSpawnM', 'outside the arena');
    if (outside(m.resupplyZone.centerM)) bad('resupplyZone/centerM', 'outside the arena');
    m.objective.reconPoints?.forEach((p, j) => {
      if (outside(p.centerM)) bad(`objective/reconPoints/${j}/centerM`, 'outside the arena');
    });
    m.objective.checkpoints?.forEach((p, j) => {
      if (outside(p.centerM)) bad(`objective/checkpoints/${j}/centerM`, 'outside the arena');
    });
    m.waves.forEach((w, j) =>
      w.spawns.forEach((spawn, k) => {
        if (outside(spawn.centerM)) bad(`waves/${j}/spawns/${k}/centerM`, 'outside the arena');
      }),
    );
  });
}

/** V-19: side stories stay outside the campaign, and sortie restrictions and lent units point at usable data. */
function checkSideStories(raw: RawData, fail: (file: string, path: string, rule: string, message: string) => void): void {
  const list = <T>(name: keyof RawData) => (raw[name] as { items: T[] }).items;
  const missions = list<MissionData>('missions');
  const characters = list<CharacterData>('characters');
  const strikers = list<StrikerData>('strikers');
  const side = new Set(missions.filter((m) => m.sideStory).map((m) => m.id));
  const characterById = new Map(characters.map((c) => [c.id, c]));
  const strikerById = new Map(strikers.map((s) => [s.id, s]));
  const bad = (file: string, path: string, message: string) => fail(file, path, 'V-19', message);

  // Nothing of the campaign may wait for a side story.
  characters.forEach((c, i) => {
    if (c.requiresMissionId && side.has(c.requiresMissionId)) bad('characters', `/items/${i}/requiresMissionId`, 'a side story cannot open a join');
  });
  strikers.forEach((s, i) => {
    if (s.requiresMissionId && side.has(s.requiresMissionId)) bad('strikers', `/items/${i}/requiresMissionId`, 'a side story cannot open research');
  });
  list<WeaponData>('weapons').forEach((w, i) => {
    if (w.ultimate && side.has(w.ultimate.requiresMissionId)) bad('weapons', `/items/${i}/ultimate/requiresMissionId`, 'a side story cannot open an ultimate');
  });

  missions.forEach((m, i) => {
    const at = `/items/${i}`;
    if (m.sideStory) {
      if (m.objective.type === 'endless') bad('missions', `${at}/objective/type`, 'a side story cannot be endless');
      if (m.prerequisiteMissionId === null) bad('missions', `${at}/prerequisiteMissionId`, 'a side story opens after a mission');
    } else if (m.prerequisiteMissionId !== null && side.has(m.prerequisiteMissionId)) {
      bad('missions', `${at}/prerequisiteMissionId`, 'the campaign cannot wait for a side story');
    }
    const r = m.restrictions;
    if (!r) return;
    const where = `${at}/restrictions`;
    const pilot = (id: string, path: string, joined: boolean) => {
      const c = characterById.get(id);
      if (!c) fail('missions', path, 'V-03', `unknown character ${id}`);
      else if (joined && c.availability !== 'mvp') bad('missions', path, `${id} is not playable`);
    };
    r.leaderIds?.forEach((id, j) => pilot(id, `${where}/leaderIds/${j}`, true));
    r.wingmen?.fixedIds?.forEach((id, j) => pilot(id, `${where}/wingmen/fixedIds/${j}`, false));
    r.wingmen?.poolIds?.forEach((id, j) => pilot(id, `${where}/wingmen/poolIds/${j}`, true));
    if (r.wingmen?.fixedIds) {
      const { max, fixedIds } = r.wingmen;
      // The leader may be one of the fixed companions; she does not fly beside herself.
      const most = Math.max(...(r.leaderIds ?? ['']).map((id) => fixedIds.filter((x) => x !== id).length));
      if (most > max) bad('missions', `${where}/wingmen/max`, 'fewer than the fixed companions');
    }
    r.strikerIds?.forEach((id, j) => {
      const s = strikerById.get(id);
      if (!s) fail('missions', `${where}/strikerIds/${j}`, 'V-03', `unknown striker ${id}`);
      else if (s.loanOnly) bad('missions', `${where}/strikerIds/${j}`, `${id} is only lent; use loanStrikerId`);
    });
    if (r.loanStrikerId !== undefined) {
      const lent = strikerById.get(r.loanStrikerId);
      if (!lent) fail('missions', `${where}/loanStrikerId`, 'V-03', `unknown striker ${r.loanStrikerId}`);
      if (r.strikerIds) bad('missions', `${where}/strikerIds`, 'a lent unit already fixes the striker');
      const tag = lent?.requiredCharacterTag;
      if (tag && !r.leaderIds) bad('missions', `${where}/leaderIds`, `${r.loanStrikerId} needs named leaders who can fly it`);
      for (const id of r.leaderIds ?? []) {
        if (tag && !characterById.get(id)?.tags.includes(tag)) bad('missions', `${where}/loanStrikerId`, `${id} cannot fly ${r.loanStrikerId}`);
      }
    }
  });

  // A lent unit stands outside the research tree and every loadout.
  const lentIds = new Set(strikers.filter((s) => s.loanOnly).map((s) => s.id));
  strikers.forEach((s, i) => {
    const at = `/items/${i}`;
    if (s.loanOnly && (s.prerequisiteStrikerIds.length > 0 || s.requiresMissionId !== null || s.variantOf !== undefined)) {
      bad('strikers', at, 'a lent unit has no prerequisite, mission gate or family');
    }
    for (const id of [...s.prerequisiteStrikerIds, ...(s.variantOf ? [s.variantOf] : [])]) {
      if (lentIds.has(id)) bad('strikers', at, `${id} is only lent`);
    }
  });
  characters.forEach((c, i) => {
    if (lentIds.has(c.defaultLoadout.strikerId)) bad('characters', `/items/${i}/defaultLoadout/strikerId`, `${c.defaultLoadout.strikerId} is only lent`);
  });
}
