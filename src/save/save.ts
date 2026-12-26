/** Save file: initial content, double-slot writing, validation, migration and repair (01 §1.8). */
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import type { Cost, Levels, SaveData, SavedLoadout, Settings } from '../core/types';
import type { Registry } from '../data/registry';
import { loadoutErrors } from '../hangar/rules';
import { joinedIds } from '../hangar/roster';
import { zeroLevels } from '../hangar/transactions';

export const SAVE_VERSION = 1;
export const SLOT_KEYS = ['sw.save.a', 'sw.save.b'] as const;
export const CORRUPT_KEY = 'sw.save.corrupt';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Pure step from one save version to the next, keyed by the version it starts from. */
export type Migrations = Readonly<Record<number, (old: Record<string, unknown>) => Record<string, unknown>>>;

/** Version 1 is the first one, so there is nothing to migrate yet. */
export const MIGRATIONS: Migrations = {};

export type LoadStatus = 'ok' | 'new' | 'corrupt' | 'future' | 'unavailable';

export interface Loaded {
  save: SaveData;
  status: LoadStatus;
  /** One line per semantic repair. */
  repairs: string[];
  /** False when writing would destroy data that could not be read or preserved. */
  writable: boolean;
}

const free = (c: Cost) => c.supplyPoints === 0 && c.coreSalvage === 0;

function settingsDefaults(schema: object): Settings {
  const properties = (schema as { properties: { settings: { properties: Record<string, { default: unknown }> } } })
    .properties.settings.properties;
  return Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, v.default])) as unknown as Settings;
}

function initialUnlocks(registry: Registry): SaveData['unlocked'] {
  return {
    characterIds: registry.characters.filter((c) => c.availability === 'mvp' && !c.requiresMissionId).map((c) => c.id),
    strikerIds: registry.strikers
      .filter((s) => free(s.unlockCost) && s.prerequisiteStrikerIds.length === 0 && s.requiresMissionId === null)
      .map((s) => s.id),
    weaponIds: registry.weapons.filter((w) => free(w.unlockCost)).map((w) => w.id),
  };
}

export function defaultSavedLoadout(registry: Registry, characterId: string): SavedLoadout {
  const base = registry.character(characterId).defaultLoadout;
  const secondary = base.secondaryWeaponId ? registry.weapon(base.secondaryWeaponId) : null;
  return {
    strikerId: base.strikerId,
    mainWeaponId: base.mainWeaponId,
    dualWield: base.dualWield,
    mainAmmoType: 'ball',
    secondaryWeaponId: base.secondaryWeaponId,
    secondaryAmmoType: secondary?.ranged ? 'ball' : null,
  };
}

export function newSave(registry: Registry, schema: object, now: Date): SaveData {
  const unlocked = initialUnlocks(registry);
  const missionIds = registry.missions.map((m) => m.id);
  return {
    saveVersion: SAVE_VERSION,
    contentVersion: registry.contentVersion,
    revision: 0,
    updatedAt: now.toISOString(),
    resources: {
      supplyPoints: registry.tuning.economy.startSupplyPoints,
      coreSalvage: registry.tuning.economy.startCoreSalvage,
    },
    unlocked,
    upgradeLevels: {
      strikers: Object.fromEntries(unlocked.strikerIds.map((id) => [id, zeroLevels(registry, 'striker')])),
      weapons: Object.fromEntries(
        unlocked.weaponIds.filter((id) => registry.weapon(id).ranged).map((id) => [id, zeroLevels(registry, 'weapon')]),
      ),
    },
    activeCharacterId: unlocked.characterIds[0]!,
    loadouts: Object.fromEntries(unlocked.characterIds.map((id) => [id, defaultSavedLoadout(registry, id)])),
    missions: Object.fromEntries(missionIds.map((id) => [id, { clearCount: 0, bestRank: null, bestTimeSec: null }])),
    settings: settingsDefaults(schema),
    endlessRecord: { highScore: 0, bestWave: 0, bestTimeSec: 0 },
  };
}

