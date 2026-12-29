import fixture from '../fixtures/characters.fixture.json';
import goldenStrikers from '../fixtures/strikers.golden.json';
import goldenWeapons from '../fixtures/weapons.golden.json';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import type { MagicPort } from '../../src/core/ports';
import { emptyInput, type CharacterData, type InputSnapshot, type Loadout } from '../../src/core/types';
import { rawData } from '../../src/data/bundled';
import { createRegistry } from '../../src/data/registry';
import type { RawData } from '../../src/data/schemaCheck';
import { deriveStats } from '../../src/stats/formulas';

export const registry = createRegistry(rawData);
export const fixtureCharacter = fixture.items[0] as unknown as CharacterData;

/** Registry including the test-only strength character. */
export const testRegistry = createRegistry({
  ...structuredClone(rawData),
  // The golden tables of 02 and 05 were worked out from these striker numbers; the shipped ones were retuned.
  strikers: {
    ...(rawData.strikers as object),
    items: (rawData.strikers as { items: { id: string }[] }).items.map((s) => ({
      ...s,
      ...(goldenStrikers as Record<string, object>)[s.id],
    })),
  },
  // Likewise for the MG42 of the golden tables, whose shipped figures were raised (03 §3.6).
  weapons: {
    ...(rawData.weapons as object),
    items: (rawData.weapons as { items: { id: string; ranged: object | null }[] }).items.map((w) => ({
      ...w,
      ranged: w.ranged && { ...w.ranged, ...(goldenWeapons as Record<string, object>)[w.id] },
    })),
  },
  // The shipped game has infinite spare magazines; the finite magazine rules of 02 §2.9 are tested here.
  tuning: {
    ...(rawData.tuning as { combat: object }),
    combat: { ...(rawData.tuning as { combat: object }).combat, infiniteReserve: false },
  },
  characters: {
    schemaVersion: 1,
    // The golden shield figures of 02 use the plain multiplier; the trait is tested in unlocks.test.ts.
    items: [
      ...(rawData.characters as { items: { id: string; tags: string[] }[] }).items.map((c) => ({
        ...c,
        shieldMpMul: 1,
        // The golden dual wield cases of 02 are flown by Yoshika, who may not do so in the shipped game.
        tags: c.id === 'miyafuji_yoshika' ? [...c.tags, 'weapon.dual'] : c.tags,
      })),
      fixtureCharacter,
    ],
  },
} as RawData);

export interface Case {
  character: string;
  striker: string;
  main: string;
  dual?: boolean;
  secondary?: string;
}

export const CASES: Record<string, Case> = {
  'TC-A': { character: 'miyafuji_yoshika', striker: 'a6m3a_zero22ko', main: 'type99_2_2_kai' },
  'TC-B': { character: 'miyafuji_yoshika', striker: 'j7w1_shinden', main: 'type99_2_2_kai' },
  'TC-C': { character: 'sakamoto_mio', striker: 'j7w1_shinden', main: 'type99_2_2_kai', secondary: 'reppumaru' },
  'TC-D': { character: 'lynette_bishop', striker: 'spitfire_mk9', main: 'boys_at_rifle' },
  'TC-E': { character: 'lynette_bishop', striker: 'spitfire_mk22', main: 'boys_at_rifle' },
  'TC-F': { character: 'miyafuji_yoshika', striker: 'fw190d9', main: 'mg42', dual: true },
  'TC-G': { character: 'fixture_strength_dual', striker: 'fw190d9', main: 'mg42' },
  'TC-H': { character: 'fixture_strength_dual', striker: 'fw190d9', main: 'mg42', dual: true },
  'TC-I': { character: 'miyafuji_yoshika', striker: 'a6m3a_zero22ko', main: 'mg151_20', dual: true },
  'TC-J': { character: 'lynette_bishop', striker: 'spitfire_mk9', main: 'lahti_l39' },
};

/** Extra loadouts that are not part of the golden tables. */
const EXTRA: Record<string, Case> = {
  'TC-A2': { ...CASES['TC-A']!, secondary: 'type99_2_2_kai' },
};

export const derive = (c: Case, strikerLevels: Record<string, number> = {}) =>
  deriveStats({
    tuning: testRegistry.tuning,
    character: testRegistry.character(c.character),
    striker: testRegistry.striker(c.striker),
    main: testRegistry.weapon(c.main),
    dualWield: c.dual ?? false,
    secondary: c.secondary ? testRegistry.weapon(c.secondary) : null,
    upgrades: testRegistry.upgrades,
    strikerLevels,
  });

export function sim(name = 'TC-A', magic?: MagicPort) {
  const c = CASES[name] ?? EXTRA[name]!;
  const loadout: Loadout = {
    strikerId: c.striker,
    mainWeaponId: c.main,
    dualWield: c.dual ?? false,
    secondaryWeaponId: c.secondary ?? null,
  };
  const bus = new EventBus();
  const simulation = createSimulation(testRegistry, { characterId: c.character, loadout }, bus, { magic });
  return { ...simulation, bus };
}

export const input = (patch: Partial<InputSnapshot> = {}): InputSnapshot => ({ ...emptyInput(), ...patch });
export const forward = { x: 0, y: 0, z: -1 };
