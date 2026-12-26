/** Layout of the hangar trees. Pure: positions are grid cells derived from data fields, never from ids. */
import type { Cost, SaveData, SavedLoadout, Slot, StrikerCategory } from '../core/types';
import type { Registry } from '../data/registry';
import { isOwned } from './rules';
import { missingRequirements, type UnlockKind } from './transactions';

export interface TreeNode { id: string; col: number; row: number }
export interface TreeLayout {
  nodes: TreeNode[];
  /** Prerequisite to dependant. */
  edges: { from: string; to: string }[];
  /** Header spans, in grid columns and rows. */
  columns: { key: string; start: number; span: number }[];
  tiers: { tier: number; start: number; span: number }[];
}

export interface LineageItem { id: string; tier: number; requires: readonly string[] }

/** One column per development line, one row per tier. A branch opens a column of its own. */
export function lineageLayout(items: readonly LineageItem[]): TreeLayout {
  const byId = new Map(items.map((i) => [i.id, i]));
  const sorted = [...items].sort((a, b) => a.tier - b.tier);
  const tierList = [...new Set(sorted.map((i) => i.tier))];
  const edges = sorted.flatMap((i) => i.requires.filter((r) => byId.has(r)).map((from) => ({ from, to: i.id })));
  const nodes = new Map<string, TreeNode>();
  let lanes = 0;
  const place = (item: LineageItem, col: number) => {
    nodes.set(item.id, { id: item.id, col, row: tierList.indexOf(item.tier) });
    let first = true;
    for (const child of sorted.filter((c) => c.requires.includes(item.id))) {
      if (nodes.has(child.id)) continue;
      place(child, first ? col : lanes++);
      first = false;
    }
  };
  for (const item of sorted) {
    if (!nodes.has(item.id) && !item.requires.some((r) => byId.has(r))) place(item, lanes++);
  }
  return {
    nodes: items.map((i) => nodes.get(i.id)!),
    edges,
    columns: [],
    tiers: tierList.map((tier, row) => ({ tier, start: row, span: 1 })),
  };
}

export interface GroupedItem { id: string; group: string; tier: number }

/** One column per group, one band of rows per tier; items sharing a cell stack downwards. */
export function groupedLayout(items: readonly GroupedItem[]): TreeLayout {
  const groups = [...new Set(items.map((i) => i.group))];
  const nodes: TreeNode[] = [];
  const tiers: TreeLayout['tiers'] = [];
  let start = 0;
  for (const tier of [...new Set(items.map((i) => i.tier))].sort((a, b) => a - b)) {
    let span = 0;
    groups.forEach((group, col) => {
      const cell = items.filter((i) => i.tier === tier && i.group === group);
      cell.forEach((i, at) => nodes.push({ id: i.id, col, row: start + at }));
      span = Math.max(span, cell.length);
    });
    tiers.push({ tier, start, span });
    start += span;
  }
  return { nodes, edges: [], columns: groups.map((key, i) => ({ key, start: i, span: 1 })), tiers };
}

/** Lineages of several groups side by side on shared tier rows, one header span per group. */
export function forestLayout(items: readonly (LineageItem & { group: string })[]): TreeLayout {
  const tierList = [...new Set(items.map((i) => i.tier))].sort((a, b) => a - b);
  const ids = new Set(items.map((i) => i.id));
  const nodes = new Map<string, TreeNode>();
  const columns: TreeLayout['columns'] = [];
  let start = 0;
  for (const key of new Set(items.map((i) => i.group))) {
    const group = items.filter((i) => i.group === key);
    let span = 0;
    for (const node of lineageLayout(group).nodes) {
      const row = tierList.indexOf(group.find((i) => i.id === node.id)!.tier);
      nodes.set(node.id, { id: node.id, col: start + node.col, row });
      span = Math.max(span, node.col + 1);
    }
    columns.push({ key, start, span });
    start += span;
  }
  return {
    nodes: items.map((i) => nodes.get(i.id)!),
    // Every prerequisite is linked, including one from another group.
    edges: items.flatMap((i) => i.requires.filter((r) => ids.has(r)).map((from) => ({ from, to: i.id }))),
    columns,
    tiers: tierList.map((tier, row) => ({ tier, start: row, span: 1 })),
  };
}

