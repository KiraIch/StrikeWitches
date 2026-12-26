/** Runs the real composition root with stand-ins for the DOM, the renderer and the screens. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Selection } from '../../src/core/types';

const state = vi.hoisted(() => ({
  views: [] as { disposed: number; rendered: number }[],
  failView: false,
  actions: null as null | { sortie(selection: unknown): void },
  shown: 0,
  failures: [] as string[],
  hangar: null as null | { sortie(): { selection: unknown } },
  enemies: [] as number[],
}));

vi.mock('../../src/render/scene', () => ({
  SceneView: class {
    disposed = 0;
    rendered = 0;
    nose = { x: 0, y: 0, visible: false };
    threats = [];
    lock = null;
    lead = null;
    coreMarks = [];
    constructor(...args: unknown[]) {
      if (state.failView) throw new Error('no webgl');
      state.enemies.push((args[4] as { enemies: unknown[] }).enemies.length);
      state.views.push(this);
    }
    render() {
      this.rendered++;
    }
    dispose() {
      this.disposed++;
    }
    setMaxPixelRatio() {}
    showCast() {}
    showSwing() {}
  },
}));
vi.mock('../../src/ui/hud/hud', () => ({
  Hud: class {
    pause = null;
    draw() {}
    notify() {}
    rejected() {}
  },
}));
vi.mock('../../src/ui/screens/hangar.css', () => ({}));
vi.mock('../../src/ui/screens/hangarScreen', () => ({
  HangarScreen: class {
    constructor(_root: unknown, _registry: unknown, hangar: never, actions: never) {
      state.hangar = hangar;
      state.actions = actions;
    }
    show() {
      state.shown++;
    }
    hide() {}
    loadNotice() {}
    sortieFailed(message: string) {
      state.failures.push(message);
    }
    saveFailed() {}
    saveWritten() {}
    render() {}
  },
}));

/** An EventTarget that knows how many of its listeners are still attached. */
class Target extends EventTarget {
  live = new Set<object>();
  override addEventListener(type: string, listener: never, options?: AddEventListenerOptions | boolean): void {
    const signal = typeof options === 'object' ? options.signal : undefined;
    const entry = { type };
    this.live.add(entry);
    signal?.addEventListener('abort', () => this.live.delete(entry));
    super.addEventListener(type, listener, options);
  }
}

const element = () =>
  Object.assign(new Target(), {
    style: {} as Record<string, string>,
    textContent: '',
    width: 800,
    height: 400,
    getContext: () => ({ clearRect() {} }),
  });

let frames: Map<number, FrameRequestCallback>;
let win: Target;
let doc: Target;
let elements: Record<string, ReturnType<typeof element>>;

const key = (code: string) => win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code, repeat: false }));
const runFrame = () => {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach((frame) => frame(performance.now()));
};
const attached = () => [win, doc, ...Object.values(elements)].reduce((n, t) => n + t.live.size, 0);

async function start(search = '') {
  vi.resetModules();
  frames = new Map();
  let nextFrame = 0;
  elements = { world: element(), hud: element(), hangar: element(), rotate: element(), 'safe-area': element(), error: element() };
  win = Object.assign(new Target(), {
    location: { search },
    localStorage: null,
    innerWidth: 812,
    innerHeight: 375,
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
  }) as never;
  doc = Object.assign(new Target(), {
    getElementById: (id: string) => elements[id],
    pointerLockElement: null,
    hidden: false,
  }) as never;
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  vi.stubGlobal('getComputedStyle', () => ({}));
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (frames.set(++nextFrame, f), nextFrame));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  await import('../../src/main');
}

const sortie = () => state.actions!.sortie(state.hangar!.sortie().selection as Selection);

beforeEach(() => {
  Object.assign(state, { views: [], failView: false, shown: 0, failures: [], enemies: [] });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sortie lifecycle', () => {
  it('sortie, return and sortie again leaves no listener, frame or scene behind', async () => {
    await start();
    const idle = attached();
    sortie();
    const inSortie = attached() - idle;
    expect(inSortie).toBeGreaterThan(10);
    runFrame();
    expect(frames.size).toBe(1);
    key('KeyH');
    expect(attached()).toBe(idle);
    expect(frames.size).toBe(0);
    expect(state.views[0]!.disposed).toBe(1);
    expect(state.shown).toBe(2);
    expect(elements.hud!.style.visibility).toBe('hidden');

    sortie();
    expect(attached() - idle).toBe(inSortie);
    runFrame();
    expect(frames.size).toBe(1);
    // Only the second sortie reacts.
    key('KeyH');
    expect(state.views.map((v) => v.disposed)).toEqual([1, 1]);
    expect(state.shown).toBe(3);
    expect(attached()).toBe(idle);
  });

  it('returns to the hangar with the error when the sortie cannot start', async () => {
    await start();
    const idle = attached();
    state.failView = true;
    expect(sortie).not.toThrow();
    expect(state.failures).toEqual(['no webgl']);
    expect(state.shown).toBe(2);
    expect(attached()).toBe(idle);
    expect(frames.size).toBe(0);
    expect(elements.world!.style.visibility).toBe('hidden');
    state.failView = false;
    sortie();
    expect(state.views).toHaveLength(1);
  });

  it('uses the default enemy for an unknown ?enemy= id', async () => {
    await start('?enemy=nobody');
    sortie();
    expect(state.failures).toEqual([]);
    expect(state.enemies).toEqual([1]);
  });
});
