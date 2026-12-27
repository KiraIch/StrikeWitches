import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetLibrary } from '../../src/assets/library';
import { createRecipes } from '../../src/assets/procedural';
import { PITCH, UnitPreview } from '../../src/render/unitPreview';
import type { UnitView } from '../../src/ui/screens/unitViewer';
import { registry } from './helpers';

const library = () => new AssetLibrary(registry.assets, undefined, undefined, undefined, createRecipes(registry.visuals));

class Canvas extends EventTarget {
  clientWidth = 234;
  clientHeight = 126;
  setPointerCapture() {}
}

let frames: Map<number, FrameRequestCallback>;
let seen: (visible: boolean) => void;
let observed: number;

/** Runs the frames asked for so far, each `stepMs` after the one before. */
let now = 0;
function run(count: number, stepMs = 16): void {
  for (let i = 0; i < count; i++) {
    now += stepMs;
    const due = [...frames.values()];
    frames.clear();
    due.forEach((f) => f(now));
  }
}

function fakeRenderer() {
  const calls = { render: 0, dispose: 0, lost: 0 };
  let last: [THREE.Scene, THREE.PerspectiveCamera] | null = null;
  const renderer = {
    setPixelRatio() {},
    setSize() {},
    render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
      calls.render++;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      last = [scene, camera];
    },
    dispose: () => calls.dispose++,
    forceContextLoss: () => calls.lost++,
  } as unknown as THREE.WebGLRenderer;
  return { renderer, calls, last: () => last! };
}

beforeEach(() => {
  frames = new Map();
  observed = 0;
  now = 0;
  let id = 0;
  vi.stubGlobal('window', Object.assign(new EventTarget(), { devicePixelRatio: 1 }));
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => (frames.set(++id, f), id));
  vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      seen = (visible) => callback([{ isIntersecting: visible }]);
    }
    observe() {
      observed++;
    }
    disconnect() {
      observed--;
    }
  });
});
afterEach(() => vi.unstubAllGlobals());

const open = (still = false) => {
  const fake = fakeRenderer();
  const canvas = new Canvas();
  const assets = library();
  return { ...fake, canvas, assets, preview: new UnitPreview(canvas as unknown as HTMLCanvasElement, fake.renderer, assets, still) };
};

describe('flight unit preview', () => {
  it('draws only while its canvas is on screen', () => {
    const { preview, calls } = open();
    preview.show(registry.strikers[0]!.visualId);
    expect(frames.size).toBe(0);
    seen(true);
    run(3);
    expect(calls.render).toBe(3);
    seen(false);
    run(3);
    expect(calls.render).toBe(3);
    expect(frames.size).toBe(0);
    preview.dispose();
  });

  it('keeps both units of every machine inside the frame through a whole turn', () => {
    const { preview, last } = open();
    seen(true);
    const corner = new THREE.Vector3();
    for (const visualId of new Set(registry.strikers.map((s) => s.visualId))) {
      preview.show(visualId);
      for (let step = 0; step < 6; step++) {
        run(1, 100);
        const [scene, camera] = last();
        const hulls: THREE.Object3D[] = [];
        scene.traverse((node) => node.name === 'hull' && hulls.push(node));
        expect(hulls, visualId).toHaveLength(2);
        const [left, right] = hulls.map((h) => new THREE.Box3().setFromObject(h, true)) as [THREE.Box3, THREE.Box3];
        for (const box of [left, right]) {
          for (let i = 0; i < 8; i++) {
            corner.set(i & 1 ? box.min.x : box.max.x, i & 2 ? box.min.y : box.max.y, i & 4 ? box.min.z : box.max.z).project(camera);
            // The box is wider than the shape in it, so a corner may stick out a little.
            expect(Math.abs(corner.x), visualId).toBeLessThan(1.05);
            expect(Math.abs(corner.y), visualId).toBeLessThan(1.2);
          }
        }
      }
    }
    preview.dispose();
  });

  it('builds only the unit that is wanted when the next frame comes', () => {
    const { preview, assets } = open();
    const node = vi.spyOn(assets, 'node');
    seen(true);
    for (const s of registry.strikers.slice(0, 5)) preview.show(s.visualId);
    run(1);
    expect(node.mock.calls.map(([id]) => id)).toEqual(Array(2).fill(registry.strikers[4]!.visualId));
    preview.dispose();
  });

  it('turns under the finger, keeps vertical touches for the panel, and stands still with reduced motion', () => {
    const { preview, canvas, calls, last } = open(true);
    preview.show(registry.strikers[0]!.visualId);
    seen(true);
    run(5);
    expect(calls.render).toBe(1);
    const height = () => {
      const p = last()[1].position;
      return Math.asin(p.y / p.length());
    };
    const drag = (pointerType: string, x: number, y: number) => {
      const at = (type: string, clientX: number, clientY: number) => canvas.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType, clientX, clientY }));
      at('pointerdown', 0, 0);
      at('pointermove', x, y);
      at('pointerup', x, y);
      run(1);
    };
    const table = () => (last()[0].children.find((c) => c instanceof THREE.Group) as THREE.Group).rotation.y;
    const before = table();
    drag('touch', 40, 60);
    expect(table()).toBeGreaterThan(before);
    expect(height()).toBeCloseTo(PITCH.start);
    drag('mouse', 0, 9999);
    expect(height()).toBeCloseTo(PITCH.max);
    preview.dispose();
  });

  it('gives back the context, the nodes and every frame', () => {
    const { preview, calls, assets } = open();
    const release = vi.spyOn(assets, 'release');
    preview.show(registry.strikers[0]!.visualId);
    seen(true);
    run(2);
    preview.dispose();
    expect(calls).toMatchObject({ dispose: 1, lost: 1 });
    expect(release).toHaveBeenCalledTimes(2);
    expect(frames.size).toBe(0);
    expect(observed).toBe(0);
  });

  it('is simply absent without WebGL', () => {
    const canvas = Object.assign(new Canvas(), { getContext: () => null });
    expect(UnitPreview.open(canvas as unknown as HTMLCanvasElement, library())).toBeNull();
    expect(observed).toBe(0);
  });
});