/** Semantic repair of a schema-valid save (01 §1.8 rule 6). */
export function repairSave(registry: Registry, input: SaveData): { save: SaveData; repairs: string[] } {
  const save = structuredClone(input);
  const repairs: string[] = [];
  const initial = initialUnlocks(registry);
  const lists = [
    ['characterIds', registry.characters],
    ['strikerIds', registry.strikers],
    ['weaponIds', registry.weapons],
  ] as const;
  for (const [key, data] of lists) {
    const known = new Set(data.map((i) => i.id));
    for (const id of save.unlocked[key]) if (!known.has(id)) repairs.push(`移除不存在的項目 ${id}`);
    save.unlocked[key] = save.unlocked[key].filter((id) => known.has(id));
    for (const id of initial[key]) {
      if (!save.unlocked[key].includes(id)) {
        save.unlocked[key].push(id);
        repairs.push(`補回初始項目 ${id}`);
      }
    }
  }

  // Who is playable follows the cleared missions; loadouts of the others are kept untouched.
  const joined = joinedIds(registry, save);
  for (const id of save.unlocked.characterIds) if (!joined.includes(id)) repairs.push(`角色需通關後加入 ${id}`);
  // Joining after a cleared mission loses nothing, so it is not reported.
  save.unlocked.characterIds = joined;

  const unlockEquipment = (l: SavedLoadout) => {
    const add = (list: string[], id: string | null) => {
      if (id !== null && !list.includes(id)) {
        list.push(id);
        repairs.push(`解鎖預設裝備 ${id}`);
      }
    };
    add(save.unlocked.strikerIds, l.strikerId);
    add(save.unlocked.weaponIds, l.mainWeaponId);
    add(save.unlocked.weaponIds, l.secondaryWeaponId);
  };

  const levels = (
    records: Record<string, Levels>,
    target: 'striker' | 'weapon',
    ids: readonly string[],
  ): Record<string, Levels> => {
    const out: Record<string, Levels> = {};
    const known = new Set(ids);
    for (const id of Object.keys(records)) if (!known.has(id)) repairs.push(`移除改裝紀錄 ${id}`);
    for (const id of ids) {
      const owned = (target === 'striker' ? save.unlocked.strikerIds : save.unlocked.weaponIds).includes(id);
      const record = Object.prototype.hasOwnProperty.call(records, id) ? records[id] : undefined;
      if (!record && !owned) continue;
      if (!record) repairs.push(`建立改裝紀錄 ${id}`);
      out[id] = Object.fromEntries(
        registry.upgrades
          .filter((u) => u.target === target)
          .map((u) => {
            const level = record?.[u.id] ?? 0;
            if (level > u.maxLevel) repairs.push(`改裝等級超過上限 ${id}/${u.id}`);
            return [u.id, Math.min(level, u.maxLevel)];
          }),
      );
    }
    return out;
  };

  const selectable = joined;
  const loadouts: Record<string, SavedLoadout> = {};
  for (const id of Object.keys(save.loadouts)) {
    if (!registry.characters.some((c) => c.id === id)) repairs.push(`移除角色配裝 ${id}`);
  }
  for (const c of registry.characters) {
    const has = Object.prototype.hasOwnProperty.call(save.loadouts, c.id);
    if (has) loadouts[c.id] = save.loadouts[c.id]!;
    else if (selectable.includes(c.id)) {
      loadouts[c.id] = defaultSavedLoadout(registry, c.id);
      if (!c.issuedDefaultLoadout) unlockEquipment(loadouts[c.id]!);
      if (!c.requiresMissionId) repairs.push(`建立角色配裝 ${c.id}`);
    }
  }

  const rebuildLevels = () => {
    save.upgradeLevels = {
      strikers: levels(save.upgradeLevels.strikers, 'striker', registry.strikers.map((s) => s.id)),
      weapons: levels(save.upgradeLevels.weapons, 'weapon', registry.weapons.filter((w) => w.ranged).map((w) => w.id)),
    };
  };
  rebuildLevels();

  for (const id of selectable) {
    // Too little thrust only blocks the sortie; such a loadout may be kept (02 §2.4).
    const illegal = loadoutErrors(registry, save, id, loadouts[id]!).filter((e) => e !== 'E_TWR_TOO_LOW');
    if (illegal.length === 0) continue;
    loadouts[id] = defaultSavedLoadout(registry, id);
    repairs.push(`配裝不合法，改用預設 ${id}（${illegal.join('、')}）`);
    if (!registry.character(id).issuedDefaultLoadout) unlockEquipment(loadouts[id]!);
  }
  save.loadouts = loadouts;
  save.endlessRecord ??= { highScore: 0, bestWave: 0, bestTimeSec: 0 };
  rebuildLevels();

  // Saves written before the campaign existed only know some missions. Adding the rest loses
  // nothing, so it is not reported as a repair; records of other ids are kept (01 §1.8).
  for (const { id } of registry.missions) {
    save.missions[id] ??= { clearCount: 0, bestRank: null, bestTimeSec: null };
  }

  if (!selectable.includes(save.activeCharacterId)) {
    repairs.push(`目前角色無法選擇 ${save.activeCharacterId}`);
    save.activeCharacterId = selectable[0]!;
  }
  return { save, repairs: [...new Set(repairs)] };
}

type Slot = { kind: 'empty' } | { kind: 'invalid' | 'future'; raw: string } | { kind: 'valid'; raw: string; save: SaveData };

export class SaveStore {
  private readonly validate: ValidateFunction;
  private writable = true;

  constructor(
    /** null when the browser refuses access to storage. */
    private readonly storage: StorageLike | null,
    private readonly registry: Registry,
    private readonly schema: object,
    private readonly now: () => Date = () => new Date(),
    private readonly migrations: Migrations = MIGRATIONS,
  ) {
    this.validate = new Ajv2020({ allErrors: false, strict: false }).compile(schema);
  }

