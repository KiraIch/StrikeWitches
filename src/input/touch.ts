/** Multi-finger touch controls: layout and pointer state. Pure, DOM-free. */
export type TouchButton =
  | 'fire' | 'aim' | 'boost' | 'evade' | 'brake' | 'reload' | 'secondary' | 'up' | 'down' | 'shield' | 'pause'
  | 'ability' | 'ammo' | 'lock' | 'ultimate';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export interface TouchLayout {
  buttons: Record<TouchButton, Circle>;
  /** Fingers starting left of this x (and not on a button) drive the movement stick. */
  stickZoneX: number;
  /** Where the idle stick is drawn; the live stick is centred under the finger. */
  stickHome: Circle;
}

/** Share of the screen width that belongs to the movement stick. */
const STICK_ZONE = 0.45;
/** Extra touch slop around a button, in CSS px. */
const HIT_SLOP = 6;
const LOOK_DRAG: ReadonlySet<string> = new Set(['look', 'fire', 'boost', 'up', 'down', 'brake']);

/**
 * 02 §2.3 touch layout. The cluster is anchored to the bottom-right safe corner: [left of it, above it, radius].
 * Actions used in every fight are large and near the thumb; the rest are small symbols in one row above [設計假設].
 */
const CLUSTER: Record<Exclude<TouchButton, 'pause' | 'ultimate'>, readonly [number, number, number]> = {
  fire: [56, 96, 40],
  aim: [60, 170, 26],
  boost: [140, 58, 27],
  evade: [56, 26, 26],
  shield: [138, 120, 27],
  ability: [138, 174, 24],
  up: [204, 92, 23],
  down: [204, 36, 23],
  secondary: [204, 150, 24],
  reload: [22, 219, 18],
  ammo: [66, 219, 18],
  brake: [110, 219, 18],
  lock: [154, 219, 18],
};

/** `hidden` leaves out what the loadout cannot use. */
export function touchLayout(
  width: number,
  height: number,
  insets: Insets,
  stickRadiusPx: number,
  ultimate = false,
  hidden: readonly TouchButton[] = [],
): TouchLayout {
  const right = width - insets.right - 12;
  const bottom = height - insets.bottom - 12;
  const buttons = { pause: { x: width / 2, y: insets.top + 26, r: 20 } } as Record<TouchButton, Circle>;
  for (const [name, [dx, dy, r]] of Object.entries(CLUSTER) as [TouchButton, readonly [number, number, number]][]) {
    if (!hidden.includes(name)) buttons[name] = { x: right - dx, y: bottom - dy, r };
  }
  // Only there for a sortie that has the strike, above the blade it belongs to [設計假設].
  if (ultimate) buttons.ultimate = { x: right - 204, y: bottom - 199, r: 20 };
  return {
    buttons,
    stickZoneX: width * STICK_ZONE,
    stickHome: { x: insets.left + 100, y: bottom - 64, r: stickRadiusPx },
  };
}

export function hitButton(layout: TouchLayout, x: number, y: number): TouchButton | null {
  let best: TouchButton | null = null;
  let bestGap = HIT_SLOP;
  for (const [name, c] of Object.entries(layout.buttons)) {
    const gap = Math.hypot(x - c.x, y - c.y) - c.r;
    if (gap <= bestGap) {
      best = name as TouchButton;
      bestGap = gap;
    }
  }
  return best;
}

export interface TouchSample {
  /** Raw stick deflection in -1..1, screen axes (y > 0 is downwards); no dead zone applied. */
  stick: { x: number; y: number };
  /** Look drag in CSS px since the previous sample. */
  lookDx: number;
  lookDy: number;
  held: ReadonlySet<TouchButton>;
  pressed: ReadonlySet<TouchButton>;
}

interface Finger {
  role: 'stick' | 'look' | TouchButton;
  originX: number;
  originY: number;
  x: number;
  y: number;
}

export class TouchControls {
  private fingers = new Map<number, Finger>();
  private pressed = new Set<TouchButton>();
  private lookDx = 0;
  private lookDy = 0;
  /** Aim is a toggle on touch: the right thumb is needed for looking and firing. */
  aimOn = false;
  /** The shield is a toggle too, so both thumbs stay free to move and shoot. */
  shieldOn = false;

  down(pointerId: number, x: number, y: number, layout: TouchLayout): void {
    const button = hitButton(layout, x, y);
    let role: Finger['role'] = button ?? 'look';
    if (!button && x < layout.stickZoneX && !this.stickFinger()) role = 'stick';
    this.fingers.set(pointerId, { role, originX: x, originY: y, x, y });
    if (button) this.pressed.add(button);
    if (button === 'aim') this.aimOn = !this.aimOn;
    if (button === 'shield') this.shieldOn = !this.shieldOn;
  }

  move(pointerId: number, x: number, y: number): void {
    const finger = this.fingers.get(pointerId);
    if (!finger) return;
    // A thumb holding an action still turns the view, so it can track while shooting, boosting or climbing.
    if (LOOK_DRAG.has(finger.role)) {
      this.lookDx += x - finger.x;
      this.lookDy += y - finger.y;
    }
    finger.x = x;
    finger.y = y;
  }

  /** Used for both pointerup and pointercancel: the finger stops holding anything. */
  release(pointerId: number): void {
    this.fingers.delete(pointerId);
  }

  private stickFinger(): Finger | undefined {
    for (const finger of this.fingers.values()) if (finger.role === 'stick') return finger;
    return undefined;
  }

  /** Stick origin and knob offset, for drawing. */
  stickView(radiusPx: number): { x: number; y: number; dx: number; dy: number } | null {
    const f = this.stickFinger();
    if (!f) return null;
    const dx = f.x - f.originX;
    const dy = f.y - f.originY;
    const k = Math.min(1, radiusPx / (Math.hypot(dx, dy) || 1));
    return { x: f.originX, y: f.originY, dx: dx * k, dy: dy * k };
  }

  heldButtons(): Set<TouchButton> {
    const held = new Set<TouchButton>();
    for (const { role } of this.fingers.values()) {
      if (role !== 'stick' && role !== 'look' && role !== 'aim' && role !== 'shield') held.add(role);
    }
    if (this.aimOn) held.add('aim');
    if (this.shieldOn) held.add('shield');
    return held;
  }

  /** One sample; look movement and press edges are consumed. */
  sample(stickRadiusPx: number): TouchSample {
    const view = this.stickView(stickRadiusPx);
    const sample: TouchSample = {
      stick: view ? { x: view.dx / stickRadiusPx, y: view.dy / stickRadiusPx } : { x: 0, y: 0 },
      lookDx: this.lookDx,
      lookDy: this.lookDy,
      held: this.heldButtons(),
      pressed: this.pressed,
    };
    this.pressed = new Set();
    this.lookDx = 0;
    this.lookDy = 0;
    return sample;
  }

  clear(): void {
    this.fingers.clear();
    this.pressed.clear();
    this.lookDx = 0;
    this.lookDy = 0;
    this.aimOn = false;
    this.shieldOn = false;
  }
}
