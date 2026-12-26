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

/** Mission status: two lines in the top left, replacing the loadout label on touch. */
export const missionLineY = (touch: boolean, insets: Insets): number => (touch ? insets.top + 18 : 74);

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
  const block = TITLE_GAP + lines * LINE_H + 12 + CHIP_H;
  const top = Math.max(8, (height - block) / 2);
  const lineY = Array.from({ length: lines }, (_, i) => top + TITLE_GAP + 16 + i * LINE_H);
  const chipY = top + TITLE_GAP + lines * LINE_H + 12;
  const chipW = Math.min(320, width - 24);
  return { titleY: top + 20, lineY, back: { x: (width - chipW) / 2, y: chipY, w: chipW, h: CHIP_H } };
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Boards behind the touch readouts. All stay inside the top corners. */
export function touchPanels(width: number, insets: Insets, weaponRows: number): Record<'info' | 'vitals' | 'weapons' | 'supply', Rect> {
  const { left, right } = touchHud(width, insets, weaponRows);
  const x = left.x - 6;
  return {
    info: { x, y: insets.top + 4, w: left.w + 6, h: 84 },
    vitals: { x, y: insets.top + 90, w: 168, h: 52 },
    weapons: { x: right.x - 6, y: insets.top + 3, w: right.w + 10, h: right.h },
    supply: { x, y: insets.top + 153, w: 162, h: 20 },
  };
}

/** Boards of the keyboard and gamepad HUD. `hands` counts guns, `melee` whether a blade row shows. */
export function desktopPanels(
  width: number,
  height: number,
  hands: number,
  melee: boolean,
  mission: boolean,
): Record<'info' | 'vitals' | 'weapons', Rect> {
  const half = width / 2 - 24;
  const weaponW = Math.min(360, half);
  const weaponH = 44 * hands + (melee ? 24 : 0) + 40;
  return {
    info: { x: 12, y: 10, w: Math.min(560, half), h: mission ? 96 : 52 },
    vitals: { x: 12, y: height - 160, w: Math.min(420, half), h: 152 },
    weapons: { x: width - 12 - weaponW, y: height - 8 - weaponH, w: weaponW, h: weaponH },
  };
}