const lineage = (s: Registry['strikers'][number]) => ({
  id: s.id,
  group: s.nationality,
  tier: s.tier,
  requires: s.prerequisiteStrikerIds,
});

export const strikerTree = (registry: Registry, nation: string): TreeLayout =>
  lineageLayout(registry.strikers.filter((s) => s.nationality === nation).map(lineage));

/** Every striker, for the loadout page. */
export const strikerForest = (registry: Registry): TreeLayout => forestLayout(registry.strikers.map(lineage));

/** Columns of a nation's technology tree, left to right. */
export const STRIKER_GROUPS = [
  ['carrier', ['carrier']],
  ['land', ['land_single']],
  ['heavy', ['land_twin', 'night']],
  ['jet', ['jet', 'rocket']],
  ['water', ['seaplane_fighter', 'flying_boat', 'recon_sea']],
  ['recon', ['recon_land', 'recon_carrier', 'liaison']],
] as const satisfies readonly (readonly [string, readonly StrikerCategory[]])[];

export type StrikerGroup = (typeof STRIKER_GROUPS)[number][0];

const groupIndex = (category: StrikerCategory) =>
  STRIKER_GROUPS.findIndex(([, list]) => (list as readonly StrikerCategory[]).includes(category));

/** One nation: a column per category group, a band of rows per tier (older first), prerequisites linked. */
export function strikerCategoryTree(registry: Registry, nation: string): TreeLayout {
  const items = registry.strikers
    .filter((s) => s.nationality === nation)
    .sort((a, b) => groupIndex(a.category) - groupIndex(b.category) || a.year - b.year);
  const layout = groupedLayout(items.map((s) => ({ id: s.id, group: STRIKER_GROUPS[groupIndex(s.category)]![0], tier: s.tier })));
  const ids = new Set(items.map((s) => s.id));
  return {
    ...layout,
    edges: items.flatMap((s) => s.prerequisiteStrikerIds.filter((p) => ids.has(p)).map((from) => ({ from, to: s.id }))),
  };
}

/** The "carry nothing" choice of the secondary slot. */
export const NO_WEAPON = 'none';

/** One column per weapon kind; a slot narrows the list, and the secondary slot can stay empty. */
export function weaponTree(registry: Registry, slot?: Slot): TreeLayout {
  const items = registry.weapons
    .filter((w) => !slot || w.slots.includes(slot))
    .map((w) => ({ id: w.id, group: w.kind as string, tier: w.tier ?? 1 }));
  if (slot === 'secondary') {
    items.unshift({ id: NO_WEAPON, group: NO_WEAPON, tier: Math.min(1, ...items.map((i) => i.tier)) });
  }
  return groupedLayout(items);
}

/** The equipped weapons as roots, with their ammunition and the dual-wield switch as branches. */
export function optionTree(registry: Registry, loadout: SavedLoadout): TreeLayout {
  const branch = (slot: Slot, weaponId: string | null, extra: string[]): LineageItem[] => {
    const ranged = weaponId ? registry.weapon(weaponId).ranged : null;
    if (!ranged) return [];
    const leaves = [...ranged.ammoTypes.map((a) => `${slot}ammo:${a}`), ...extra];
    return [{ id: slot, tier: 1, requires: [] }, ...leaves.map((id) => ({ id, tier: 2, requires: [slot] }))];
  };
  return lineageLayout([
    ...branch('main', loadout.mainWeaponId, ['dual']),
    ...branch('secondary', loadout.secondaryWeaponId, []),
  ]);
}

export const moduleId = (upgradeId: string, level: number) => `${upgradeId}:${level}`;

