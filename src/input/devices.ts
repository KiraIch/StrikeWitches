/** Browser listeners. Keyboard/mouse, gamepad and touch are merged, so switching needs no reload. */
import type { EventBus } from '../core/eventBus';
import type { InputSnapshot, Tuning } from '../core/types';
import { applyDeadzone, buildSnapshot, type PadState } from './mapping';
import { NO_INSETS, TouchControls, touchLayout, type Insets, type TouchLayout } from './touch';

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
  /** Mouse sensitivity; becomes a saved setting in Phase 4. */
  sensitivity = 1;

  constructor(
    private readonly tuning: Tuning,
    private readonly bus: EventBus,
    surface: HTMLElement,
  ) {
    // A broken or exhausted shield switches the touch toggle back off.
    bus.on('magic:shieldBroken', () => (this.touch.shieldOn = false));
    bus.on('magic:exhausted', () => (this.touch.shieldOn = false));
    // Capture phase: the device is known before any other pointer or compatibility mouse handler runs.
    window.addEventListener(
      'pointerdown',
      (e) => {
        this.pointerType = e.pointerType;
        if (e.pointerType !== 'mouse') this.setDevice('touch');
      },
      true,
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
    });
    surface.addEventListener('pointermove', (e) => this.touch.move(e.pointerId, e.clientX, e.clientY));
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      surface.addEventListener(type, (e) => this.touch.release(e.pointerId));
    }
    window.addEventListener('keydown', (e) => {
      if (['Space', 'Digit1', 'Digit2', 'Digit3'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('mousedown', (e) => {
      // Browsers may synthesise mouse events from a tap; those must not fire weapons.
      if (this.pointerType === 'mouse') this.press(`Mouse${e.button}`);
    });
    window.addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    window.addEventListener('mousemove', (e) => {
      if (!document.pointerLockElement) return;
      this.mouseDx += e.movementX;
      this.mouseDy += e.movementY;
      this.setDevice('kbm');
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('blur', () => this.clear());
  }

  private press(code: string): void {
    this.keys.add(code);
    this.pressed.add(code);
    this.setDevice('kbm');
  }

  layout(): TouchLayout {
    return touchLayout(window.innerWidth, window.innerHeight, this.insets, this.tuning.touch.stickRadiusPx);
  }

  private setDevice(device: Device): void {
    if (device === this.device) return;
    this.device = device;
    this.bus.emit('input:deviceChanged', { device });
  }

  private readPad(): PadState | null {
    const pad = navigator.getGamepads?.().find((p) => p?.connected && p.mapping === 'standard');
    if (!pad) return null;
    return { axes: pad.axes, buttons: pad.buttons.map((b) => b.pressed || b.value > 0.5) };
  }

  /** One snapshot; mouse movement and press edges are consumed. */
  sample(dt: number): InputSnapshot {
    const pad = this.readPad();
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
    this.pressed = new Set();
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.prevPadButtons = pad?.buttons ?? [];
    return snapshot;
  }

  clear(): void {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.touch.clear();
  }
}
