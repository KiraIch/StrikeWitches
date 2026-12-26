import { describe, expect, it } from 'vitest';
import { DefeatRestart, RESTART_DELAY_MS, TapToStart } from '../../src/app/pointerControl';
import { shieldRefused } from '../../src/app/shieldToggle';
import { touchHud } from '../../src/ui/hud/layout';
import { buildSnapshot } from '../../src/input/mapping';
import { hitButton, NO_INSETS, TouchControls, touchLayout, type TouchButton } from '../../src/input/touch';
import { input, registry, sim, forward } from './helpers';

const { tuning } = registry;
const R = tuning.touch.stickRadiusPx;
const layout = touchLayout(812, 375, NO_INSETS, R);
const at = (b: TouchButton) => [layout.buttons[b].x, layout.buttons[b].y] as const;

const snapshot = (touch: TouchControls) =>
  buildSnapshot(
    { keys: new Set(), pressed: new Set(), mouseDx: 0, mouseDy: 0, pad: null, prevPadButtons: [], touch: touch.sample(R) },
    tuning,
    1,
    1 / 60,
  );

describe('touch layout', () => {
  it.each([
    [812, 375, NO_INSETS],
    [812, 375, { top: 0, right: 44, bottom: 21, left: 44 }],
    [667, 375, NO_INSETS],
  ])('%i x %i keeps every button on screen without overlap', (w, h, insets) => {
    const circles = Object.values(touchLayout(w, h, insets, R).buttons);
    for (const c of circles) {
      expect(c.x - c.r).toBeGreaterThanOrEqual(insets.left);
      expect(c.x + c.r).toBeLessThanOrEqual(w - insets.right);
      expect(c.y - c.r).toBeGreaterThanOrEqual(insets.top);
      expect(c.y + c.r).toBeLessThanOrEqual(h - insets.bottom);
    }
    circles.forEach((a, i) =>
      circles.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r)),
    );
  });

  it('finds each button at its centre and nothing in open space', () => {
    for (const name of Object.keys(layout.buttons) as TouchButton[]) {
      expect(hitButton(layout, ...at(name))).toBe(name);
    }
    expect(hitButton(layout, 450, 200)).toBeNull();
  });
});

describe('touch input mapping', () => {
  it('moves, looks and fires with three fingers at once', () => {
    const t = new TouchControls();
    t.down(1, 100, 250, layout);
    t.down(2, 450, 180, layout);
    t.down(3, ...at('boost'), layout);
    t.move(1, 100, 250 - R * 2);
    t.move(2, 460, 170);
    const s = snapshot(t);
    expect(s.move.x).toBeCloseTo(0);
    expect(s.move.z).toBeCloseTo(-1);
    expect(s.lookDelta.x).toBeCloseTo(10 * tuning.touch.lookDegPerPx);
    expect(s.lookDelta.y).toBeCloseTo(10 * tuning.touch.lookDegPerPx);
    expect(s.boost).toBe(true);
    // Held input persists, look movement is consumed.
    const next = snapshot(t);
    expect(next.move.z).toBeCloseTo(-1);
    expect(next.lookDelta.x).toBe(0);
    expect(next.boost).toBe(true);
  });

  it('ignores movement inside the stick dead zone', () => {
    const t = new TouchControls();
    t.down(1, 100, 250, layout);
    t.move(1, 100 + R * tuning.touch.stickDeadzone * 0.9, 250);
    expect(snapshot(t).move.x).toBe(0);
  });

  it('pointercancel releases only that finger', () => {
    const t = new TouchControls();
    t.down(1, 100, 250, layout);
    t.move(1, 100 + R, 250);
    t.down(2, ...at('fire'), layout);
    t.down(3, ...at('up'), layout);
    snapshot(t);
    t.release(1);
    t.release(2);
    const s = snapshot(t);
    expect(s.move.x).toBe(0);
    expect(s.firePrimary).toBe(false);
    expect(s.move.y).toBe(1);
    // Moving a cancelled pointer does nothing.
    t.move(2, 0, 0);
    expect(snapshot(t).lookDelta).toEqual({ x: 0, y: -0 });
  });

  it('keeps a tap that ends before the next step', () => {
    const t = new TouchControls();
    for (const [id, b] of (['fire', 'evade', 'reload', 'pause'] as const).entries()) {
      t.down(id, ...at(b), layout);
      t.release(id);
    }
    const s = snapshot(t);
    expect([s.firePrimary, s.evadePressed, s.reloadPressed, s.pausePressed]).toEqual([true, true, true, true]);
    const next = snapshot(t);
    expect([next.firePrimary, next.evadePressed, next.reloadPressed, next.pausePressed]).toEqual([false, false, false, false]);
  });

  it('turns the view while dragging from the fire button', () => {
    const t = new TouchControls();
    const [x, y] = at('fire');
    t.down(1, x, y, layout);
    t.move(1, x - 20, y);
    const s = snapshot(t);
    expect(s.firePrimary).toBe(true);
    expect(s.lookDelta.x).toBeCloseTo(-20 * tuning.touch.lookDegPerPx);
  });

  it('toggles aim on each tap and clear() resets everything', () => {
    const t = new TouchControls();
    t.down(1, ...at('aim'), layout);
    t.release(1);
    expect(snapshot(t).aim).toBe(true);
    t.down(2, ...at('aim'), layout);
    t.release(2);
    expect(snapshot(t).aim).toBe(false);
    t.down(3, ...at('aim'), layout);
    t.down(4, ...at('brake'), layout);
    t.clear();
    const s = snapshot(t);
    expect([s.aim, s.brake]).toEqual([false, false]);
  });
});

