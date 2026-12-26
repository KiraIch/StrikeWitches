/** docs/09 B7: colour tokens and the few shapes every HUD part is drawn from. All line art. */
import type { TouchButton } from '../../input/touch';
import type { Rect } from './layout';

export const COLOR = {
  bg: '#0A141D',
  panel: '#122331E6',
  raised: '#1B3344',
  text: '#F3F5EF',
  dim: '#AFC0C8',
  ally: '#72D6D0',
  warn: '#F3B557',
  danger: '#FF6B62',
  ok: '#9FD77F',
  line: '#45616E',
  focus: '#FFE28A',
} as const;

const CUT = 8;

function path(c: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], close = true): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (close) c.closePath();
}

/** A board with the top left corner cut, a thin line and a short accent bar. */
export function panel(c: CanvasRenderingContext2D, { x, y, w, h }: Rect, fill: string = COLOR.panel, accent: string = COLOR.ally): void {
  path(c, [[x + CUT, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y + CUT]]);
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = COLOR.line;
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = accent;
  c.fillRect(x + CUT + 2, y, Math.min(28, w / 4), 2);
}

/** Hit points: ten solid blocks. */
export function segmentBar(c: CanvasRenderingContext2D, x: number, y: number, width: number, ratio: number, color: string): void {
  const step = width / 10;
  const filled = Math.max(0, Math.min(1, ratio)) * 10;
  for (let i = 0; i < 10; i++) {
    c.fillStyle = COLOR.bg;
    c.fillRect(x + i * step, y, step - 2, 9);
    c.fillStyle = color;
    c.fillRect(x + i * step, y, (step - 2) * Math.max(0, Math.min(1, filled - i)), 9);
  }
}

/** Magic: one slanted bar, so it reads apart from HP without colour. */
export function slantBar(c: CanvasRenderingContext2D, x: number, y: number, width: number, ratio: number, color: string): void {
  const slant = (length: number, fill: string) => {
    if (length <= 0) return;
    path(c, [[x + 5, y], [x + 5 + length, y], [x + length, y + 9], [x, y + 9]]);
    c.fillStyle = fill;
    c.fill();
  };
  slant(width - 5, COLOR.bg);
  slant((width - 5) * Math.max(0, Math.min(1, ratio)), color);
}

/** Shield: six cells, filled by state. */
export function shieldCells(c: CanvasRenderingContext2D, x: number, y: number, filled: number, color: string): void {
  for (let i = 0; i < 6; i++) {
    const at = x + i * 13;
    path(c, [[at, y + 3], [at + 3, y], [at + 8, y], [at + 11, y + 3], [at + 8, y + 6], [at + 3, y + 6]]);
    if (i < filled) {
      c.fillStyle = color;
      c.fill();
    }
    c.strokeStyle = color;
    c.lineWidth = 1;
    c.stroke();
  }
}

/** Four corners around a point. */
export function corners(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
  c.strokeStyle = color;
  c.lineWidth = 2;
  for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
    path(c, [[x + sx * r, y + sy * r * 0.5], [x + sx * r, y + sy * r], [x + sx * r * 0.5, y + sy * r]], false);
    c.stroke();
  }
}

type Stroke = [number, number][];
const ring = (r: number, from = 0, to = Math.PI * 2, sides = 16): Stroke =>
  Array.from({ length: sides + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / sides;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });

/** Touch button symbols in a -1..1 box. */
export const ICONS: Record<TouchButton, Stroke[]> = {
  fire: [ring(0.6), [[0, -1], [0, -0.35]], [[0, 1], [0, 0.35]], [[-1, 0], [-0.35, 0]], [[1, 0], [0.35, 0]]],
  aim: [ring(0.9), ring(0.18)],
  boost: [[[-0.7, 0], [0, -0.7], [0.7, 0]], [[-0.7, 0.7], [0, 0], [0.7, 0.7]]],
  evade: [ring(0.75, Math.PI, Math.PI * 2), [[0.45, -0.3], [0.75, 0], [1.05, -0.3]]],
  brake: [[[-0.8, -0.5], [0.8, -0.5]], [[-0.55, 0], [0.55, 0]], [[-0.3, 0.5], [0.3, 0.5]]],
  reload: [ring(0.75, 0, Math.PI * 1.6), [[0.55, -0.1], [0.75, 0.05], [1, -0.2]]],
  secondary: [[[-0.8, 0.8], [0.8, -0.8]], [[-0.65, 0.2], [-0.2, 0.65]]],
  up: [[[-0.8, 0.35], [0, -0.45], [0.8, 0.35]]],
  down: [[[-0.8, -0.35], [0, 0.45], [0.8, -0.35]]],
  shield: [ring(0.9, Math.PI / 6, Math.PI / 6 + Math.PI * 2, 6)],
  pause: [[[-0.35, -0.7], [-0.35, 0.7]], [[0.35, -0.7], [0.35, 0.7]]],
  ability: [[[0, -1], [0.25, -0.25], [1, 0], [0.25, 0.25], [0, 1], [-0.25, 0.25], [-1, 0], [-0.25, -0.25], [0, -1]]],
  ultimate: [[[-0.9, 0.4], [-0.2, -0.7]], [[-0.4, 0.7], [0.4, -0.7]], [[0.2, 0.7], [0.9, -0.4]]],
  ammo: [[[-0.35, 0.8], [-0.35, -0.2], [0, -0.85], [0.35, -0.2], [0.35, 0.8], [-0.35, 0.8]]],
  lock: [[[-0.9, -0.4], [-0.9, -0.9], [-0.4, -0.9]], [[0.4, -0.9], [0.9, -0.9], [0.9, -0.4]], [[0.9, 0.4], [0.9, 0.9], [0.4, 0.9]], [[-0.4, 0.9], [-0.9, 0.9], [-0.9, 0.4]]],
};

export function icon(c: CanvasRenderingContext2D, name: TouchButton, x: number, y: number, size: number, color: string): void {
  c.strokeStyle = color;
  c.lineWidth = 1.8;
  for (const stroke of ICONS[name]) {
    path(c, stroke.map(([px, py]) => [x + px * size, y + py * size] as const), false);
    c.stroke();
  }
}
