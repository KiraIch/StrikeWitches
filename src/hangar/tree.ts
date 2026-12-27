/** Layout of the hangar trees. Pure: positions are grid cells derived from data fields, never from ids. */
import type { Cost, SaveData, SavedLoadout, Slot, StrikerCategory, StrikerData } from '../core/types';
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
  /** Row bands, captioned by `tier`; the category tree bands by year, and `last` ends a band of several years. */
  tiers: { tier: number; start: number; span: number; last?: number }[];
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

/** Units with a place of their own; refits fold under their base (10 §3). */
const baseUnits = (registry: Registry) => registry.strikers.filter((s) => !s.variantOf);

export const strikerTree = (registry: Registry, nation: string): TreeLayout =>
  lineageLayout(baseUnits(registry).filter((s) => s.nationality === nation).map(lineage));

/** Every base striker, for the loadout page. */
export const strikerForest = (registry: Registry): TreeLayout => forestLayout(baseUnits(registry).map(lineage));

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

/** Node id prefixes of the two folder cards under a base unit: its refits, and its leader and squadron units. */
export const FAMILY = 'family:';
export const SQUAD = 'squad:';

/** The two independent side lines of a family. */
export type Branch = 'refit' | 'special';

/** Squadron and ace units are a line of their own beside the development line. */
export const branchOf = (s: StrikerData): Branch =>
  s.variantClass === 'unit' || s.variantClass === 'ace' ? 'special' : 'refit';

/** The base unit a striker folds under; a base is its own family. */
export const familyOf = (registry: Registry, id: string): string => registry.striker(id).variantOf ?? id;

/**
 * The family whose branch a nation's tree shows unfolded: the player's choice, else the one holding the equipped unit.
 * The automatic choice is stored, so equipping another unit does not fold it away.
 */
export function openFamilyOf(
  registry: Registry,
  open: Map<string, string | null>,
  nation: string,
  equippedId: string,
  branch: Branch = 'refit',
): string | null {
  const chosen = open.get(nation);
  if (chosen !== undefined) return chosen;
  const equipped = registry.striker(equippedId);
  if (!equipped.variantOf || equipped.nationality !== nation || branchOf(equipped) !== branch) return null;
  open.set(nation, equipped.variantOf);
  return equipped.variantOf;
}

/** Unfolds the branch holding a variant so its card is on screen; anything else leaves the folders alone. */
export function revealFamily(
  registry: Registry,
  open: Map<string, string | null>,
  id: string,
  branch: Branch = 'refit',
): void {
  const striker = registry.striker(id);
  if (striker.variantOf && branchOf(striker) === branch) open.set(striker.nationality, striker.variantOf);
}

/** Variants of a base unit, refits before special units, each by tier then year, else data order. */
export const variantsOf = (registry: Registry, baseId: string) =>
  registry.strikers
    .filter((s) => s.variantOf === baseId)
    .sort((a, b) => Number(branchOf(a) === 'special') - Number(branchOf(b) === 'special') || a.tier - b.tier || a.year - b.year);

/** Units a pilot gets a bonus from, oldest first. */
export const dedicatedStrikers = (registry: Registry, characterId: string) =>
  registry.strikers
    .filter((s) => s.pilotBonus?.some((b) => b.characterIds.includes(characterId)))
    .sort((a, b) => a.year - b.year || a.tier - b.tier);

export const isFolder = (id: string): boolean => id.startsWith(FAMILY) || id.startsWith(SQUAD);

/** Most lanes a category group may put side by side for units of the same years, besides its squadron lane. */
const MAX_UNIT_LANES = 2;

/**
 * One nation: a column per category group, read oldest first from top to bottom. A year starts on the last row
 * of the years before it, so thin years share a row, and a group puts units of the same years side by side.
 * Leader and squadron units keep a lane of their own beside the first lane of their group. Variants stay behind
 * two folder cards; `openId` and `openSquadId` name the one base whose refits, or special units, are shown.
 */
