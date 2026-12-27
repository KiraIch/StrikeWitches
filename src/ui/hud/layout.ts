/** Areas of the touch HUD readouts, shared by the drawing code and the geometry tests. Pure. */
import type { Circle, Insets } from '../../input/touch';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ROW_PX = 20;
export const FIRST_BASELINE_PX = 18;
/** Text, shield state and vital bars under the top left corner. */
const LEFT_HEIGHT_PX = 140;
/** Keeps both text blocks clear of the pause button at the top centre. */
const CENTRE_GAP_PX = 32;
/** Width of the readouts on touch; what is left between them belongs to enemies and advice. */
const LEFT_WIDTH_PX = 196;
const RIGHT_WIDTH_PX = 208;

/**
 * `weaponRows` counts one row per weapon name and one per gun.
 * The heat bar starts 200 px left of the right edge, so the right block is never narrower.
 */
export function touchHud(width: number, insets: Insets, weaponRows: number): { left: Rect; right: Rect } {
  const left = insets.left + 12;
  const right = width - insets.right - 12;
  const rightWidth = Math.max(200, Math.min(RIGHT_WIDTH_PX, right - width / 2 - CENTRE_GAP_PX));
  return {
    left: { x: left, y: insets.top, w: Math.min(LEFT_WIDTH_PX, width / 2 - left - CENTRE_GAP_PX), h: LEFT_HEIGHT_PX },
    right: {
      x: right - rightWidth,
      y: insets.top,
      w: rightWidth,
      h: FIRST_BASELINE_PX + Math.max(0, weaponRows - 1) * ROW_PX + 4,
    },
  };
}

/** First baseline of the enemy status lines: below the pause button on touch. */
export const enemyLineY = (touch: boolean, insets: Insets): number => (touch ? insets.top + 64 : 30);

/** Mission status: two lines in the top left, replacing the loadout label. */
export const missionLineY = (touch: boolean, insets: Insets): number => (touch ? insets.top + 18 : 30);

/** Width of the column between the top boards, centred on the screen: enemies first, advice under them. */
export function centreColumn(width: number, touch: boolean, insets: Insets): number {
  if (!touch) return Math.max(180, Math.min(620, width - 2 * (12 + desktopInfoWidth(width) + 12)));
  const { left, right } = touchHud(width, insets, 1);
  return Math.max(180, Math.min(360, 2 * Math.min(width / 2 - (left.x + left.w + 10), right.x - 10 - width / 2)));
}

/** Advice boards may be wider than the gap above them, but stay left of the strike button. */
export function adviceColumn(width: number, touch: boolean, insets: Insets, strike?: Circle): number {
  const column = Math.min(520, centreColumn(width, touch, insets));
  if (!touch) return column;
  return Math.max(236, strike ? Math.min(column, 2 * (strike.x - strike.r - 4 - width / 2)) : column);
}

const ADVICE_LINE_PX = 18;
const ADVICE_PAD_PX = 7;
const ADVICE_GAP_PX = 6;

/** Boards for the tutorial line and enemy advice, stacked below `top` so they never cover each other. */
export function adviceBoards(width: number, column: number, top: number, lineCounts: readonly number[]): Rect[] {
  let y = top;
  return lineCounts.map((lines) => {
    const board = { x: (width - column) / 2, y, w: column, h: lines * ADVICE_LINE_PX + ADVICE_PAD_PX * 2 - 4 };
    y += board.h + ADVICE_GAP_PX;
    return board;
  });
}
export const adviceBaseline = (board: Rect, line: number): number => board.y + ADVICE_PAD_PX + 12 + line * ADVICE_LINE_PX;

export interface PauseLayout {
  titleY: number;
  lineY: number[];
  /** The button back to the hangar. */
  back: Rect;
}

const CHIP_H = 40;
const TITLE_GAP = 30;
const LINE_H = 20;

