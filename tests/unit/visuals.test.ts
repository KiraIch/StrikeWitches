import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { disposeObject } from '../../src/assets/library';
import { createRecipes } from '../../src/assets/procedural';
import { triangles } from '../../src/assets/procedural/geometry';
import { facetPixels, glowMaterial, releaseShared, solidMaterial } from '../../src/assets/procedural/materials';
import { plateGeometry } from '../../src/assets/procedural/neuroi';
import { EventBus } from '../../src/core/eventBus';
import { WitchView } from '../../src/render/witchView';
import { Particles } from '../../src/vfx/particles';
import { NO_INSETS, touchLayout, type TouchControls } from '../../src/input/touch';
import { Hud } from '../../src/ui/hud/hud';
import { desktopPanels, touchPanels, type Rect } from '../../src/ui/hud/layout';
import { ICONS } from '../../src/ui/hud/theme';
import { Degrader, FRAME_CAP_SEC, MAX_DEGRADE_STAGE } from '../../src/render/degrade';
import { SceneView } from '../../src/render/scene';
import { registry } from './helpers';

vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: class {
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  },
}));

const { visuals } = registry;
const recipes = createRecipes(visuals);
const meshes = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.traverse((n) => {
    if ((n as THREE.Mesh).geometry) out.push(n as THREE.Mesh);
  });
  return out;
};
const positions = (root: THREE.Object3D) => meshes(root).flatMap((m) => Array.from(m.geometry.getAttribute('position').array));

describe('procedural models', () => {
  const groups = [
    { list: visuals.characters, triangles: 2700, draws: 11 },
    { list: visuals.strikers, triangles: 650, draws: 3 },
    { list: visuals.weapons, triangles: 700, draws: 2 },
    { list: visuals.ships, triangles: 900, draws: 1 },
  ];

  it.each(groups)('builds finite geometry inside its budget', (group) => {
    for (const { assetId } of group.list) {
      const node = recipes(assetId)!;
      expect(positions(node).every(Number.isFinite), assetId).toBe(true);
      expect(meshes(node).length, assetId).toBeLessThanOrEqual(group.draws);
      expect(triangles(node), assetId).toBeGreaterThan(0);
      expect(triangles(node), assetId).toBeLessThanOrEqual(group.triangles);
      expect(positions(recipes(assetId)!), assetId).toEqual(positions(node));
      disposeObject(node);
    }
  });

  it('keeps each ship in one piece inside its 12 x 10 x 80 m box', () => {
    for (const { assetId } of visuals.ships) {
      const node = recipes(assetId)!;
      const bounds = new THREE.Box3().setFromObject(node);
      for (const [axis, half] of [['x', 6.051], ['y', 5.001], ['z', 40]] as const) {
        expect(bounds.min[axis], axis).toBeGreaterThanOrEqual(-half);
        expect(bounds.max[axis], axis).toBeLessThanOrEqual(half);
      }
      // The bow reaches back to the front of the hull box at z = -25.
      expect(bounds.min.z).toBeLessThan(-39);
      const p = meshes(node)[0]!.geometry.getAttribute('position');
      const behindBow = Array.from({ length: p.count }, (_, i) => p.getZ(i)).filter((z) => z < -24.9 && z > -26);
      expect(behindBow.length).toBeGreaterThan(0);
      disposeObject(node);
    }
  });

  it('gives each idle habit its own look', () => {
    const habits = ['still', 'reach', 'calibrate', 'tucked', 'tilt'];
    const character = registry.characters[0]!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus());
    const looks = habits.map((habit) => {
      const body = new THREE.Group();
      body.add(recipes(character.visualId)!);
      const gun = new THREE.Group();
      const view = new WitchView(body, [], [gun], null, habit, 0, 0.4);
      for (let i = 0; i < 33; i++) view.update(world, 1 / 60);
      const arm = body.getObjectByName('armL')!.rotation;
      return [arm.x, arm.z, gun.rotation.x, body.quaternion.z].map((n) => n.toFixed(4)).join();
    });
    expect(new Set(looks).size).toBe(habits.length);
    releaseShared();
  });

  it('gives every character a different head, back and shoulder outline', () => {
    const outlines = visuals.characters.map((c) => `${c.headgear}|${c.pack}|${c.shoulderM}`);
    expect(new Set(outlines).size).toBe(outlines.length);
    expect(new Set(visuals.characters.map((c) => c.headgear)).size).toBe(visuals.characters.length);
  });

  it('leaves shared materials alive until they are released', () => {
    const node = recipes(visuals.weapons[0]!.assetId)!;
    const dispose = vi.spyOn(THREE.Material.prototype, 'dispose');
    disposeObject(node);
    expect(dispose).not.toHaveBeenCalled();
    const made = [solidMaterial(), glowMaterial()];
    releaseShared();
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(solidMaterial()).not.toBe(made[0]);
    dispose.mockRestore();
    releaseShared();
  });

  it('draws the same glow mask every time', () => {
    expect(facetPixels()).toEqual(facetPixels());
  });
});

