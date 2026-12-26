import fixture from '../fixtures/characters.fixture.json';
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
  characters: {
    schemaVersion: 1,
    // The golden shield figures of 02 use the plain multiplier; the trait is tested in unlocks.test.ts.
    items: [
      ...(rawData.characters as { items: Record<string, unknown>[] }).items.map((c) => ({ ...c, shieldMpMul: 1 })),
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
