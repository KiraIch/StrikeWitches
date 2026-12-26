import { describe, expect, it } from 'vitest';
import { Tutorial, tutorialText } from '../../src/app/tutorial';
import { registry } from './helpers';

const steps = registry.missions[0]!.tutorial!;
const quiet = { coreEnemy: false, coreExposed: false, lowAmmo: false };

describe('tutorial (09 A8)', () => {
  it('advances on the matching action or a timeout, and waits for its trigger', () => {
    const t = new Tutorial(steps);
    t.update(0.1, quiet);
    expect(t.current!.id).toBe('move');
    t.complete('evaded');
    t.complete('moved');
    t.update(0.1, quiet);
    expect(t.current!.id).toBe('hit');
    for (let i = 0; i < 4; i++) {
      t.update(14, quiet);
      t.update(0, quiet);
    }
    expect(t.current).toBeNull();
    t.update(0.1, { ...quiet, coreEnemy: true });
    expect(t.current!.id).toBe('plate');
  });

  it('words each device and shows nothing without steps (a replay)', () => {
    expect(['kbm', 'touch', 'gamepad'].map((d) => tutorialText(steps[0]!, d))).toEqual([steps[0]!.text, steps[0]!.touchText, steps[0]!.padText]);
    const t = new Tutorial([]);
    t.update(1, quiet);
    expect(t.current).toBeNull();
  });
});
