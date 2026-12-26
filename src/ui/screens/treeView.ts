/** Renders a TreeLayout: a two-way scroller with pinned column and tier headers and linked cards. */
import type { TreeLayout } from '../../hangar/tree';
import { el } from './dom';

export interface TreeViewOptions {
  layout: TreeLayout;
  cell: { width: number; height: number };
  columnLabel: (key: string) => string;
  tierLabel: (tier: number) => string;
  node: (id: string) => HTMLElement;
}

const GAP = 16;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
export const roman = (n: number): string => ROMAN[n - 1] ?? String(n);

const SVG = 'http://www.w3.org/2000/svg';

const place = <E extends HTMLElement>(node: E, left: number, top: number, width: number, height: number): E => {
  Object.assign(node.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  return node;
};

export function treeView({ layout, cell, columnLabel, tierLabel, node }: TreeViewOptions): HTMLElement {
  const stepX = cell.width + GAP;
  const stepY = cell.height + GAP;
  const width = Math.max(1, ...layout.nodes.map((n) => n.col + 1)) * stepX;
  const height = Math.max(1, ...layout.nodes.map((n) => n.row + 1)) * stepY;
  const at = new Map(layout.nodes.map((n) => [n.id, { x: n.col * stepX + GAP / 2, y: n.row * stepY + GAP / 2 }]));

  const lines = document.createElementNS(SVG, 'svg');
  lines.setAttribute('class', 'tt-lines');
  lines.setAttribute('width', String(width));
  lines.setAttribute('height', String(height));
  lines.setAttribute('aria-hidden', 'true');
  for (const edge of layout.edges) {
    const from = at.get(edge.from)!;
    const to = at.get(edge.to)!;
    const down = to.y > from.y;
    const x1 = from.x + cell.width / 2;
    const y1 = down ? from.y + cell.height : from.y;
    const x2 = to.x + cell.width / 2;
    const y2 = down ? to.y : to.y + cell.height;
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', `M${x1} ${y1}V${y1 + ((down ? 1 : -1) * GAP) / 2}H${x2}V${y2}`);
    lines.append(path);
  }

  const body = el('div', { class: 'tt-body' });
  Object.assign(body.style, { width: `${width}px`, height: `${height}px` });
  body.append(lines);
  for (const n of layout.nodes) {
    const card = node(n.id);
    card.classList.add('tt-node');
    card.dataset.node = n.id;
    const p = at.get(n.id)!;
    body.append(place(card, p.x, p.y, cell.width, cell.height));
  }

  const side = el(
    'div',
    { class: 'tt-side' },
    ...layout.tiers.map((t) => place(el('div', { class: 'tt-tier', text: tierLabel(t.tier) }), 0, t.start * stepY, 44, t.span * stepY)),
  );
  side.style.height = `${height}px`;
  const grid = el('div', { class: 'tt-grid' });
  if (layout.columns.length > 0) {
    const head = el(
      'div',
      { class: 'tt-head' },
      ...layout.columns.map((c) => place(el('div', { class: 'tt-column', text: columnLabel(c.key) }), c.start * stepX, 0, c.span * stepX, 24)),
    );
    head.style.width = `${width}px`;
    grid.append(el('div', { class: 'tt-corner' }), head);
  }
  grid.append(side, body);
  return el('div', { class: 'tt-scroll' }, grid);
}