  /** Stored text is untrusted: parse, migrate, then check against the schema. */
  private read(raw: string | null): Slot {
    if (raw === null) return { kind: 'empty' };
    try {
      let value: unknown = JSON.parse(raw);
      const version = (value as { saveVersion?: unknown } | null)?.saveVersion;
      if (typeof version === 'number' && version > SAVE_VERSION) return { kind: 'future', raw };
      if (typeof version === 'number' && Number.isInteger(version)) {
        for (let v = version; v < SAVE_VERSION; v++) {
          const step = this.migrations[v];
          if (!step) return { kind: 'invalid', raw };
          value = step(value as Record<string, unknown>);
        }
      }
      // Settings added without a version bump get their defaults before validation.
      const stored = (value as { settings?: unknown } | null)?.settings;
      if (stored && typeof stored === 'object') {
        const s = stored as Record<string, unknown>;
        s.difficulty ??= 'normal';
        s.showTips ??= true;
        s.holdToAim ??= false;
      }
      return this.validate(value) ? { kind: 'valid', raw, save: value as SaveData } : { kind: 'invalid', raw };
    } catch (error) {
      console.warn('unreadable save slot', error);
      return { kind: 'invalid', raw };
    }
  }

  private slots(storage: StorageLike): Slot[] {
    return SLOT_KEYS.map((key) => this.read(storage.getItem(key)));
  }

  load(): Loaded {
    const fresh = (status: LoadStatus, writable: boolean): Loaded => {
      this.writable = writable;
      return { save: newSave(this.registry, this.schema, this.now()), status, repairs: [], writable };
    };
    if (!this.storage) return fresh('unavailable', false);
    let slots: Slot[];
    try {
      slots = this.slots(this.storage);
    } catch (error) {
      console.warn('storage unavailable', error);
      return fresh('unavailable', false);
    }
    // A newer game wrote this: leave both slots as they are.
    if (slots.some((s) => s.kind === 'future')) return fresh('future', false);
    const valid = slots.flatMap((s) => (s.kind === 'valid' ? [s.save] : []));
    if (valid.length > 0) {
      const newest = valid.reduce((a, b) => (b.revision > a.revision ? b : a));
      this.writable = true;
      return { ...repairSave(this.registry, newest), status: 'ok', writable: true };
    }
    const broken = slots.flatMap((s) => (s.kind === 'invalid' ? [s.raw] : []));
    if (broken.length === 0) return fresh('new', true);
    return fresh('corrupt', this.preserve(this.storage, broken));
  }

  /** Moves unreadable text aside. On failure the originals stay and nothing is written over them. */
  private preserve(storage: StorageLike, broken: string[]): boolean {
    try {
      const earlier = storage.getItem(CORRUPT_KEY);
      storage.setItem(CORRUPT_KEY, [...(earlier === null ? [] : [earlier]), ...broken].join('\n'));
      for (const key of SLOT_KEYS) storage.removeItem(key);
      return true;
    } catch (error) {
      console.warn('could not preserve the damaged save', error);
      return false;
    }
  }

  /** Writes over the older or invalid slot and returns what was written. Throws on failure. */
  write(save: SaveData): SaveData {
    if (!this.storage || !this.writable) throw new Error('readonly');
    const slots = this.slots(this.storage);
    // A newer game may have written since this one loaded.
    if (slots.some((s) => s.kind === 'future')) {
      this.writable = false;
      throw new Error('readonly');
    }
    const revisions = slots.map((s) => (s.kind === 'valid' ? s.save.revision : -1));
    // Another tab saved after this one loaded: writing would discard its progress.
    if (Math.max(...revisions) > save.revision) throw new Error('stale');
    const target = revisions[0]! <= revisions[1]! ? 0 : 1;
    const next: SaveData = {
      ...save,
      contentVersion: this.registry.contentVersion,
      revision: Math.max(save.revision, ...revisions) + 1,
      updatedAt: this.now().toISOString(),
    };
    if (!this.validate(next)) throw new Error('invalid save data');
    this.storage.setItem(SLOT_KEYS[target], JSON.stringify(next));
    return next;
  }
}

export interface SaveTarget {
  get(): SaveData;
  /** Takes over the revision and time stamp of a successful write. */
  written(save: SaveData): void;
  failed(reason: string): void;
}

export const DEBOUNCE_MS = 1000;

/** Immediate or debounced writing; a failed write stays pending so it can be retried. */
export class Saver {
  private timer: ReturnType<typeof setTimeout> | null = null;
  pending = false;

  constructor(
    private readonly store: SaveStore,
    private readonly target: SaveTarget,
  ) {}

  request(immediate: boolean): void {
    this.pending = true;
    if (immediate) return void this.flush();
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), DEBOUNCE_MS);
  }

  flush(): boolean {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (!this.pending) return true;
    try {
      this.target.written(this.store.write(this.target.get()));
      this.pending = false;
      return true;
    } catch (error) {
      console.warn('save failed', error);
      this.target.failed(error instanceof Error ? error.name === 'Error' ? error.message : error.name : String(error));
      return false;
    }
  }
}
