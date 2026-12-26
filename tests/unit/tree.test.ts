import { describe, expect, it } from 'vitest';
import {
  forestLayout,
  loadoutPageOf,
  researchPage,
  moduleTree,
  optionTree,
  STRIKER_GROUPS,
  strikerCategoryTree,
  strikerForest,
  strikerTree,
  treeStep,
  weaponTree,
  type TreeLayout,
} from '../../src/hangar/tree';
import { edgePath } from '../../src/ui/screens/treeView';
import { registry } from './helpers';

const cells = (t: TreeLayout) => new Set(t.nodes.map((n) => `${n.col},${n.row}`));
const nations = [...new Set(registry.strikers.map((s) => s.nationality))];
const trees = (): TreeLayout[] => [
  ...nations.map((n) => strikerTree(registry, n)),
  ...nations.map((n) => strikerCategoryTree(registry, n)),
  strikerForest(registry),
  weaponTree(registry),
  weaponTree(registry, 'main'),
  weaponTree(registry, 'secondary'),
  moduleTree(registry.upgrades.filter((u) => u.target === 'striker')),
];

describe('hangar tree layout', () => {
  it('never puts two nodes in one cell', () => {
    for (const t of trees()) expect(cells(t).size).toBe(t.nodes.length);
  });

  it('shows every striker and weapon once', () => {
    const ids = (t: TreeLayout[]) => t.flatMap((x) => x.nodes.map((n) => n.id)).sort();
    expect(ids(nations.map((n) => strikerTree(registry, n)))).toEqual(registry.strikers.map((s) => s.id).sort());
    expect(ids([weaponTree(registry)])).toEqual(registry.weapons.map((w) => w.id).sort());
    expect(ids([strikerForest(registry)])).toEqual(registry.strikers.map((s) => s.id).sort());
    const inSlot = (slot: 'main' | 'secondary') => registry.weapons.filter((w) => w.slots.includes(slot)).map((w) => w.id);
    expect(ids([weaponTree(registry, 'main')])).toEqual(inSlot('main').sort());
    expect(ids([weaponTree(registry, 'secondary')])).toEqual([...inSlot('secondary'), 'none'].sort());
  });

  it('links every prerequisite, lower tier above', () => {
    const edges = nations.flatMap((n) => {
      const t = strikerTree(registry, n);
      const row = (id: string) => t.nodes.find((x) => x.id === id)!.row;
      for (const e of t.edges) expect(row(e.from)).toBeLessThan(row(e.to));
      return t.edges.map((e) => `${e.from}>${e.to}`);
    });
    const wanted = registry.strikers.flatMap((s) => s.prerequisiteStrikerIds.map((p) => `${p}>${s.id}`));
    expect(edges.sort()).toEqual(wanted.sort());
  });

  it('chains module levels upwards', () => {
    const t = moduleTree([{ id: 'a', maxLevel: 3 }, { id: 'b', maxLevel: 2 }]);
    expect(t.nodes.find((n) => n.id === 'a:1')).toEqual({ id: 'a:1', col: 0, row: 2 });
    expect(t.edges).toContainEqual({ from: 'a:2', to: 'a:3' });
    expect(t.edges).toHaveLength(3);
    expect(cells(t).size).toBe(5);
  });
});

describe('category technology tree', () => {
  it('groups every striker of a nation once, by tier, with its prerequisite links', () => {
    for (const nation of nations) {
      const t = strikerCategoryTree(registry, nation);
      const own = registry.strikers.filter((s) => s.nationality === nation);
      expect(t.nodes.map((n) => n.id).sort()).toEqual(own.map((s) => s.id).sort());
      expect(cells(t).size).toBe(own.length);
      for (const s of own) {
        const node = t.nodes.find((n) => n.id === s.id)!;
        const key = t.columns[node.col]!.key;
        expect(STRIKER_GROUPS.find(([g]) => g === key)![1]).toContain(s.category);
        const band = t.tiers.find((x) => x.tier === s.tier)!;
        expect(node.row).toBeGreaterThanOrEqual(band.start);
        expect(node.row).toBeLessThan(band.start + band.span);
      }
      expect(t.edges).toHaveLength(own.reduce((sum, s) => sum + s.prerequisiteStrikerIds.length, 0));
    }
  });
});

describe('tree connectors', () => {
  const cell = { width: 152, height: 80 };
  const [stepX, stepY] = [cell.width + 16, cell.height + 16];

  it('never run through a card', () => {
    for (const nation of nations) {
      const t = strikerCategoryTree(registry, nation);
      const node = (id: string) => t.nodes.find((n) => n.id === id)!;
      for (const e of t.edges) {
        const steps = [...edgePath(node(e.from), node(e.to), cell).matchAll(/([MVH])([\d.]+)(?: ([\d.]+))?/g)];
        let [x, y] = [Number(steps[0]![2]), Number(steps[0]![3])];
        for (const [, command, value] of steps.slice(1)) {
          const [nx, ny] = command === 'H' ? [Number(value), y] : [x, Number(value)];
          for (const n of t.nodes) {
            const left = n.col * stepX + 8;
            const top = n.row * stepY + 8;
            const hit =
              Math.max(x, nx) > left &&
              Math.min(x, nx) < left + cell.width &&
              Math.max(y, ny) > top &&
              Math.min(y, ny) < top + cell.height;
            expect(hit, `${e.from}>${e.to} crosses ${n.id}`).toBe(false);
          }
          [x, y] = [nx, ny];
        }
      }
    }
  });
});

