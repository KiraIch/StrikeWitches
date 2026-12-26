/** V-14 (layering and cycles) and V-15 (no data ids in source code). */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import type { Issue, RawData } from '../../src/data/schemaCheck';

/** 01 §1.4 */
const LAYERS: Record<string, number> = {
  core: 0, data: 1, input: 1, stats: 2, flight: 3, magic: 3, ability: 3, combat: 3, enemy: 3, mission: 3,
  hangar: 4, save: 4, app: 4, render: 5, vfx: 5, audio: 5, ui: 5, assets: 5,
};

/** Path relative to src/ -> file text. */
export type Sources = Record<string, string>;

export function readSources(root: string): Sources {
  const base = join(root, 'src');
  const out: Sources = {};
  const walk = (dir: string) => {
    for (const name of readdirSync(join(base, dir))) {
      const path = posix.join(dir, name);
      if (statSync(join(base, path)).isDirectory()) walk(path);
      else if (path.endsWith('.ts') && !path.endsWith('.test.ts')) out[path] = readFileSync(join(base, path), 'utf8');
    }
  };
  walk('');
  return out;
}

const moduleOf = (path: string): string => (path.includes('/') ? path.split('/')[0]! : '');

function importsOf(path: string, text: string, sources: Sources): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(?:from\s+|import\s*\(?\s*)['"](\.[^'"]+)['"]/g)) {
    const target = posix.normalize(posix.join(dirname(path), match[1]!));
    const file = [`${target}.ts`, `${target}/index.ts`].find((f) => f in sources);
    if (file) found.push(file);
  }
  return found;
}

export function checkImports(sources: Sources): Issue[] {
  const issues: Issue[] = [];
  const fail = (file: string, message: string) =>
    issues.push({ file: `src/${file}`, path: '/', rule: 'V-14', message });
  const graph = new Map(Object.entries(sources).map(([p, text]) => [p, importsOf(p, text, sources)]));

  for (const [from, targets] of graph) {
    const a = moduleOf(from);
    if (a === '') continue; // main.ts is the composition root
    for (const to of targets) {
      const b = moduleOf(to);
      if (a === b) continue;
      if (b === '' || LAYERS[a] === undefined || LAYERS[b] === undefined) fail(from, `unknown module import ${to}`);
      else if (LAYERS[b] > LAYERS[a]) fail(from, `imports higher layer ${to}`);
      else if (LAYERS[a] === 3 && LAYERS[b] === 3) fail(from, `L3 modules must not import each other (${to})`);
    }
  }

  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (node: string, trail: string[]) => {
    if (state.get(node) === 'done') return;
    if (state.get(node) === 'visiting') {
      fail(node, `import cycle: ${[...trail.slice(trail.indexOf(node)), node].join(' -> ')}`);
      return;
    }
    state.set(node, 'visiting');
    for (const next of graph.get(node) ?? []) visit(next, [...trail, node]);
    state.set(node, 'done');
  };
  for (const node of graph.keys()) visit(node, []);
  return issues;
}

function itemIds(file: unknown): string[] {
  const items = (file as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((i: { id?: unknown } | null) => (typeof i?.id === 'string' ? [i.id] : []));
}

/** ammo_types ids are excluded by the rule itself; every other data id is checked. */
export function checkHardcodedIds(sources: Sources, raw: RawData): Issue[] {
  const ids = (['characters', 'strikers', 'weapons', 'upgrades', 'enemies', 'enemy_attacks', 'missions'] as const).flatMap((name) =>
    // The data may be malformed here; schema errors are reported separately.
    itemIds(raw[name]),
  );
  return Object.entries(sources).flatMap(([path, text]) =>
    ids
      .filter((id) => new RegExp(`(?<![A-Za-z0-9])${id}(?![A-Za-z0-9])`).test(text))
      .map((id) => ({ file: `src/${path}`, path: '/', rule: 'V-15', message: `data id "${id}" in source` })),
  );
}