/** The pause panel, centred as one block so nothing overlaps on small windows. */
export function pauseLayout(width: number, height: number, lines: number): PauseLayout {
  const fixed = TITLE_GAP + 12 + CHIP_H;
  // A long panel closes up its rows rather than running off a short screen.
  const lineH = Math.max(13, Math.min(LINE_H, (height - 16 - fixed) / Math.max(1, lines)));
  const block = fixed + lines * lineH;
  const top = Math.max(8, (height - block) / 2);
  const lineY = Array.from({ length: lines }, (_, i) => top + TITLE_GAP + 16 + i * lineH);
  const chipY = top + TITLE_GAP + lines * lineH + 12;
  const chipW = Math.min(320, width - 24);
  return { titleY: top + 20, lineY, back: { x: (width - chipW) / 2, y: chipY, w: chipW, h: CHIP_H } };
}

/** Closing marks stay with the character before them, opening marks with the one after, and words and numbers whole. */
const UNITS = /[（「『【〈《]*(?:[!-~]+|[^])[，。、；：！？）」』】〉》…～・]*/gu;

/** Breaks text to a width and evens the lines out, so no line starts with a full stop or holds only one. */
export function wrapLines(value: string, widthOf: (text: string) => number, maxWidth: number): string[] {
  const units = value.match(UNITS) ?? [];
  const fill = (limit: number): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const unit of units) {
      if (line && widthOf(line + unit) > limit) {
        lines.push(line);
        line = '';
      }
      line += unit;
    }
    return [...lines, line];
  };
  const greedy = fill(maxWidth);
  if (greedy.length === 1) return greedy;
  // The narrowest width that needs no further line, in sixteenths between the even share and the full width.
  const even = widthOf(value) / greedy.length;
  for (let step = 0; step < 16; step++) {
    const lines = fill(even + ((maxWidth - even) * step) / 16);
    if (lines.length === greedy.length) return lines;
  }
  return greedy;
}

/**
 * The baseline for a centred label: the first of `choices` where it covers none of the labels `placed` so far,
 * which it then joins. Null when every one is taken.
 */
export function freeBaseline(placed: Rect[], x: number, width: number, size: number, choices: readonly number[]): number | null {
  for (const y of choices) {
    const box = { x: x - width / 2 - 2, y: y - size, w: width + 4, h: size + 2 };
    if (placed.some((r) => r.x < box.x + box.w && box.x < r.x + r.w && r.y < box.y + box.h && box.y < r.y + r.h)) continue;
    placed.push(box);
    return y;
  }
  return null;
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Boards behind the touch readouts. All stay inside the top corners. */
export function touchPanels(width: number, insets: Insets, weaponRows: number): Record<'info' | 'vitals' | 'weapons' | 'supply', Rect> {
  const { left, right } = touchHud(width, insets, weaponRows);
  const x = left.x - 6;
  return {
    info: { x, y: insets.top + 4, w: left.w + 6, h: 84 },
    vitals: { x, y: insets.top + 90, w: Math.min(168, left.w + 6), h: 52 },
    weapons: { x: right.x - 6, y: insets.top + 3, w: right.w + 10, h: right.h },
    supply: { x, y: insets.top + 153, w: 162, h: 20 },
  };
}

const desktopInfoWidth = (width: number): number => Math.min(380, (width / 2 - 24) * 0.66);

/** Boards of the keyboard and gamepad HUD. `hands` counts guns, `melee` whether a blade row shows,
 * `names` the ranged weapons, each with its own name row. */
export function desktopPanels(
  width: number,
  height: number,
  hands: number,
  melee: boolean,
  mission: boolean,
  names = 1,
): Record<'info' | 'vitals' | 'weapons', Rect> {
  const half = width / 2 - 24;
  const weaponW = Math.min(360, half);
  const weaponH = 44 * hands + 32 * names + (melee ? 24 : 0) + 8;
  return {
    info: { x: 12, y: 10, w: desktopInfoWidth(width), h: mission ? 50 : 48 },
    vitals: { x: 12, y: height - 158, w: Math.min(330, half), h: 150 },
    weapons: { x: width - 12 - weaponW, y: height - 8 - weaponH, w: weaponW, h: weaponH },
  };
}
