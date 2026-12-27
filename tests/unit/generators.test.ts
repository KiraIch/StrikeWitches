/** data/ is what tools/ writes: re-running the generators must change nothing, and gates must follow the tree. */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { registry } from './helpers';

const root = fileURLToPath(new URL('../../', import.meta.url));

describe('striker generators', () => {
  it('reproduce the checked-in data', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-gen-'));
    try {
      for (const part of ['data', 'docs', 'tools']) cpSync(join(root, part), join(dir, part), { recursive: true });
      for (const tool of ['gen-strikers', 'gen-variants']) execFileSync(process.execPath, [join(dir, 'tools', `${tool}.mjs`)]);
      const load = (base: string, file: string): unknown => JSON.parse(readFileSync(join(base, 'data', file), 'utf8'));
      expect(load(dir, 'strikers.json')).toEqual(load(root, 'strikers.json'));
      // The order of looks and assets is free; they are found by id.
      const byId = <T>(list: T[], key: (x: T) => string) => Object.fromEntries(list.map((x) => [key(x), x]));
      const looks = (base: string) => {
        const { strikers, ...rest } = load(base, 'visuals.json') as { strikers: { assetId: string }[] };
        return { ...rest, strikers: byId(strikers, (x) => x.assetId) };
      };
      const assets = (base: string) => byId((load(base, 'assets.json') as { items: { id: string }[] }).items, (x) => x.id);
      expect(looks(dir)).toEqual(looks(root));
      expect(assets(dir)).toEqual(assets(root));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('research gates', () => {
  it('never open an airframe before its prerequisite', () => {
    const mission = (id: string | null) => (id ? Number(id.slice('mission_'.length)) : 0);
    const early = registry.strikers.flatMap((s) =>
      s.prerequisiteStrikerIds
        .filter((id) => mission(s.requiresMissionId) < mission(registry.striker(id).requiresMissionId))
        .map((id) => `${s.id} < ${id}`),
    );
    // The P-80 is left open on purpose (gen-variants): its P-51H prerequisite already carries the gate.
    expect(early).toEqual(['p80_jet < p51h']);
  });
});