export function strikerCategoryTree(
  registry: Registry,
  nation: string,
  openId: string | null = null,
  openSquadId: string | null = null,
): TreeLayout {
  const bases = baseUnits(registry)
    .filter((s) => s.nationality === nation)
    .sort((a, b) => groupIndex(a.category) - groupIndex(b.category) || a.year - b.year || a.tier - b.tier);
  const families = bases.map((base): Family => {
    const variants = variantsOf(registry, base.id);
    return {
      base,
      group: groupIndex(base.category),
      refits: variants.filter((v) => branchOf(v) === 'refit'),
      squad: variants.filter((v) => branchOf(v) === 'special'),
    };
  });

  let fitted = laneCache.get(registry);
  if (!fitted) laneCache.set(registry, (fitted = new Map()));
  let lanes = fitted.get(nation);
  if (!lanes) fitted.set(nation, (lanes = fitLanes(families)));
  return arrange(families, lanes, openId, openSquadId);
}

interface Family { base: StrikerData; group: number; refits: StrikerData[]; squad: StrikerData[] }

/** Fitted lanes per nation; the data of a registry never changes. */
const laneCache = new WeakMap<Registry, Map<string, ReadonlyMap<number, number>>>();

/** Lanes per group: as many as its busiest year has units, less every lane that does not make the folded tree shorter. */
function fitLanes(families: readonly Family[]): ReadonlyMap<number, number> {
  const lanes = new Map<number, number>();
  for (const { group } of families) {
    const years = families.filter((f) => f.group === group).map((f) => f.base.year);
    lanes.set(group, Math.min(MAX_UNIT_LANES, Math.max(...years.map((y) => years.filter((x) => x === y).length))));
  }
  const height = () => arrange(families, lanes, null, null).tiers.reduce((sum, t) => sum + t.span, 0);
  const shortest = height();
  for (const [group, wanted] of lanes) {
    for (let count = wanted - 1; count > 0; count--) {
      lanes.set(group, count);
      if (height() <= shortest) continue;
      lanes.set(group, count + 1);
      break;
    }
  }
  return lanes;
}

