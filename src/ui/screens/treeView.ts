/** Renders a TreeLayout: a two-way scroller with pinned column and tier headers and linked cards. */
import type { TreeLayout, TreeNode } from '../../hangar/tree';
import { el } from './dom';

export interface TreeViewOptions {
  layout: TreeLayout;
  cell: Size;
  /** Size of the cards `is` names, where they have a row or a column to themselves. */
  small?: Size & { is: (id: string) => boolean };
  columnLabel: (key: string) => string;
  tierLabel: (tier: number, last?: number) => string;
  node: (id: string) => HTMLElement;
}

export const GAP = 12;
/** Width of the pinned tier column; hangar.css uses the same figure. */
const SIDE = 56;
const HEAD = 28;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const roman = (n: number): string => ROMAN[n - 1] ?? String(n);

const SVG = 'http://www.w3.org/2000/svg';

const place = <E extends HTMLElement>(node: E, left: number, top: number, width: number, height: number): E => {
  Object.assign(node.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  return node;
};

export interface Size { width: number; height: number }

/** Pixel places of the grid: left and width per column, top and height per row, and the whole canvas. */
export interface TreeMetrics extends Size { cols: { at: number; size: number }[]; rows: { at: number; size: number }[] }

/** Rows and columns that hold nothing but small cards take the size of a small card. */
export function treeMetrics(layout: TreeLayout, cell: Size, small?: Size & { is: (id: string) => boolean }): TreeMetrics {
  const line = (index: (n: TreeNode) => number, full: number, thin: number) => {
    const count = Math.max(1, ...layout.nodes.map((n) => index(n) + 1));
    const wide = new Array<boolean>(count).fill(!small);
    for (const n of layout.nodes) if (!small?.is(n.id)) wide[index(n)] = true;
    let end = 0;
    const spans = wide.map((isWide) => {
      const size = isWide ? full : thin;
      const span = { at: end + GAP / 2, size };
      end += size + GAP;
      return span;
    });
    return { spans, end };
  };
  const cols = line((n) => n.col, cell.width, small?.width ?? cell.width);
  const rows = line((n) => n.row, cell.height, small?.height ?? cell.height);
  return { cols: cols.spans, rows: rows.spans, width: cols.end, height: rows.end };
}

type Cell = Pick<TreeNode, 'col' | 'row'>;

/**
 * The connector between two cards. When the target's column is `taken` on the way, the long vertical run
 * uses the gap beside that column, so it never passes through the cards in between.
 */
export function edgePath(from: Cell, to: Cell, { cols, rows }: TreeMetrics, taken: (col: number, row: number) => boolean): string {
  const down = to.row > from.row;
  const dir = down ? 1 : -1;
  const centre = (col: number) => cols[col]!.at + cols[col]!.size / 2;
  const edge = (row: number, bottom: boolean) => rows[row]!.at + (bottom ? rows[row]!.size : 0);
  const x1 = centre(from.col);
  const x2 = centre(to.col);
  const y1 = edge(from.row, down);
  const y2 = edge(to.row, !down);
  let free = true;
  for (let row = from.row + dir; row !== to.row && free; row += dir) free = !taken(to.col, row);
  if (free && x1 === x2) return `M${x1} ${y1}V${y2}`;
  const leave = y1 + (dir * GAP) / 2;
  if (free) return `M${x1} ${y1}V${leave}H${x2}V${y2}`;
  // The gap on the source's side of the target; the right one within a column, away from the edge.
  const target = cols[to.col]!;
  const gutter = to.col > from.col ? target.at - GAP / 2 : target.at + target.size + GAP / 2;
  return `M${x1} ${y1}V${leave}H${gutter}V${y2 - (dir * GAP) / 2}H${x2}V${y2}`;
}

export function treeView({ layout, cell, small, columnLabel, tierLabel, node }: TreeViewOptions): HTMLElement {
  const metrics = treeMetrics(layout, cell, small);
  const { cols, rows, width, height } = metrics;
  /** From the outer edge of the first line of a span to that of its last. */
  const across = (lines: TreeMetrics['cols'], start: number, span: number): [number, number] => {
    const [first, last] = [lines[start]!, lines[start + span - 1]!];
    return [first.at - GAP / 2, last.at + last.size - first.at + GAP];
  };

  const lines = document.createElementNS(SVG, 'svg');
  lines.setAttribute('class', 'tt-lines');
  lines.setAttribute('width', String(width));
  lines.setAttribute('height', String(height));
  lines.setAttribute('aria-hidden', 'true');
  const cellOf = new Map(layout.nodes.map((n) => [n.id, n]));
  const cards = new Set(layout.nodes.map((n) => `${n.col},${n.row}`));
  const taken = (col: number, row: number) => cards.has(`${col},${row}`);
  for (const edge of layout.edges) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', edgePath(cellOf.get(edge.from)!, cellOf.get(edge.to)!, metrics, taken));
    lines.append(path);
  }

  const body = el('div', { class: 'tt-body' });
  Object.assign(body.style, { width: `${width}px`, height: `${height}px` });
  body.append(lines);
  for (const n of layout.nodes) {
    const card = node(n.id);
    card.classList.add('tt-node');
    card.dataset.node = n.id;
    const [col, row] = [cols[n.col]!, rows[n.row]!];
    body.append(place(card, col.at, row.at, col.size, row.size));
  }

  const side = el(
    'div',
    { class: 'tt-side' },
    ...layout.tiers.map((t) => {
      const [top, size] = across(rows, t.start, t.span);
      return place(el('div', { class: 'tt-tier', text: tierLabel(t.tier, t.last) }), 0, top, SIDE, size);
    }),
  );
  side.style.height = `${height}px`;
  const grid = el('div', { class: 'tt-grid' });
  if (layout.columns.length > 0) {
    const head = el(
      'div',
      { class: 'tt-head' },
      ...layout.columns.map((c) => {
        const [left, size] = across(cols, c.start, c.span);
        const label = el('div', { class: 'tt-column' }, el('span', { text: columnLabel(c.key) }));
        return place(label, left, 0, size, HEAD);
      }),
    );
    head.style.width = `${width}px`;
    grid.append(el('div', { class: 'tt-corner' }), head);
  }
  grid.append(side, body);
  return el('div', { class: 'tt-scroll' }, grid);
}