/** Share of the box face covered when the mesh is projected along one axis. */
function coverage(geometry: THREE.BufferGeometry, size: readonly number[], u: number, v: number): number {
  const p = geometry.getAttribute('position');
  const cells = 48;
  let covered = 0;
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const x = ((i + 0.5) / cells - 0.5) * size[u]!;
      const y = ((j + 0.5) / cells - 0.5) * size[v]!;
      for (let t = 0; t < p.count; t += 3) {
        const at = (k: number) => [p.getComponent(t + k, u), p.getComponent(t + k, v)] as const;
        const [a, b, c] = [at(0), at(1), at(2)];
        const side = (s: readonly [number, number], e: readonly [number, number]) => (e[0] - s[0]) * (y - s[1]) - (e[1] - s[1]) * (x - s[0]);
        const d = [side(a, b), side(b, c), side(c, a)];
        if (d.some((n) => n !== 0) && (d.every((n) => n >= 0) || d.every((n) => n <= 0))) {
          covered++;
          break;
        }
      }
    }
  }
  return covered / (cells * cells);
}

describe('enemy hulls', () => {
  it('cover their collision box and barely stick out of it', () => {
    for (const enemy of registry.enemies) {
      const look = visuals.enemies.find((l) => l.assetId === enemy.visualId)!;
      for (const plate of enemy.plates.filter((p) => p.shape !== 'sphere')) {
        const geometry = plateGeometry(look, plate.sizeM);
        for (const [u, v] of [[0, 1], [2, 1], [0, 2]] as const) {
          expect(coverage(geometry, plate.sizeM, u, v), `${enemy.id} ${u}${v}`).toBeGreaterThanOrEqual(0.85);
        }
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox!;
        for (const [i, key] of (['x', 'y', 'z'] as const).entries()) {
          const slack = Math.min(plate.sizeM[i]! * 0.03, 0.4) + 1e-6;
          expect(max[key]).toBeLessThanOrEqual(plate.sizeM[i]! / 2 + slack);
          expect(min[key]).toBeGreaterThanOrEqual(-plate.sizeM[i]! / 2 - slack);
        }
        geometry.dispose();
      }
    }
  });
});

describe('reduced flashing and kills', () => {
  it.each([false, true])('reduceFlashes=%s swaps materials without new shader variants and hides the disguise', (reduceFlashes) => {
    vi.stubGlobal('window', { innerWidth: 667, innerHeight: 375, devicePixelRatio: 2, addEventListener() {}, removeEventListener() {} });
    const character = registry.characters[0]!;
    const enemy = registry.enemies.find((e) => e.traits.disguise)!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
      spawns: [{ enemyId: enemy.id, position: { x: 0, y: 600, z: -300 } }],
    });
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const emit = vi.spyOn(Particles.prototype, 'emit');
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world, { reduceFlashes });
    world.enemies[0]!.disguised = true;
    view.render(world, 1, 1 / 60);
    view.showSwing({ x: 0, y: 600, z: 0 }, { x: 0, y: 0, z: -1 }, 6, 120);
    world.enemies.length = 0;
    view.render(world, 1, 1 / 60);
    const objects = added.mock.calls.flat();
    const transparent = objects
      .filter((o) => o instanceof THREE.Group)
      .flatMap(meshes)
      .filter((m) => m.geometry.getAttribute('uv') && m.geometry.getAttribute('color'))
      .map((m) => m.material as THREE.Material);
    // A version bump would mean a recompile on the kill.
    expect(transparent.every((m) => m.version === 0)).toBe(true);
    const disguise = objects.find((o) => o instanceof THREE.Group && o.children[0] instanceof THREE.Mesh && o.children[0].geometry instanceof THREE.IcosahedronGeometry && o.children.length === 5);
    expect(disguise?.visible).toBe(false);
    const burst = emit.mock.calls.map((c) => c[1]).find((b) => b.life === 1.2)!;
    expect(burst.count).toBe(reduceFlashes ? 20 : 50);
    view.dispose();
    added.mockRestore();
    emit.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('HUD boards', () => {
  const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const apart = (rects: Rect[]) => rects.forEach((a, i) => rects.slice(i + 1).forEach((b) => expect(overlap(a, b), JSON.stringify([a, b])).toBe(false)));

  it.each([
    [812, 375, NO_INSETS],
    [812, 375, { top: 0, right: 44, bottom: 21, left: 44 }],
    [667, 375, NO_INSETS],
  ])('keeps the touch boards clear of each other and of every button at %ix%i', (w, h, insets) => {
    const boards = Object.values(touchPanels(w, insets, 5));
    apart(boards);
    for (const button of Object.values(touchLayout(w, h, insets, 56, true).buttons)) {
      for (const r of boards) {
        const dx = button.x - Math.max(r.x, Math.min(button.x, r.x + r.w));
        const dy = button.y - Math.max(r.y, Math.min(button.y, r.y + r.h));
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(button.r);
      }
    }
  });

  it.each([
    [1280, 720],
    [1920, 1080],
    [812, 375],
    [667, 375],
  ])('keeps the desktop boards apart and on screen at %ix%i', (w, h) => {
    const boards = Object.values(desktopPanels(w, h, 2, true, true));
    apart(boards);
    for (const r of boards) expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h).toBe(true);
  });

  it('draws every touch symbol and a whole frame without a real canvas', () => {
    expect(Object.values(ICONS).every((strokes) => strokes.flat(2).every((n) => Number.isFinite(n) && Math.abs(n) <= 1.1))).toBe(true);
    vi.stubGlobal('window', { innerWidth: 667, innerHeight: 375, devicePixelRatio: 1 });
    const drawn: string[] = [];
    const ctx = new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => drawn.push(text) : () => {}), set: () => true });
    const hud = new Hud({ getContext: () => ctx } as unknown as HTMLCanvasElement, registry);
    const character = registry.characters[0]!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus());
    const marker = { x: 300, y: 200, visible: true };
    const controls = { heldButtons: () => new Set(['fire']), stickView: () => null } as unknown as TouchControls;
    for (const touch of [null, { layout: touchLayout(667, 375, NO_INSETS, 56), controls, insets: NO_INSETS }]) {
      hud.draw(world, 'SORTIE', marker, 'label', 'mouse', 2, touch, [], { lock: null, lead: marker, cores: [marker] });
      hud.draw(world, 'PAUSED', marker, 'label', 'mouse', 2, touch, [], { lock: null, lead: null, cores: [] });
    }
    expect(drawn).toContain('射擊');
    vi.unstubAllGlobals();
  });
});