/** One column per upgrade, level I at the bottom and each level linked to the one under it. */
export function moduleTree(upgrades: readonly { id: string; maxLevel: number }[]): TreeLayout {
  const top = Math.max(0, ...upgrades.map((u) => u.maxLevel));
  const nodes: TreeNode[] = [];
  const edges: TreeLayout['edges'] = [];
  upgrades.forEach((u, col) => {
    for (let level = 1; level <= u.maxLevel; level++) {
      nodes.push({ id: moduleId(u.id, level), col, row: top - level });
      if (level > 1) edges.push({ from: moduleId(u.id, level - 1), to: moduleId(u.id, level) });
    }
  });
  return {
    nodes,
    edges,
    columns: upgrades.map((u, i) => ({ key: u.id, start: i, span: 1 })),
    tiers: Array.from({ length: top }, (_, row) => ({ tier: top - row, start: row, span: 1 })),
  };
}

export type NodeStatus = 'equipped' | 'owned' | 'researchable' | 'poor' | 'prereq' | 'mission';

export const affordable = (save: SaveData, cost: Cost) =>
  save.resources.supplyPoints >= cost.supplyPoints && save.resources.coreSalvage >= cost.coreSalvage;

/** Display state of a researchable item; refusals follow `unlock`. */
export function researchStatus(registry: Registry, save: SaveData, kind: UnlockKind, id: string): NodeStatus {
  const loadout = save.loadouts[save.activeCharacterId]!;
  if ([loadout.strikerId, loadout.mainWeaponId, loadout.secondaryWeaponId].includes(id)) return 'equipped';
  if (isOwned(registry, save, save.activeCharacterId, kind, id)) return 'owned';
  if (kind === 'striker') {
    const missing = missingRequirements(registry, save, id);
    if (missing.strikerIds.length > 0) return 'prereq';
    if (missing.missionId !== null) return 'mission';
  }
  const item = kind === 'striker' ? registry.striker(id) : registry.weapon(id);
  return affordable(save, item.unlockCost) ? 'researchable' : 'poor';
}

/** The first wanted page that exists, else the first page: a nation may have no strikers. */
export const researchPage = (pages: readonly string[], ...wanted: (string | null)[]): string =>
  wanted.find((w): w is string => w !== null && pages.includes(w)) ?? pages[0]!;

export type LoadoutPage = 'striker' | 'main' | 'secondary';

/** Where the loadout tab shows an owned item: the slot holding it, else the slot it can fill. */
export function loadoutPageOf(registry: Registry, loadout: SavedLoadout, kind: UnlockKind, id: string): LoadoutPage {
  if (kind === 'striker') return 'striker';
  if (loadout.mainWeaponId === id) return 'main';
  if (loadout.secondaryWeaponId === id) return 'secondary';
  return registry.weapon(id).slots.includes('main') ? 'main' : 'secondary';
}

export type TreeDirection = 'up' | 'down' | 'left' | 'right';

/** Focus step inside a tree: linked nodes first, then the nearest node that way; null leaves the tree. */
export function treeStep(layout: TreeLayout, from: string, direction: TreeDirection): string | null {
  const here = layout.nodes.find((n) => n.id === from);
  if (!here) return null;
  const vertical = direction === 'up' || direction === 'down';
  const sign = direction === 'up' || direction === 'left' ? -1 : 1;
  const along = (n: TreeNode) => sign * (vertical ? n.row - here.row : n.col - here.col);
  const across = (n: TreeNode) => Math.abs(vertical ? n.col - here.col : n.row - here.row);
  const ahead = layout.nodes.filter((n) => along(n) > 0);
  const linked = new Set(
    layout.edges.flatMap((e) => (e.from === from ? [e.to] : e.to === from ? [e.from] : [])),
  );
  // Vertically: the nearest row among linked nodes and the same column. Sideways: the next column, closest row.
  let pool = vertical ? ahead.filter((n) => n.col === here.col || linked.has(n.id)) : ahead;
  if (pool.length === 0) pool = ahead;
  const best = [...pool].sort((a, b) => along(a) - along(b) || across(a) - across(b))[0];
  return best?.id ?? null;
}
