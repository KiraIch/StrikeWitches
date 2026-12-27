import { describe, expect, it } from 'vitest';
import { canvasClicked, pointerLockChanged, type PointerHost } from '../../src/app/pointerControl';
import type { GameMode } from '../../src/core/types';

function host(mode: GameMode, locked: boolean, over = false) {
  const calls: string[] = [];
  const h: PointerHost = {
    mode: () => mode,
    over: () => over,
    locked: () => locked,
    requestLock: () => calls.push('requestLock'),
    pause: () => calls.push('pause'),
    resume: () => calls.push('resume'),
  };
  return { h, calls };
}

describe('canvas click', () => {
  it('does nothing while the lock is held, so held input survives', () => {
    const { h, calls } = host('SORTIE', true);
    canvasClicked(h);
    expect(calls).toEqual([]);
  });

  it.each(['PAUSED', 'SORTIE'] as const)('%s without a lock only requests it', (mode) => {
    const { h, calls } = host(mode, false);
    canvasClicked(h);
    expect(calls).toEqual(['requestLock']);
  });
});

describe('once the mission has its result', () => {
  it('giving up the lock does not put the pause screen over the result banner', () => {
    const { h, calls } = host('SORTIE', false, true);
    pointerLockChanged(h);
    expect(calls).toEqual([]);
  });

  it('a click, such as fire still being pressed, does not take the pointer again', () => {
    const { h, calls } = host('SORTIE', false, true);
    canvasClicked(h);
    expect(calls).toEqual([]);
  });
});

describe('pointer lock change', () => {
  it.each([
    ['PAUSED', true, ['resume']],
    ['SORTIE', true, []],
    ['SORTIE', false, ['pause']],
    ['PAUSED', false, ['pause']],
  ] as const)('%s, locked=%s', (mode, locked, expected) => {
    const { h, calls } = host(mode, locked);
    pointerLockChanged(h);
    expect(calls).toEqual(expected);
  });
});
