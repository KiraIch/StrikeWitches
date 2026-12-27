import { describe, expect, it } from 'vitest';
import { freeBaseline, wrapLines, type Rect } from '../../src/ui/hud/layout';

/** Full-width characters are 13 wide, the rest 7. */
const widthOf = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) < 128 ? 7 : 13), 0);

describe('wrapping of HUD text', () => {
  const text = '固有魔法「直感」：按 V 發動，持續 12.5 秒內敵人的攻擊預兆提早顯示，並且完美閃避的時限變長。';

  it('keeps every character and the width at any width', () => {
    for (let width = 60; width < 800; width += 7) {
      const lines = wrapLines(text, widthOf, width);
      expect(lines.join('')).toBe(text);
      for (const line of lines) expect(widthOf(line), line).toBeLessThanOrEqual(width);
    }
  });

  it('never starts a line with a closing mark, splits a number, or leaves the full stop alone', () => {
    for (let width = 60; width < 800; width += 7) {
      const lines = wrapLines(text, widthOf, width);
      for (const line of lines) expect(line).not.toMatch(/^[，。、：」]|「$/u);
      expect(lines.some((line) => line.includes('12.5'))).toBe(true);
      if (lines.length > 1 && width >= 200) expect([...lines[lines.length - 1]!].length).toBeGreaterThan(2);
    }
  });

  it('leaves a line that fits alone', () => {
    expect(wrapLines('短句。', widthOf, 200)).toEqual(['短句。']);
    expect(wrapLines('', widthOf, 200)).toEqual(['']);
  });
});

describe('labels in the field', () => {
  it('takes the next height when another label is there, and none when all are taken', () => {
    const placed: Rect[] = [];
    expect(freeBaseline(placed, 100, 40, 11, [50, 80])).toBe(50);
    expect(freeBaseline(placed, 110, 40, 11, [52, 80])).toBe(80);
    expect(freeBaseline(placed, 105, 40, 11, [51, 79])).toBeNull();
    expect(freeBaseline(placed, 300, 40, 11, [51, 79])).toBe(51);
    expect(placed).toHaveLength(3);
  });
});
