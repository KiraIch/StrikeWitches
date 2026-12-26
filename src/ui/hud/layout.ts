/** Areas of the touch HUD readouts, shared by the drawing code and the geometry tests. Pure. */
import type { Insets } from '../../input/touch';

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

/**
 * `weaponRows` counts one row per weapon name and one per gun.
 * The heat bar starts 200 px left of the right edge, so the right block is never narrower.
 */
export function touchHud(width: number, insets: Insets, weaponRows: number): { left: Rect; right: Rect } {
  const left = insets.left + 12;
  const right = width - insets.right - 12;
  const rightWidth = Math.max(200, right - width / 2 - CENTRE_GAP_PX);
  return {
    left: { x: left, y: insets.top, w: width / 2 - left - CENTRE_GAP_PX, h: LEFT_HEIGHT_PX },
    right: {
      x: right - rightWidth,
      y: insets.top,
      w: rightWidth,
      h: FIRST_BASELINE_PX + Math.max(0, weaponRows - 1) * ROW_PX + 4,
    },
  };
}

/** First baseline of the enemy status lines: below the lock button on touch. */
export const enemyLineY = (touch: boolean, insets: Insets): number => (touch ? insets.top + 118 : 72);

export interface PauseLayout {
  titleY: number;
  lineY: number[];
  characters: Rect[];
  secondary: Rect;
}

const CHIP_GAP = 8;
const CHIP_H = 40;
const TITLE_GAP = 30;
const LINE_H = 20;

/** The pause panel, centred as one block so nothing overlaps on small windows. */
export function pauseLayout(width: number, height: number, lines: number, characters: number): PauseLayout {
  const block = TITLE_GAP + lines * LINE_H + 12 + CHIP_H * 2 + CHIP_GAP;
  const top = Math.max(8, (height - block) / 2);
  const lineY = Array.from({ length: lines }, (_, i) => top + TITLE_GAP + 16 + i * LINE_H);
  const chipY = top + TITLE_GAP + lines * LINE_H + 12;
  const count = Math.max(characters, 1);
  const chipW = Math.min(190, (width - 24 - CHIP_GAP * (count - 1)) / count);
  const left = (width - (chipW * count + CHIP_GAP * (count - 1))) / 2;
  const secondaryW = Math.min(320, width - 24);
  return {
    titleY: top + 20,
    lineY,
    characters: Array.from({ length: characters }, (_, i) => ({ x: left + i * (chipW + CHIP_GAP), y: chipY, w: chipW, h: CHIP_H })),
    secondary: { x: (width - secondaryW) / 2, y: chipY + CHIP_H + CHIP_GAP, w: secondaryW, h: CHIP_H },
  };
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