describe('layout of a much larger data set', () => {
  // Eight nations of 40 items: several roots, branching every few steps, tiers 1 to 8.
  const items = Array.from({ length: 8 }, (_, g) =>
    Array.from({ length: 40 }, (_, i) => ({
      id: `g${g}_${i}`,
      group: `g${g}`,
      tier: 1 + Math.floor(i / 5),
      requires: i < 5 || i % 17 === 0 ? [] : [`g${g}_${Math.max(0, i - (i % 3 === 0 ? 7 : 5))}`],
    })),
  ).flat();
  const forest = forestLayout(items);

  it('places every item once without overlap and links every prerequisite', () => {
    expect(forest.nodes.map((n) => n.id)).toEqual(items.map((i) => i.id));
    expect(cells(forest).size).toBe(items.length);
    expect(forest.edges).toHaveLength(items.reduce((sum, i) => sum + i.requires.length, 0));
  });

  it('keeps every group inside its own header span', () => {
    let next = 0;
    for (const column of forest.columns) {
      expect(column.start).toBe(next);
      next += column.span;
      for (const n of forest.nodes.filter((x) => x.id.startsWith(`${column.key}_`))) {
        expect(n.col).toBeGreaterThanOrEqual(column.start);
        expect(n.col).toBeLessThan(next);
      }
    }
  });

  it('never runs a link through another card', () => {
    const node = new Map(forest.nodes.map((n) => [n.id, n]));
    const taken = cells(forest);
    for (const e of forest.edges) {
      const [from, to] = [node.get(e.from)!, node.get(e.to)!];
      for (let row = from.row + 1; row < to.row; row++) expect(taken.has(`${to.col},${row}`)).toBe(false);
    }
  });

  it('stacks dozens of items per column in a grouped tree', () => {
    const grouped = weaponTree({
      weapons: items.map((i) => ({ id: i.id, kind: i.group, tier: i.tier, slots: ['main'] })),
    } as unknown as typeof registry);
    expect(cells(grouped).size).toBe(items.length);
    expect(grouped.columns).toHaveLength(8);
  });
});

describe('weapon options', () => {
  it('branches ammunition and dual wield off the equipped weapons', () => {
    const loadout = registry.character('miyafuji_yoshika').defaultLoadout;
    const t = optionTree(registry, { ...loadout, mainAmmoType: 'ball', secondaryAmmoType: null });
    expect(t.edges.map((e) => `${e.from}>${e.to}`)).toContain('main>dual');
    expect(t.nodes.filter((n) => n.row === 1)).toHaveLength(t.edges.length);
    expect(cells(t).size).toBe(t.nodes.length);
  });
});

describe('page choice', () => {
  it('falls back to the first page when the nation has no strikers', () => {
    const pages = [...nations.filter((n) => n !== 'suomus'), 'weapons'];
    expect(pages).not.toContain('suomus');
    expect(researchPage(pages, null, 'suomus')).toBe(pages[0]);
    expect(researchPage(pages, null, 'karlsland')).toBe('karlsland');
    expect(researchPage(pages, 'weapons', 'fuso')).toBe('weapons');
  });

  it('sends an owned weapon to the slot that holds it', () => {
    const base = registry.character('miyafuji_yoshika').defaultLoadout;
    const loadout = { ...base, secondaryWeaponId: 'mg42', mainAmmoType: 'ball' as const, secondaryAmmoType: 'ball' as const };
    expect(loadoutPageOf(registry, loadout, 'weapon', 'mg42')).toBe('secondary');
    expect(loadoutPageOf(registry, loadout, 'weapon', loadout.mainWeaponId)).toBe('main');
    expect(loadoutPageOf(registry, loadout, 'weapon', 'fuso_gunto')).toBe('secondary');
    expect(loadoutPageOf(registry, loadout, 'striker', loadout.strikerId)).toBe('striker');
  });
});

describe('focus steps in a tree', () => {
  const tree = strikerTree(registry, 'karlsland');

  it('follows links down and back up', () => {
    expect(treeStep(tree, 'bf109g2', 'down')).toBe('bf109g6');
    expect(treeStep(tree, 'bf109g6', 'up')).toBe('bf109g2');
    expect(treeStep(tree, 'bf109g6', 'down')).toBe('bf109k4');
  });

  it('moves sideways between branches and leaves at the edge', () => {
    expect(treeStep(tree, 'bf109k4', 'right')).toBe('fw190d9');
    expect(treeStep(tree, 'fw190d9', 'left')).toBe('bf109k4');
    expect(treeStep(tree, 'bf109g2', 'up')).toBeNull();
    expect(treeStep(tree, 'bf109g2', 'left')).toBeNull();
  });

  it('reaches every node from the first one', () => {
    for (const t of trees()) {
      const seen = new Set([t.nodes[0]!.id]);
      for (const id of seen) {
        for (const d of ['up', 'down', 'left', 'right'] as const) {
          const next = treeStep(t, id, d);
          if (next) seen.add(next);
        }
      }
      expect(seen.size).toBe(t.nodes.length);
    }
  });
});
