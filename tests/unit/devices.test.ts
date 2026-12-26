/** Mouse, trackpad and keyboard event sequences through the real InputDevices. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../src/core/eventBus';
import { InputDevices } from '../../src/input/devices';
import { registry } from './helpers';

const listeners = new Map<string, ((e: object) => void)[]>();
const target = {
  addEventListener: (type: string, run: (e: object) => void) => listeners.set(type, [...(listeners.get(type) ?? []), run]),
};
const emit = (type: string, event: object = {}) => listeners.get(type)?.forEach((run) => run(event));
/** `buttons` is the mask of what is held after the event, as browsers report it. */
const down = (button: number, buttons: number) => emit('mousedown', { button, buttons });
const up = (button: number, buttons: number) => emit('mouseup', { button, buttons });
const rightClick = () => {
  down(2, 2);
  up(2, 0);
};

beforeEach(() => {
  listeners.clear();
  vi.stubGlobal('window', { ...target, matchMedia: () => ({ matches: false }), innerWidth: 812, innerHeight: 375 });
  vi.stubGlobal('document', { pointerLockElement: null });
  vi.stubGlobal('navigator', { getGamepads: () => [] });
});
afterEach(() => vi.unstubAllGlobals());

const make = () => {
  const devices = new InputDevices(registry.tuning, new EventBus(), target as unknown as HTMLElement);
  const read = () => {
    const s = devices.sample(1 / 60);
    return [s.aim, s.firePrimary];
  };
  return { devices, read };
};

describe('aiming with one physical button', () => {
  it('toggles on a right click and fires with the left button meanwhile', () => {
    const { read } = make();
    rightClick();
    expect(read()).toEqual([true, false]);
    down(0, 1);
    expect(read()).toEqual([true, true]);
    expect(read()).toEqual([true, true]);
    up(0, 0);
    expect(read()).toEqual([true, false]);
    rightClick();
    expect(read()).toEqual([false, false]);
  });

  it('is released by pause, blur and a new sortie', () => {
    const { devices, read } = make();
    rightClick();
    devices.clear();
    expect(read()).toEqual([false, false]);
    rightClick();
    emit('blur');
    expect(read()).toEqual([false, false]);
    rightClick();
    expect(make().read()).toEqual([false, false]);
  });

  it('keeps a mouse chord and the J key firing', () => {
    const { devices, read } = make();
    devices.holdToAim = true;
    down(2, 2);
    down(0, 3);
    expect(read()).toEqual([true, true]);
    up(0, 2);
    up(2, 0);
    expect(read()).toEqual([false, false]);
    emit('keydown', { code: 'KeyJ', preventDefault: () => undefined });
    expect(read()).toEqual([false, true]);
    emit('keyup', { code: 'KeyJ' });
    expect(read()).toEqual([false, false]);
  });

  it('frees a button whose mouseup never arrived', () => {
    const { devices, read } = make();
    devices.holdToAim = true;
    down(2, 2);
    expect(read()).toEqual([true, false]);
    emit('mousemove', { buttons: 0, movementX: 0, movementY: 0 });
    expect(read()).toEqual([false, false]);
  });
});