describe('unit viewer in the panel', () => {
  const element = () => ({ hidden: false, className: '', children: [] as unknown[], setAttribute() {}, replaceChildren(...c: unknown[]) { this.children = c; }, append() {} });
  const settle = () => new Promise((done) => setTimeout(done));

  async function viewer(answer: () => Promise<UnitView | null>) {
    vi.stubGlobal('document', { createElement: element });
    vi.stubGlobal('HTMLButtonElement', class {});
    const { UnitViewer } = await import('../../src/ui/screens/unitViewer');
    const opened = vi.fn(answer);
    return { opened, viewer: new UnitViewer(opened) };
  }

  it('opens once, shows the latest choice and closes with the page', async () => {
    const view = { show: vi.fn(), dispose: vi.fn() };
    const { viewer: v, opened } = await viewer(async () => view);
    v.show('a');
    v.show('b');
    expect(v.box.hidden).toBe(true);
    await settle();
    expect(opened).toHaveBeenCalledTimes(1);
    expect(view.show.mock.calls).toEqual([['b']]);
    expect(v.box.hidden).toBe(false);
    v.show(null);
    expect(view.dispose).toHaveBeenCalledTimes(1);
    expect(v.box.hidden).toBe(true);
  });

  it('throws away a view that arrives after the page was left', async () => {
    const view = { show: vi.fn(), dispose: vi.fn() };
    const { viewer: v } = await viewer(async () => view);
    v.show('a');
    v.show(null);
    await settle();
    expect(view.dispose).toHaveBeenCalledTimes(1);
    expect(view.show).not.toHaveBeenCalled();
    expect(v.box.hidden).toBe(true);
  });

  it('stays hidden and stops asking without WebGL, but tries again after a failed download', async () => {
    const none = await viewer(async () => null);
    none.viewer.show('a');
    await settle();
    none.viewer.show(null);
    none.viewer.show('a');
    await settle();
    expect(none.opened).toHaveBeenCalledTimes(1);
    expect(none.viewer.box.hidden).toBe(true);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = await viewer(() => Promise.reject(new Error('offline')));
    failing.viewer.show('a');
    await settle();
    failing.viewer.show('b');
    expect(failing.opened).toHaveBeenCalledTimes(1);
    failing.viewer.show(null);
    failing.viewer.show('b');
    await settle();
    expect(failing.opened).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
