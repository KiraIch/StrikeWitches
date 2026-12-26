/** Gamepad to menu actions. Only new presses count; the first reading after `reset` only records. */
import { PAD, type PadState } from './mapping';

export type NavAction = 'up' | 'down' | 'left' | 'right' | 'accept' | 'back' | 'prevTab' | 'nextTab' | 'start';

const BUTTONS: readonly [number, NavAction][] = [
  [PAD.UP, 'up'],
  [PAD.DOWN, 'down'],
  [PAD.LEFT, 'left'],
  [PAD.RIGHT, 'right'],
  [PAD.A, 'accept'],
  [PAD.B, 'back'],
  [PAD.LB, 'prevTab'],
  [PAD.RB, 'nextTab'],
  [PAD.START, 'start'],
];
const STICK_ON = 0.6;

export class PadNavigator {
  private previous: Set<NavAction> | null = null;

  reset(): void {
    this.previous = null;
  }

  sample(pad: PadState | null): NavAction[] {
    if (!pad) {
      this.previous = null;
      return [];
    }
    const held = new Set<NavAction>(BUTTONS.filter(([i]) => pad.buttons[i]).map(([, a]) => a));
    const x = pad.axes[0] ?? 0;
    const y = pad.axes[1] ?? 0;
    if (x <= -STICK_ON) held.add('left');
    if (x >= STICK_ON) held.add('right');
    if (y <= -STICK_ON) held.add('up');
    if (y >= STICK_ON) held.add('down');
    const fresh = this.previous ? [...held].filter((a) => !this.previous!.has(a)) : [];
    this.previous = held;
    return fresh;
  }
}

export function readPad(): PadState | null {
  const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
  return pad ? { axes: pad.axes, buttons: pad.buttons.map((b) => b.pressed || b.value > 0.5) } : null;
}
