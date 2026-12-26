import { describe, expect, it } from 'vitest';
import { PAD } from '../../src/input/mapping';
import { PadNavigator } from '../../src/input/padNav';

const pad = (pressed: number[] = [], axes = [0, 0]) => ({ axes, buttons: Array.from({ length: 16 }, (_, i) => pressed.includes(i)) });

describe('gamepad menu actions', () => {
  it('ignores what is already held and reports each new press once', () => {
    const nav = new PadNavigator();
    expect(nav.sample(pad([PAD.A]))).toEqual([]);
    expect(nav.sample(pad([PAD.A]))).toEqual([]);
    expect(nav.sample(pad())).toEqual([]);
    expect(nav.sample(pad([PAD.A, PAD.RB]))).toEqual(['accept', 'nextTab']);
    expect(nav.sample(pad([PAD.A], [0, 1]))).toEqual(['down']);
    expect(nav.sample(pad([], [-1, 0]))).toEqual(['left']);
  });
});