describe('auto degrade', () => {
  const run = (degrader: Degrader, frameSec: number, seconds: number) => {
    for (let t = 0; t < seconds; t += frameSec) degrader.push(frameSec);
  };

  it('steps down only while frames stay slow, one step at a time, and never back', () => {
    const degrader = new Degrader(20);
    run(degrader, 1 / 60, 20);
    expect(degrader.stage).toBe(0);
    const slow = new Degrader(20);
    run(slow, 0.03, 3.5);
    expect(slow.stage).toBe(1);
    run(degrader, 0.03, 60);
    expect(degrader.stage).toBe(MAX_DEGRADE_STAGE);
    run(degrader, 1 / 60, 30);
    expect(degrader.stage).toBe(MAX_DEGRADE_STAGE);
  });

  it('ignores the single huge frame after a hidden tab', () => {
    const degrader = new Degrader(20);
    for (let i = 0; i < 100; i++) degrader.push(FRAME_CAP_SEC);
    expect(degrader.stage).toBe(0);
  });
});

describe('a sortie with procedural art', () => {
  it('renders every mission and releases its geometry each time', () => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 2, addEventListener() {}, removeEventListener() {} });
    const geometries = new Set<THREE.BufferGeometry>();
    let disposed = 0;
    const character = registry.characters[0]!;
    for (const mission of registry.missions) {
      // Listen as things are added, so wrecks freed mid-sortie are counted too.
      const add = THREE.Object3D.prototype.add;
      const added = vi.spyOn(THREE.Scene.prototype, 'add').mockImplementation(function (this: THREE.Scene, ...objects) {
        for (const root of objects) {
          root.traverse((n) => {
            const geometry = (n as Partial<THREE.Mesh>).geometry;
            if (geometry && !geometries.has(geometry)) {
              geometries.add(geometry);
              geometry.addEventListener('dispose', () => disposed++);
            }
          });
        }
        return add.apply(this, objects) as THREE.Scene;
      });
      const spawns = registry.enemies.map((e, i) => ({ enemyId: e.id, position: { x: i * 90, y: 600, z: -600 } }));
      const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), { spawns });
      const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world, { mission });
      view.render(world, 1, 1 / 60);
      // Kill everything so the wrecks are built, then let them finish.
      world.enemies.length = 0;
      for (let i = 0; i < 40; i++) view.render(world, 1, 0.1);
      view.dispose();
      added.mockRestore();
    }
    expect(disposed).toBe(geometries.size);
    vi.unstubAllGlobals();
  });
});
