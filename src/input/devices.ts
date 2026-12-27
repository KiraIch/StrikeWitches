/** Browser listeners. Keyboard/mouse, gamepad and touch are merged, so switching needs no reload. */
import type { EventBus } from '../core/eventBus';
import type { InputSnapshot, Tuning } from '../core/types';
import { applyDeadzone, buildSnapshot } from './mapping';
import { readPad } from './padNav';
import { NO_INSETS, TouchControls, touchLayout, type Insets, type TouchButton, type TouchLayout } from './touch';

export type Device = 'kbm' | 'gamepad' | 'touch';

export class InputDevices {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private mouseDx = 0;
  private mouseDy = 0;
  private prevPadButtons: readonly boolean[] = [];
  private padSeen = false;
  private pointerType = 'mouse';
  readonly touch = new TouchControls();
  /** Safe-area insets in CSS px, supplied by the composition root. */
  insets: Insets = NO_INSETS;
  device: Device = window.matchMedia('(pointer: coarse)').matches ? 'touch' : 'kbm';
  /** Saved settings (01 §1.8). */
  sensitivity = 1;
  invertY = false;
  /** false: the shield key or button toggles instead of being held. Touch always toggles. */
  holdToShield = true;
  /** false: a right click toggles aiming, so a one-button trackpad can still fire. Mouse only. */
  holdToAim = false;
  private aimLatched = false;
  /** The sortie has a limited strike, so touch shows its button. */
  ultimate = false;
  /** Touch buttons with nothing behind them in this loadout. */
  hidden: readonly TouchButton[] = [];
  private shieldLatched = false;
  private shieldWasDown = false;

  constructor(
    private readonly tuning: Tuning,
    private readonly bus: EventBus,
    surface: HTMLElement,
    /** Ends every listener when the sortie is left. */
    signal?: AbortSignal,
  ) {
    // A broken or exhausted shield switches the touch toggle back off.
    bus.on('magic:shieldBroken', () => this.releaseShieldToggle());
    bus.on('magic:exhausted', () => this.releaseShieldToggle());
    // Capture phase: the device is known before any other pointer or compatibility mouse handler runs.
    window.addEventListener(
      'pointerdown',
      (e) => {
        this.pointerType = e.pointerType;
        if (e.pointerType !== 'mouse') this.setDevice('touch');
      },
      { capture: true, signal },
    );
    surface.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      e.preventDefault();
      try {
        surface.setPointerCapture(e.pointerId);
      } catch (error) {
        console.warn('pointer capture failed', error);
      }
      this.touch.down(e.pointerId, e.clientX, e.clientY, this.layout());
    }, { signal });
    surface.addEventListener('pointermove', (e) => this.touch.move(e.pointerId, e.clientX, e.clientY), { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      surface.addEventListener(type, (e) => this.touch.release(e.pointerId), { signal });
    }
    window.addEventListener('keydown', (e) => {
      if (['Space', 'Digit1', 'Digit2', 'Digit3'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    }, { signal });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code), { signal });
    window.addEventListener('mousedown', (e) => {
      // Browsers may synthesise mouse events from a tap; those must not fire weapons.
      if (this.pointerType !== 'mouse') return;
      this.releaseLostButtons(e);
      if (e.button === 2 && !this.holdToAim) {
        this.setDevice('kbm');
        this.aimLatched = !this.aimLatched;
      } else this.press(`Mouse${e.button}`);
    }, { signal });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`), { signal });
    window.addEventListener('mousemove', (e) => {
      this.releaseLostButtons(e);
      if (!document.pointerLockElement) return;
      this.mouseDx += e.movementX;
      this.mouseDy += e.movementY;
      this.setDevice('kbm');
    }, { signal });
    window.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
    window.addEventListener('blur', () => this.clear(), { signal });
  }

  /** A mouseup can be lost to a system menu or another window; the next event says what is held. */
  private releaseLostButtons(e: MouseEvent): void {
    if ((e.buttons & 1) === 0) this.keys.delete('Mouse0');
    if ((e.buttons & 2) === 0) this.keys.delete('Mouse2');
  }

  private press(code: string): void {
    this.keys.add(code);
    this.pressed.add(code);
    this.setDevice('kbm');
  }

  layout(): TouchLayout {
    return touchLayout(window.innerWidth, window.innerHeight, this.insets, this.tuning.touch.stickRadiusPx, this.ultimate, this.hidden);
  }

  private setDevice(device: Device): void {
    if (device === this.device) return;
    this.device = device;
    if (device !== 'kbm') this.aimLatched = false;
    this.bus.emit('input:deviceChanged', { device });
  }

  /** One snapshot; mouse movement and press edges are consumed. */
  sample(dt: number): InputSnapshot {
    const pad = readPad();
    if (pad) {
      const dz = this.tuning.camera.stickDeadzone;
      const stick = (i: number) => applyDeadzone(pad.axes[i] ?? 0, pad.axes[i + 1] ?? 0, dz);
      const sticks = [stick(0), stick(2)].some((s) => s.x !== 0 || s.y !== 0);
      if (sticks || pad.buttons.some(Boolean)) this.setDevice('gamepad');
    }
    // A button still held from before a reload is not a new press: the first reading only records.
    if (pad && !this.padSeen) {
      this.padSeen = true;
      this.prevPadButtons = pad.buttons;
    }
    const snapshot = buildSnapshot(
      {
        keys: this.keys,
        pressed: this.pressed,
        mouseDx: this.mouseDx,
        mouseDy: this.mouseDy,
        pad,
        prevPadButtons: this.prevPadButtons,
        touch: this.touch.sample(this.tuning.touch.stickRadiusPx),
      },
      this.tuning,
      this.sensitivity,
      dt,
    );
    if (this.invertY) snapshot.lookDelta.y = -snapshot.lookDelta.y;
    if (!this.holdToShield && this.device !== 'touch') {
      // Latch on each new press.
      if (snapshot.shield && !this.shieldWasDown) this.shieldLatched = !this.shieldLatched;
      this.shieldWasDown = snapshot.shield;
      snapshot.shield = this.shieldLatched;
    }
    if (this.aimLatched) snapshot.aim = true;
    this.pressed = new Set();
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.prevPadButtons = pad?.buttons ?? [];
    return snapshot;
  }

  releaseShieldToggle(): void {
    this.touch.shieldOn = false;
    this.shieldLatched = false;
  }

  clear(): void {
    this.shieldLatched = false;
    this.shieldWasDown = false;
    this.aimLatched = false;
    this.keys.clear();
    this.pressed.clear();
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.touch.clear();
  }
}
