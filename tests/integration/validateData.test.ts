import { describe, expect, it } from 'vitest';
import { rawData, schemas } from '../../src/data/bundled';
import { validateData } from '../../src/data/registry';
import { checkSchema, DATA_NAMES, type DataName, type RawData } from '../../src/data/schemaCheck';
import { loadFiles } from '../../scripts/lib/files';
import { runValidation } from '../../scripts/lib/runValidation';
import { REQUIRED_ASSETS } from '../../scripts/lib/requiredAssets';
import { checkHardcodedIds, checkImports, readSources } from '../../scripts/lib/sourceRules';

/* Fixtures are the real data with one defect each. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Draft = any;
const broken = (mutate: (d: Draft) => void) => {
  const draft = structuredClone(rawData) as Draft;
  mutate(draft);
  return validateData(draft as RawData, schemas, REQUIRED_ASSETS);
};
const rules = (mutate: (d: Draft) => void) => [...new Set(broken(mutate).errors.map((e) => e.rule))];
const item = (d: Draft, file: DataName, id: string) => d[file].items.find((i: Draft) => i.id === id);
const root = new URL('../..', import.meta.url).pathname;

describe('shipped data', () => {
  it('passes without errors or warnings', () => {
    const result = validateData(rawData, schemas, REQUIRED_ASSETS);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(loadFiles(root).parseErrors).toEqual([]);
  });
});

describe('negative fixtures', () => {
  it.each([
    ['massKg', (d: Draft, v: unknown) => (item(d, 'weapons', 'mg42').massKg = v)],
    ['thrustN', (d: Draft, v: unknown) => (d.strikers.items[0].thrustN = v)],
    ['gripLimitKg', (d: Draft, v: unknown) => (d.characters.items[0].gripLimitKg = v)],
    ['fireRateRpm', (d: Draft, v: unknown) => (item(d, 'weapons', 'mg42').ranged.fireRateRpm = v)],
  ])('V-01: %s rejects 0, negative, string, null and NaN', (_name, set) => {
    for (const value of [0, -1, '10', null, Number.NaN]) {
      expect(rules((d) => set(d, value)), String(value)).toContain('V-01');
    }
  });

  it('V-01: melee in the main slot, gun without ranged data, unknown field, missing field', () => {
    expect(rules((d) => (item(d, 'weapons', 'reppumaru').slots = ['main']))).toContain('V-01');
    expect(rules((d) => (item(d, 'weapons', 'mg42').ranged = null))).toContain('V-01');
    expect(rules((d) => (d.tuning.flight.extra = 1))).toContain('V-01');
    expect(rules((d) => delete d.tuning.flight.speedExp)).toContain('V-01');
  });

  it('V-01 and V-17: a helmet field', () => {
    const found = rules((d) => (d.characters.items[0].helmet = 'x'));
    expect(found).toContain('V-01');
    expect(found).toContain('V-17');
  });

  it.each([
    ['V-02', (d: Draft) => d.weapons.items.push(structuredClone(d.weapons.items[0]))],
    ['V-03', (d: Draft) => (d.strikers.items[1].prerequisiteStrikerIds = ['nobody'])],
    ['V-04', (d: Draft) => (d.weapons.items[0].sfxId = 'vis.weapon.mg42')],
    ['V-04', (d: Draft) => (d.assets.items = d.assets.items.filter((a: Draft) => a.id !== 'bgm.hangar'))],
    ['V-06', (d: Draft) => (d.characters.items[0].defaultLoadout.mainWeaponId = 'mg42')],
    ['V-07', (d: Draft) => (d.characters.items[0].strengthOffset = 0.5)],
    ['V-08', (d: Draft) => (d.weapons.items[0].ranged.maxRangeM = d.weapons.items[0].ranged.effectiveRangeM)],
    ['V-09', (d: Draft) => (item(d, 'weapons', 'fuso_gunto').melee.clearRadiusM = 5)],
    ['V-10', (d: Draft) => d.upgrades.items[0].costByLevel.pop()],
    ['V-10', (d: Draft) => (d.upgrades.items[0].effects = d.upgrades.items[0].effects.slice(0, 1))],
    ['V-16', (d: Draft) => (d.tuning.flight.evadeIframeSec = 0.9)],
    ['V-03', (d: Draft) => (d.enemies.items[0].attacks[0].attackId = 'nobody')],
    ['V-03', (d: Draft) => (d.enemies.items[0].traits.split = { childEnemyId: 'nobody', count: 2, triggerCoreHpBelow: 0.5 })],
    ['V-04', (d: Draft) => (d.enemy_attacks.items[0].sfxId = 'vis.fx.shield')],
    ['V-11', (d: Draft) => (d.enemies.items[2].plates[1].layer = 2)],
    ['V-11', (d: Draft) => (d.enemies.items[2].plates[1].id = d.enemies.items[2].plates[0].id)],
    ['V-11', (d: Draft) => (d.enemies.items[0].attacks[0].enableWhenCoreHpBelow = 0.5)],
    ['V-11', (d: Draft) => (d.enemies.items[2].plates[1].sizeM = [70, 4, 13])],
    ['V-12', (d: Draft) => (item(d, 'enemy_attacks', 'beam_track_m').sweepDegPerSec = 20)],
    ['V-12', (d: Draft) => (item(d, 'enemy_attacks', 'beam_grid_xl').count = 9)],
    ['V-12', (d: Draft) => (item(d, 'enemy_attacks', 'beam_track_m').rangeM = 400)],
    ['V-12', (d: Draft) => (item(d, 'enemy_attacks', 'bolt_burst_s').activeSec = 1)],
  ])('%s is reported', (rule, mutate) => {
    expect(rules(mutate)).toContain(rule);
  });

  it('accepts the later enemy traits without warnings', () => {
    const result = broken((d) => (d.enemies.items[1].traits.disguise = { kind: 'cloud', revealRangeM: 100 }));
    expect(result).toEqual({ errors: [], warnings: [] });
  });

  it.each([
    ['V-03', (d: Draft) => (d.strikers.items.find((i: Draft) => i.requiresMissionId).requiresMissionId = 'nobody')],
    ['V-03', (d: Draft) => (d.missions.items[0].waves[0].spawns[0].enemyId = 'nobody')],
    ['V-03', (d: Draft) => (d.missions.items[1].prerequisiteMissionId = 'nobody')],
    ['V-03', (d: Draft) => (d.missions.items[2].objective.targetEnemyId = 'nobody')],
    ['V-04', (d: Draft) => (d.missions.items[0].bgmId = 'ui.confirm')],
    ['V-05', (d: Draft) => (d.missions.items[0].prerequisiteMissionId = d.missions.items[2].id)],
    ['V-13', (d: Draft) => (d.missions.items[0].rankTimeSec.a = d.missions.items[0].rankTimeSec.s)],
    ['V-13', (d: Draft) => (d.missions.items[1].convoy = null)],
    ['V-13', (d: Draft) => (d.missions.items[1].convoy.minSurvivors = 4)],
    ['V-13', (d: Draft) => (d.missions.items[2].waves[2].spawns[0].count = 2)],
    ['V-13', (d: Draft) => (d.missions.items[0].waves[0].trigger = 'previous_wave_cleared')],
    ['V-13', (d: Draft) => (d.missions.items[0].resupplyZone.centerM = [0, 400, 3500])],
  ])('%s mission defect is reported', (rule, mutate) => {
    expect(rules(mutate)).toContain(rule);
  });

  it('V-05: two strikers that require each other are a cycle', () => {
    // Strictly lower prerequisite tiers make a tier error unavoidable too, so match the message.
    const result = broken((d) => (d.strikers.items[0].prerequisiteStrikerIds = [d.strikers.items[1].id]));
    expect(result.errors.filter((e) => e.rule === 'V-05').map((e) => e.message)).toContain('prerequisite cycle');
  });

  it('lists every error when files lack items or cannot be parsed', () => {
    const files = loadFiles(root);
    const draft = structuredClone(files.raw) as Draft;
    delete draft.characters.items;
    draft.strikers = {};
    draft.weapons = null;
    const result = runValidation(
      {
        raw: draft,
        schemas: { ...files.schemas, upgrades: null as unknown as object },
        parseErrors: [
          { file: 'data/weapons.json', path: '/', rule: 'V-01', message: 'cannot parse' },
          { file: 'schemas/upgrades.schema.json', path: '/', rule: 'V-01', message: 'cannot parse' },
        ],
      },
      readSources(root),
      REQUIRED_ASSETS,
    );
    expect(result.errors.map((e) => e.file).sort()).toEqual([
      'characters.json',
      'data/weapons.json',
      'schemas/upgrades.schema.json',
      'strikers.json',
      'strikers.json',
    ]);
  });

  it('formats every error at once', () => {
    expect(broken((d) => {
      d.characters.items[0].hpMax = 1;
      d.strikers.items[0].massKg = 1;
    }).errors).toHaveLength(2);
  });

  it('V-14: cycles and layer violations', () => {
    const rule = (sources: Record<string, string>) => checkImports(sources).map((e) => e.message).join('; ');
    expect(rule({ 'core/a.ts': "import './b';", 'core/b.ts': "import './a';" })).toContain('cycle');
    expect(rule({ 'core/a.ts': "import x from '../stats/b';", 'stats/b.ts': '' })).toContain('higher layer');
    expect(rule({ 'flight/a.ts': "import x from '../combat/b';", 'combat/b.ts': '' })).toContain('L3');
  });

  it('V-15: an id in source', () => {
    expect(checkHardcodedIds({ 'app/x.ts': "const id = 'mg42';" }, rawData).map((e) => e.rule)).toEqual(['V-15']);
  });

  it('the source tree satisfies V-14 and V-15', () => {
    const sources = readSources(root);
    expect(checkImports(sources)).toEqual([]);
    expect(checkHardcodedIds(sources, rawData)).toEqual([]);
  });
});

describe('boundary values (05 §5.2)', () => {
  /** Walks instance and schema together, yielding every numeric field with bounds. */
  function* numericFields(value: Draft, schema: Draft, root_: Draft, path: (string | number)[]): Generator<[(string | number)[], number]> {
    if (!schema) return;
    if (schema.$ref) return yield* numericFields(value, root_.$defs[schema.$ref.split('/').pop()], root_, path);
    for (const branch of schema.oneOf ?? []) {
      if (branch.type !== 'null' && value !== null) yield* numericFields(value, branch, root_, path);
    }
    // Conditional branches narrow the property schemas that apply to this instance.
    const properties: Draft = { ...schema.properties };
    for (const rule of schema.allOf ?? []) {
      const conditions = Object.entries<Draft>(rule.if?.properties ?? {});
      const branch = conditions.every(([k, c]) => value[k] === c.const) ? rule.then : rule.else;
      for (const [k, narrowed] of Object.entries<Draft>(branch?.properties ?? {})) {
        properties[k] = 'const' in narrowed ? {} : { ...properties[k], ...narrowed };
      }
    }
    if (Array.isArray(value)) {
      for (const [i, v] of value.entries()) yield* numericFields(v, schema.items, root_, [...path, i]);
    } else if (value !== null && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) yield* numericFields(v, properties[k], root_, [...path, k]);
    } else if (typeof value === 'number') {
      for (const bound of [schema.minimum, schema.maximum]) if (bound !== undefined) yield [path, bound];
    }
  }

  const MIN_BOUND_CHECKS: Record<DataName, number> = {
    version: 0,
    tuning: 232,
    characters: 84,
    strikers: 240,
    weapons: 242,
    ammo_types: 30,
    upgrades: 326,
    enemies: 500,
    enemy_attacks: 120,
    missions: 100,
    assets: 204,
    visuals: 333,
  };

  it.each(DATA_NAMES)('%s: every numeric field accepts its minimum and maximum', (name) => {
    const data = rawData[name] as Draft;
    const schema = schemas[name] as Draft;
    const fields = [...numericFields(data, schema, schema, [])];
    // Guards against the walker silently visiting nothing.
    expect(fields.length).toBeGreaterThanOrEqual(MIN_BOUND_CHECKS[name]);
    for (const [path, bound] of fields) {
      const draft = structuredClone(data);
      let node = draft;
      for (const key of path.slice(0, -1)) node = node[key];
      node[path[path.length - 1]!] = bound;
      expect(checkSchema(name, draft, schema), `${path.join('/')} = ${bound}`).toEqual([]);
    }
  });
});
