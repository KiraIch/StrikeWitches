/** Runs the real composition root with stand-ins for the DOM, the renderer and the screens. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveData, Selection } from '../../src/core/types';
import { registry } from '../unit/helpers';

const state = vi.hoisted(() => ({
  views: [] as { disposed: number; rendered: number }[],
  failView: false,
  actions: null as null | { sortie(selection: unknown, missionId: string): void },
  shown: 0,
  failures: [] as string[],
  hangar: null as null | { sortie(): { selection: unknown } },
  enemies: [] as number[],
  debriefs: [] as unknown[],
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
    zone = null;
    setMaxPixelRatio() {}
    showMuzzle() {}
    showShieldHit() {}
    showShieldBreak() {}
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
vi.mock('../../src/ui/screens/titleScreen', () => ({
  TitleScreen: class {
    constructor(_root: unknown, private readonly start: () => void) {}
    show() {
      this.start();
    }
  },
}));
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
    debrief(result: unknown) {
      state.debriefs.push(result);
    }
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
const runFrame = (now = performance.now()) => {
  const pending = [...frames.values()];
  frames.clear();
  pending.forEach((frame) => frame(now));
};
const attached = () => [win, doc, ...Object.values(elements)].reduce((n, t) => n + t.live.size, 0);

async function start(search = '', localStorage: unknown = null) {
  vi.resetModules();
  frames = new Map();
  let nextFrame = 0;
  elements = { world: element(), hud: element(), hangar: element(), title: element(), loading: element(), rotate: element(), 'safe-area': element(), error: element() };
  win = Object.assign(new Target(), {
    location: { search },
    localStorage,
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
  // The 3D part is a separate download that follows the title.
  await vi.dynamicImportSettled();
}

const firstMission = registry.missions[0]!.id;
const sortie = () => state.actions!.sortie(state.hangar!.sortie().selection as Selection, firstMission);

beforeEach(() => {
  Object.assign(state, { views: [], failView: false, shown: 0, failures: [], enemies: [], debriefs: [] });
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

  it('uses the default enemy for an unknown ?enemy= id in the development test scene', async () => {
    await start('?enemy=nobody&character=' + registry.characters[0]!.id);
    expect(state.failures).toEqual([]);
    expect(state.enemies).toEqual([1]);
    // The loading notice is gone once the sortie runs.
    expect(elements.loading).toHaveProperty('hidden', true);
  });

  it('a campaign sortie starts without enemies: the waves come from the mission', async () => {
    await start();
    sortie();
    expect(state.failures).toEqual([]);
    expect(state.enemies).toEqual([0]);
  });

  it('refuses a side story sortie that breaks its restrictions on the real path', async () => {
    await start();
    const side = registry.sideMissions[0]!;
    // The active character is not the side story's leader; the launch itself must refuse.
    state.actions!.sortie(state.hangar!.sortie().selection as Selection, side.id);
    expect(state.failures).toHaveLength(1);
    expect(state.failures[0]).toContain('出擊限定');
    expect(state.views).toHaveLength(0);
  });

  it('?mission= flies a side story with its leader and lent unit, and refuses a wrong leader', async () => {
    const side = registry.sideMissions[0]!;
    await start(`?mission=${side.id}`);
    expect(elements.error!.textContent ?? '').toBe('');
    expect(state.views).toHaveLength(1);
    await start(`?mission=${side.id}&character=karibuchi_hikari`);
    expect(elements.error!.textContent).toContain('E_LEADER_RESTRICTED');
  });

  // Smoke test of 05 §5.8 through the real composition root, the DOM and renderer being stand-ins.
  it('title, hangar, sortie, forced clear, debrief and hangar again, with the save paid', async () => {
    const stored = new Map<string, string>();
    await start('', {
      getItem: (k: string) => stored.get(k) ?? null,
      setItem: (k: string, v: string) => void stored.set(k, v),
      removeItem: (k: string) => void stored.delete(k),
    });
    const idle = attached();
    sortie();
    const dev = (win as unknown as { __sim: { simulation: { finish(s: boolean): void } } }).__sim;
    const t = performance.now();
    runFrame(t);
    dev.simulation.finish(true);
    runFrame(t + 16);
    // The banner holds for a moment; the reward is already written.
    expect(state.debriefs).toEqual([]);
    const written = () =>
      [...stored.values()].map((v) => JSON.parse(v)).sort((a, b) => b.revision - a.revision)[0] as SaveData;
    expect(written().missions[firstMission]!.clearCount).toBe(1);
    // Cleared at once with nothing fired: full time and survival, no chain, one bonus of two, so rank A.
    const reward = registry.missions[0]!.clearReward;
    expect(written().resources).toEqual({
      supplyPoints: registry.tuning.economy.startSupplyPoints + reward.supplyPoints * registry.tuning.economy.rankMulA,
      coreSalvage: reward.coreSalvage,
    });
    runFrame(t + 3000);
    expect(state.debriefs).toHaveLength(1);
    expect(state.shown).toBe(2);
    expect(frames.size).toBe(0);
    expect(attached()).toBe(idle);
    expect(console.error).not.toHaveBeenCalled();
  });
});