describe('tap to start', () => {
  it('resumes only for a tap that began while paused, in landscape', () => {
    const tap = new TapToStart();
    tap.down(1, 'SORTIE');
    expect(tap.up(1, 'PAUSED', true)).toBe(false);
    tap.down(2, 'PAUSED');
    expect(tap.up(2, 'PAUSED', false)).toBe(false);
    tap.down(3, 'PAUSED');
    tap.cancel(3);
    expect(tap.up(3, 'PAUSED', true)).toBe(false);
    tap.down(4, 'PAUSED');
    expect(tap.up(4, 'PAUSED', true)).toBe(true);
  });
});

describe('touch HUD readouts', () => {
  // Dual main guns plus a ranged secondary: two names and three guns.
  const WORST_ROWS = 5;

  it.each([
    [812, 375, NO_INSETS],
    [812, 375, { top: 0, right: 44, bottom: 21, left: 44 }],
    [667, 375, NO_INSETS],
    [667, 375, { top: 0, right: 44, bottom: 21, left: 44 }],
  ])('%i x %i: no button reaches into the readout areas', (w, h, insets) => {
    const areas = touchHud(w, insets, WORST_ROWS);
    for (const [name, c] of Object.entries(touchLayout(w, h, insets, R).buttons)) {
      for (const [side, r] of Object.entries(areas)) {
        const dx = c.x - Math.max(r.x, Math.min(c.x, r.x + r.w));
        const dy = c.y - Math.max(r.y, Math.min(c.y, r.y + r.h));
        expect(Math.hypot(dx, dy), `${name} over the ${side} readouts`).toBeGreaterThan(c.r);
      }
    }
  });
});

describe('toggled shield', () => {
  const tapShield = (t: TouchControls) => {
    t.down(1, ...at('shield'), layout);
    t.release(1);
  };
  /** The same write-back as the composition root. */
  const play = (s: ReturnType<typeof sim>, t: TouchControls, steps: number, patch = {}) => {
    for (let i = 0; i < steps; i++) {
      const snap = input({ shield: snapshot(t).shield, ...patch });
      s.step(snap);
      if (shieldRefused(s.world.player, snap, tuning)) t.shieldOn = false;
    }
  };

  it.each([
    ['too little MP', (w: ReturnType<typeof sim>['world']['player']) => (w.mp = 5)],
    ['a broken-shield lock', (w: ReturnType<typeof sim>['world']['player']) => (w.shieldLock = 1)],
  ])('switches off when refused by %s and does not deploy later', (_name, block) => {
    const s = sim();
    const t = new TouchControls();
    block(s.world.player);
    tapShield(t);
    play(s, t, 1);
    expect(t.shieldOn).toBe(false);
    play(s, t, 600);
    expect(s.world.player.shieldState).toBe('DOWN');
    play(s, t, 1, { move: forward, boost: true });
    expect(s.world.player.flightState).toBe('BOOST');
  });

  it('stays on when it ends a boost and then deploys', () => {
    const s = sim();
    const t = new TouchControls();
    play(s, t, 2, { move: forward, boost: true });
    tapShield(t);
    play(s, t, 12, { move: forward, boost: true });
    expect([t.shieldOn, s.world.player.shieldState, s.world.player.flightState]).toEqual([true, 'UP', 'CRUISE']);
  });
});

describe('restart after defeat', () => {
  it('ignores releases of earlier presses, early presses and other pointers', () => {
    const r = new DefeatRestart();
    r.update(false, 0);
    r.down(1, 0);
    r.update(true, 100);
    expect(r.up(1)).toBe(false);
    r.down(2, 100 + RESTART_DELAY_MS - 1);
    expect(r.up(2)).toBe(false);
    r.down(3, 100 + RESTART_DELAY_MS);
    expect(r.up(4)).toBe(false);
    r.cancel(3);
    expect(r.up(3)).toBe(false);
    r.down(5, 100 + RESTART_DELAY_MS);
    expect(r.up(5)).toBe(true);
    expect(r.ready(100 + RESTART_DELAY_MS)).toBe(true);
    r.update(false, 5000);
    expect(r.ready(9000)).toBe(false);
  });
});