/** Places the cards for the given number of unit lanes per group. */
function arrange(families: readonly Family[], laneCounts: ReadonlyMap<number, number>, openId: string | null, openSquadId: string | null): TreeLayout {
  const ids = new Set(families.map((f) => f.base.id));
  const columns: TreeLayout['columns'] = [];
  /** Per group: the lanes a unit may take. One with a squadron folder needs the first, beside the squadron lane. */
  const unitLanes = new Map<number, number[]>();
  let lanes = 0;
  for (const [group, count] of laneCounts) {
    const squadLane = families.some((f) => f.group === group && f.squad.length > 0) ? 1 : 0;
    unitLanes.set(group, [lanes, ...Array.from({ length: count - 1 }, (_, i) => lanes + squadLane + 1 + i)]);
    const span = count + squadLane;
    columns.push({ key: STRIKER_GROUPS[group]![0], start: lanes, span });
    lanes += span;
  }

  interface Item { id: string; lanes: () => number[]; year: number; after: string[]; folders: { id: string; beside: number }[] }
  const items: Item[] = [];
  const placed = new Map<string, TreeNode>();
  const edges: TreeLayout['edges'] = [];
  const add = (item: Item) => {
    items.push(item);
    edges.push(...item.after.map((from) => ({ from, to: item.id })));
  };
  for (const { base, group, refits, squad } of families) {
    const all = unitLanes.get(group)!;
    const folders: Item['folders'] = [];
    if (refits.length > 0) folders.push({ id: FAMILY + base.id, beside: 0 });
    if (squad.length > 0) folders.push({ id: SQUAD + base.id, beside: 1 });
    edges.push(...folders.map((f) => ({ from: base.id, to: f.id })));
    add({
      id: base.id,
      lanes: () => (squad.length > 0 ? all.slice(0, 1) : all),
      year: base.year,
      after: base.prerequisiteStrikerIds.filter((p) => ids.has(p)),
      folders,
    });
    // The lane of a variant follows from where its base went.
    const beside = (by: number) => () => [placed.get(base.id)!.col + by];
    if (openId === base.id) {
      for (const v of refits) {
        const after = v.prerequisiteStrikerIds.map((p) => (p === base.id ? FAMILY + p : p));
        add({ id: v.id, lanes: beside(0), year: v.year, after, folders: [] });
      }
    }
    if (openSquadId === base.id) {
      // A special unit forks off the base or a shown refit; a hidden refit leaves it on its own folder.
      for (const v of squad) {
        const after = v.prerequisiteStrikerIds.map((p) => (p === base.id || openId !== base.id ? SQUAD + base.id : p));
        add({ id: v.id, lanes: beside(1), year: v.year, after, folders: [] });
      }
    }
  }

  // Rows of units first; the folders of a row then get a row of their own under it.
  const last = new Array<number>(lanes).fill(-1);
  const years: [number, number][] = [];
  const folderRows = new Set<number>();
  const place = (item: Item, floor: number) => {
    const above = item.after.map((p) => placed.get(p)!);
    const lowest = Math.max(floor, ...above.map((n) => n.row + 1));
    const rowIn = (lane: number) => Math.max(lowest, last[lane]! + 1);
    // The highest free row; then the lane of a prerequisite, which keeps its line straight.
    const col = item.lanes().reduce((a, b) => {
      const gain = rowIn(a) - rowIn(b);
      return gain > 0 || (gain === 0 && above.some((n) => n.col === b) && !above.some((n) => n.col === a)) ? b : a;
    });
    const row = rowIn(col);
    last[col] = row;
    placed.set(item.id, { id: item.id, col, row });
    years[row] = [years[row]?.[0] ?? item.year, item.year];
    for (const f of item.folders) {
      placed.set(f.id, { id: f.id, col: col + f.beside, row });
      folderRows.add(row);
      // A later unit of that lane goes below the folder, not above it in the same row.
      last[col + f.beside] = Math.max(last[col + f.beside]!, row);
    }
  };
  for (const year of [...new Set(items.map((i) => i.year))].sort((a, b) => a - b)) {
    const pending = items.filter((i) => i.year === year);
    // Nothing older sits below this row, so sharing it keeps the whole tree in year order.
    const floor = Math.max(0, years.length - 1);
    while (pending.length > 0) {
      // Prerequisites are never later than their dependants, so one of the pending items is always ready.
      const at = pending.findIndex((i) => i.after.every((p) => placed.has(p)));
      if (at < 0) throw new Error(`striker tree: unplaceable ${pending[0]!.id}`);
      place(pending.splice(at, 1)[0]!, floor);
    }
  }

  const tiers: TreeLayout['tiers'] = [];
  const top: number[] = [];
  let rows = 0;
  years.forEach(([from, to], row) => {
    top.push(rows);
    const span = folderRows.has(row) ? 2 : 1;
    const band = tiers[tiers.length - 1];
    if (band && band.tier === from && band.last === to) band.span += span;
    else tiers.push({ tier: from, last: to, start: rows, span });
    rows += span;
  });
  const nodes = [...placed.values()].map((n) => ({ ...n, row: top[n.row]! + (isFolder(n.id) ? 1 : 0) }));
  return { nodes, edges, columns, tiers };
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

/** Focus step inside a tree: own column or linked nodes first, then the nearest node that way; null leaves the tree. */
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
  // Vertically: the next card of this column, else the nearest linked one, so a link into another column
  // cannot make a card below unreachable. Sideways: the next column, closest row.
  let pool = vertical ? ahead.filter((n) => n.col === here.col) : ahead;
  if (pool.length === 0) pool = ahead.filter((n) => linked.has(n.id));
  if (pool.length === 0) pool = ahead;
  const best = [...pool].sort((a, b) => along(a) - along(b) || across(a) - across(b))[0];
  return best?.id ?? null;
}
