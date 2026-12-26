/** Device state -> InputSnapshot, following the mapping table in 02 §2.3. Pure, DOM-free. */
import { clamp } from '../core/math';
import type { InputSnapshot, Tuning } from '../core/types';
import type { TouchButton, TouchSample } from './touch';

export interface RawInput {
  /** KeyboardEvent.code values that are held. */
  keys: ReadonlySet<string>;
  /** Codes (or 'Mouse0' / 'Mouse2') pressed since the previous sample. */
  pressed: ReadonlySet<string>;
  mouseDx: number;
  mouseDy: number;
  pad: PadState | null;
  prevPadButtons: readonly boolean[];
  touch?: TouchSample | null;
}

export interface PadState {
  axes: readonly number[];
  buttons: readonly boolean[];
}

/** Standard Gamepad button indices. */
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, L3: 10, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/** Zero inside the dead zone, remapped to 0..1 outside it. */
export function applyDeadzone(x: number, y: number, deadzone: number): { x: number; y: number } {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone) return { x: 0, y: 0 };
  const k = clamp((mag - deadzone) / (1 - deadzone), 0, 1) / mag;
  return { x: x * k, y: y * k };
}

export function buildSnapshot(raw: RawInput, tuning: Tuning, sensitivity: number, dt: number): InputSnapshot {
  const { keys, pressed, pad } = raw;
  const down = (code: string) => keys.has(code) || pressed.has(code);
  const axis = (neg: string, pos: string) => (down(pos) ? 1 : 0) - (down(neg) ? 1 : 0);
  const held = (i: number) => pad?.buttons[i] === true;
  const edge = (i: number) => held(i) && raw.prevPadButtons[i] !== true;
  const cam = tuning.camera;
  const touch = raw.touch ?? null;
  const tap = (b: TouchButton) => touch?.pressed.has(b) === true;
  // A tap shorter than one step still counts as held for that step.
  const finger = (b: TouchButton) => touch?.held.has(b) === true || tap(b);

  const left = applyDeadzone(pad?.axes[0] ?? 0, pad?.axes[1] ?? 0, cam.stickDeadzone);
  const right = applyDeadzone(pad?.axes[2] ?? 0, pad?.axes[3] ?? 0, cam.stickDeadzone);
  const mouseScale = cam.mouseDegPerPx * sensitivity;
  const stickScale = cam.stickDegPerSec * dt;
  const thumb = applyDeadzone(touch?.stick.x ?? 0, touch?.stick.y ?? 0, tuning.touch.stickDeadzone);
  const touchScale = tuning.touch.lookDegPerPx * sensitivity;

  return {
    move: {
      x: clamp(axis('KeyA', 'KeyD') + left.x + thumb.x, -1, 1),
      y: clamp(
        axis('KeyC', 'Space') + (held(PAD.A) ? 1 : 0) - (held(PAD.L3) ? 1 : 0) + (finger('up') ? 1 : 0) - (finger('down') ? 1 : 0),
        -1,
        1,
      ),
      z: clamp(axis('KeyW', 'KeyS') + left.y + thumb.y, -1, 1),
    },
    lookDelta: {
      x: raw.mouseDx * mouseScale + right.x * stickScale + (touch?.lookDx ?? 0) * touchScale,
      y: -raw.mouseDy * mouseScale - right.y * stickScale - (touch?.lookDy ?? 0) * touchScale,
    },
    boost: down('ShiftLeft') || held(PAD.LB) || finger('boost'),
    brake: down('KeyX') || held(PAD.DOWN) || finger('brake'),
    evadePressed: pressed.has('KeyF') || edge(PAD.B) || tap('evade'),
    firePrimary: down('Mouse0') || down('KeyJ') || held(PAD.RT) || finger('fire'),
    fireSecondary: down('KeyQ') || held(PAD.Y) || finger('secondary'),
    aim: down('Mouse2') || held(PAD.LT) || touch?.held.has('aim') === true,
    shield: down('KeyE') || held(PAD.RB) || touch?.held.has('shield') === true,
    abilityPressed: pressed.has('KeyV') || edge(PAD.UP) || tap('ability'),
    ultimatePressed: pressed.has('KeyG') || edge(PAD.BACK) || tap('ultimate'),
    reloadPressed: pressed.has('KeyR') || edge(PAD.X) || tap('reload'),
    lockPressed: pressed.has('KeyT') || edge(PAD.R3) || tap('lock'),
    ammoSelect: pressed.has('Digit1') ? 'ball' : pressed.has('Digit2') ? 'api' : pressed.has('Digit3') ? 'magic' : null,
    ammoCycle: edge(PAD.RIGHT) || tap('ammo') ? 1 : edge(PAD.LEFT) ? -1 : 0,
    pausePressed: pressed.has('Escape') || edge(PAD.START) || tap('pause'),
  };
}
