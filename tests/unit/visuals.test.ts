import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { disposeObject } from '../../src/assets/library';
import { createRecipes } from '../../src/assets/procedural';
import { triangles } from '../../src/assets/procedural/geometry';
import { crackPixels, facetPixels, glowMaterial, releaseShared, solidMaterial } from '../../src/assets/procedural/materials';
import { plateGeometry } from '../../src/assets/procedural/neuroi';
import { ornamentGeometry } from '../../src/assets/procedural/ornament';
import { boundingRadius } from '../../src/enemy/hitbox';
import { silhouette, type ShapedLook } from '../../src/assets/procedural/silhouette';
import forms from '../fixtures/strikerForms.json';
import { EventBus } from '../../src/core/eventBus';
import { WitchView } from '../../src/render/witchView';
import { Particles } from '../../src/vfx/particles';
import { NO_INSETS, touchLayout, type TouchControls } from '../../src/input/touch';
import { Hud } from '../../src/ui/hud/hud';
import { adviceBaseline, adviceBoards, adviceColumn, centreColumn, desktopPanels, enemyLineY, touchPanels, type Rect } from '../../src/ui/hud/layout';
import { ICONS } from '../../src/ui/hud/theme';
import { Degrader, FRAME_CAP_SEC, MAX_DEGRADE_STAGE } from '../../src/render/degrade';
import { EnvironmentView } from '../../src/render/environment';
import { miasmaMaterial } from '../../src/render/landmarks';
import { SceneView } from '../../src/render/scene';
import type { EnemyState } from '../../src/core/types';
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
    { list: visuals.characters, triangles: 8000, draws: 11 },
    { list: visuals.strikers, triangles: 1400, draws: 3 },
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

  it('gives every character a different hair, ear, tail, uniform and detail outline', () => {
    const outlines = visuals.characters.map(
      (c) => `${c.hairStyle}|${c.hairColor}|${c.earType}|${c.tailType}|${c.uniformStyle}|${c.headDetail}`,
    );
    expect(new Set(outlines).size).toBe(outlines.length);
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

  it('draws the same cracks every time, with a solid corner for plain faces', () => {
    const pixels = crackPixels();
    expect(pixels).toEqual(crackPixels());
    expect([pixels[0], pixels[1], pixels[2], pixels[3]]).toEqual([255, 255, 255, 255]);
    expect(pixels.some((v) => v === 0)).toBe(true);
  });

  it('builds each model once: copies share geometry until the sortie releases it', () => {
    const { assetId } = visuals.strikers[0]!;
    const [first, second] = [meshes(recipes(assetId)!), meshes(recipes(assetId)!)];
    expect(first.map((m) => m.geometry)).toEqual(second.map((m) => m.geometry));
    expect(first[0]!.geometry).toBe(second[0]!.geometry);
    let disposed = 0;
    first[0]!.geometry.addEventListener('dispose', () => disposed++);
    disposeObject(recipes(assetId)!);
    expect(disposed).toBe(0);
    releaseShared();
    expect(disposed).toBe(1);
    expect(meshes(recipes(assetId)!)[0]!.geometry).not.toBe(first[0]!.geometry);
    releaseShared();
  });

  it('paints and equips every striker by its own category, nation and variant class', () => {
    const looks = new Map(visuals.strikers.map((l) => [l.assetId, l]));
    for (const unit of registry.strikers) {
      const look = looks.get(unit.visualId)!;
      expect([look.role, look.nation], unit.id).toEqual([unit.category, unit.nationality]);
      const special = ['unit', 'ace', 'paper'].includes(unit.variantClass ?? '');
      expect(look.mark, unit.id).toBe(special ? unit.variantClass : undefined);
    }
  });

  it('tells roles, nations and marks apart when nothing else differs', () => {
    const base = visuals.strikers[0]!;
    const build = (over: Partial<typeof base>) => {
      const node = createRecipes({ ...visuals, strikers: [{ ...base, ...over }] })(base.assetId)!;
      const colors = meshes(node).flatMap((m) => Array.from(m.geometry.getAttribute('color')?.array ?? []));
      const shape = JSON.stringify([positions(node), colors]);
      releaseShared();
      return shape;
    };
    const distinct = (all: string[]) => expect(new Set(all).size).toBe(all.length);
    distinct((['carrier', 'land_single', 'land_twin', 'jet', 'night', 'seaplane_fighter'] as const).map((role) => build({ role, isJet: role === 'jet' })));
    distinct((['fuso', 'karlsland', 'britannia', 'liberion'] as const).map((nation) => build({ nation })));
    distinct([undefined, 'unit', 'ace', 'paper'].map((mark) => build({ mark: mark as typeof base.mark })));
  });

  /** Looks with the outline of their family spelled out, as the data may do. */
  const shaped = visuals.strikers.map((look): ShapedLook => {
    const type = look.assetId.replace(/^vis\.striker\.(v_)?/, '');
    const found = forms.filter((f) => new RegExp(f.families).test(type)).map((f) => f.form as ShapedLook['form']);
    return found.length > 0 ? { ...look, form: Object.assign({}, ...found) as ShapedLook['form'] } : look;
  });
  const shapedRecipes = createRecipes({ ...visuals, strikers: shaped });

  it('takes the outline from the look, and otherwise from category, nation and layout', () => {
    const base = { ...visuals.strikers[0]!, extra: 'none', pushVanes: false };
    expect(silhouette(base)).toMatchObject({ wing: 'plain', tail: 'single', jets: null, canard: false });
    expect(silhouette({ ...base, form: { wing: 'gull' } })).toMatchObject({ wing: 'gull', tail: 'single' });
    expect(silhouette({ ...base, pushVanes: true })).toMatchObject({ wing: 'swept', canard: true });
    expect(silhouette({ ...base, role: 'liaison' }).wing).toBe('parasol');
    expect(silhouette({ ...base, isJet: true }).jets).toBe('nose');
  });

  it('carries those outlines in the data', () => {
    for (const [i, look] of visuals.strikers.entries()) expect(look.form, look.assetId).toEqual((shaped[i] as ShapedLook).form);
  });

  it('builds every family outline inside the striker budget', () => {
    for (const look of shaped.filter((l) => l.form)) {
      const node = shapedRecipes(look.assetId)!;
      expect(positions(node).every(Number.isFinite), look.assetId).toBe(true);
      expect(triangles(node), look.assetId).toBeLessThanOrEqual(1400);
      expect(meshes(node).length).toBeLessThanOrEqual(3);
    }
    releaseShared();
  });

  it('bends the wing of a gull type below its root, and hangs a night pod on one side only', () => {
    const base = visuals.strikers.find((l) => l.assetId === 'vis.striker.f4u_corsair')!;
    const night = visuals.strikers.find((l) => l.assetId === 'vis.striker.v_f4u2')!;
    // Lowest point of the wing outside the hull; +Z is up.
    const low = (id: string, side: number) => {
      const p = positions(shapedRecipes(id)!.getObjectByName('hull')!);
      let z = 0;
      for (let i = 0; i < p.length; i += 3) if (p[i]! * side > 0.12 && Math.abs(p[i + 1]!) < 0.12) z = Math.min(z, p[i + 2]!);
      return z;
    };
    for (const side of [-1, 1]) expect(low(base.assetId, side)).toBeLessThan(-0.1);
    expect(low('vis.striker.f6f_hellcat', 1)).toBeGreaterThan(-0.03);
    const reach = (id: string) => {
      const { min, max } = new THREE.Box3().setFromObject(shapedRecipes(id)!.getObjectByName('hull')!);
      return max.x + min.x;
    };
    expect(Math.abs(reach(base.assetId))).toBeLessThan(1e-6);
    const count = (side: number) => positions(shapedRecipes(night.assetId)!.getObjectByName('hull')!).filter((v, i) => i % 3 === 0 && v * side > 0.12).length;
    expect(count(1)).toBeGreaterThan(count(-1));
    releaseShared();
  });

  it('gives every mission exactly one theater', () => {
    const listed = visuals.theaters.flatMap((t) => t.missions);
    expect([...listed].sort()).toEqual([...registry.missions, ...registry.sideMissions].map((m) => m.id).sort());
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

describe('enemy ornaments', () => {
  it('that turn stay within budget and leave the hull they surround open to fire', () => {
    const adorned = registry.enemies.flatMap((enemy) => {
      const look = visuals.enemies.find((l) => l.assetId === enemy.visualId)!;
      return look.rotors ? [{ enemy, look, rotors: look.rotors }] : [];
    });
    expect(adorned.length).toBeGreaterThan(0);
    for (const { enemy, look, rotors } of adorned) {
      const half = [0, 1, 2].map((i) => Math.max(...enemy.plates.map((p) => Math.abs(p.offsetM[i]!) + p.sizeM[i]! / 2))) as [number, number, number];
      const box = half.map((h) => h * 2);
      const kinds = [...(look.ornament ? [look.ornament] : []), ...rotors.map((r) => r.ornament)];
      const parts = kinds.map((kind) => ornamentGeometry(kind, look, boundingRadius(enemy), half));
      const hull = enemy.plates.map((p) => plateGeometry(look, p.sizeM));
      const total = [...parts, ...hull].reduce((sum, g) => sum + g.getAttribute('position').count / 3, 0);
      expect(total, enemy.id).toBeLessThanOrEqual(4800);
      for (const [i, part] of parts.entries()) {
        expect(Array.from(part.getAttribute('position').array).every(Number.isFinite), kinds[i]).toBe(true);
        for (const [u, v, limit] of [[0, 1, 0.3], [2, 1, 0.3], [0, 2, 0.3]] as const) {
          expect(coverage(part, box, u, v), `${enemy.id} ${kinds[i]} ${u}${v}`).toBeLessThanOrEqual(limit);
        }
        // No corner lies inside the box, where it would look like a plate.
        const position = part.getAttribute('position');
        for (let k = 0; k < position.count; k++) {
          expect(half.some((h, axis) => Math.abs(position.getComponent(k, axis)) >= h), `${enemy.id} ${kinds[i]}`).toBe(true);
          // What turns must clear the box at every angle.
          if (rotors.some((r) => r.ornament === kinds[i]) && Math.abs(position.getZ(k)) < half[2]) {
            expect(Math.hypot(position.getX(k), position.getY(k)), `${enemy.id} ${kinds[i]}`).toBeGreaterThan(Math.hypot(half[0], half[1]));
          }
        }
      }
      [...parts, ...hull].forEach((g) => g.dispose());
    }
  });

  it('turn with the simulation clock, at the rate of the look', () => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 2, addEventListener() {}, removeEventListener() {} });
    const character = registry.characters[0]!;
    const look = visuals.enemies.find((l) => l.rotors)!;
    const enemy = registry.enemies.find((e) => e.visualId === look.assetId)!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
      spawns: [{ enemyId: enemy.id, position: { x: 0, y: 600, z: -600 } }],
    });
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world, {});
    added.mockClear();
    world.simTime = 5;
    view.render(world, 1, 1 / 60);
    const body = added.mock.calls.flat().find((o) => o instanceof THREE.Group && o.children.length > enemy.plates.length)!;
    const turned = body.children.map((c) => c.rotation.z).filter((z) => z !== 0);
    expect(turned).toEqual(look.rotors!.map((r) => 5 * THREE.MathUtils.degToRad(r.degPerSec)));
    view.dispose();
    added.mockRestore();
    vi.unstubAllGlobals();
  });
});

describe('signs of the wandering core and the mirrors', () => {
  it('one section glows, the refuge pulses during the warning, and the mirrors show only when raised', () => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 2, addEventListener() {}, removeEventListener() {} });
    const character = registry.characters[0]!;
    const wanderer = registry.enemies.find((e) => e.tactics?.shift)!;
    const mirrored = registry.enemies.find((e) => e.tactics?.mirror)!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
      spawns: [wanderer, mirrored].map((e, i) => ({ enemyId: e.id, position: { x: i * 60, y: 600, z: -300 } })),
    });
    const [a, b] = world.enemies as [EnemyState, EnemyState];
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world, {});
    added.mockClear();
    view.render(world, 1, 1 / 60);
    const [body, other] = added.mock.calls.flat().filter((o): o is THREE.Group => o instanceof THREE.Group && o.children.length > 4);
    const glow = () => wanderer.plates.map((_, i) => ((body!.children[i] as THREE.Mesh).material as THREE.MeshLambertMaterial).emissiveIntensity);
    const brightest = () => glow().flatMap((g, i) => (g > Math.min(...glow()) ? [i] : []));
    const bands = () => body!.children.filter((c) => c.visible && ((c as THREE.Mesh).material as THREE.Material).blending === THREE.AdditiveBlending).map((c) => c.position.z);
    a.coreSlot = 1;
    view.render(world, 1, 1 / 60);
    expect(brightest()).toEqual([1]);
    expect(bands()).toEqual([wanderer.plates[1]!.offsetM[2]]);
    Object.assign(a, { coreNext: 3, windupSec: 1 });
    view.render(world, 1, 1 / 60);
    expect(brightest()).toEqual([1, 3]);
    expect(bands()).toEqual([1, 3].map((i) => wanderer.plates[i]!.offsetM[2]));

    const shown = () => other!.children.filter((c) => c.visible).length;
    const before = shown();
    b.mirrorSec = 1;
    view.render(world, 1, 1 / 60);
    expect(shown()).toBe(before + 1);
    view.dispose();
    added.mockRestore();
    vi.unstubAllGlobals();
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

describe('screen-filling shaders', () => {
  it('only call functions they define, and stay free of sines and powers beyond the one of the sky', () => {
    const builtIn = new Set(['abs', 'clamp', 'distance', 'dot', 'float', 'floor', 'for', 'fract', 'if', 'inversesqrt', 'length', 'main', 'max', 'min', 'mix', 'mod', 'normalize', 'pow', 'reflect', 'smoothstep', 'sqrt', 'vec2', 'vec3', 'vec4']);
    const scene = new THREE.Scene();
    const theater = visuals.theaters.find((t) => t.nest.length > 0 && t.landCover > 0)!;
    const look = Object.values(visuals.environments)[0]!;
    new EnvironmentView(scene, look, visuals.quality.medium, false, theater, theater.nest[0]);
    const sources = [miasmaMaterial().fragmentShader];
    scene.traverse((n) => {
      const material = (n as Partial<THREE.Mesh>).material;
      if (material instanceof THREE.ShaderMaterial) sources.push(material.fragmentShader);
    });
    expect(sources.length).toBe(5);
    for (const source of sources) {
      const code = source.replace(/\/\/.*$/gm, '');
      const own = new Set([...code.matchAll(/\b(?:void|float|vec[234])\s+(\w+)\s*\(/g)].map((m) => m[1]!));
      const unknown = [...code.matchAll(/\b([a-zA-Z_]\w*)\s*\(/g)].map((m) => m[1]!).filter((name) => !own.has(name) && !builtIn.has(name));
      expect(unknown).toEqual([]);
      expect([...code.matchAll(/\bpow\(/g)].length).toBeLessThanOrEqual(1);
    }
    disposeObject(scene);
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

  it.each([
    [812, 375, NO_INSETS],
    [812, 375, { top: 0, right: 44, bottom: 21, left: 44 }],
    [667, 375, NO_INSETS],
    [896, 414, NO_INSETS],
  ])('keeps the enemy line and advice between the boards, off the sights and the buttons at %ix%i', (w, h, insets) => {
    const column = centreColumn(w, true, insets);
    const line = enemyLineY(true, insets);
    const enemies = { x: (w - column) / 2, y: line - 14, w: column, h: 44 };
    const boards = touchPanels(w, insets, 5);
    apart([enemies, boards.info, boards.vitals, boards.weapons]);
    const [advice] = adviceBoards(w, adviceColumn(w, true, insets, touchLayout(w, h, insets, 56, true).buttons.ultimate), enemies.y + enemies.h, [2]);
    expect(advice!.y + advice!.h).toBeLessThan(h / 2 - 8);
    for (const c of Object.values(touchLayout(w, h, insets, 56, true).buttons)) {
      for (const r of [enemies, advice!]) {
        const dx = c.x - Math.max(r.x, Math.min(c.x, r.x + r.w));
        const dy = c.y - Math.max(r.y, Math.min(c.y, r.y + r.h));
        expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(c.r);
      }
    }
  });

  it('stacks advice boards below the enemy line without covering each other', () => {
    const boards = adviceBoards(1280, 520, 90, [2, 1, 3]);
    apart(boards);
    expect(boards[0]!.y).toBe(90);
    boards.forEach((b, i) => {
      const lines = [2, 1, 3][i]!;
      expect(adviceBaseline(b, 0)).toBeGreaterThan(b.y + 10);
      expect(adviceBaseline(b, lines - 1)).toBeLessThan(b.y + b.h);
    });
  });

  it('leaves out touch buttons the loadout cannot use and moves no other button', () => {
    const all = touchLayout(667, 375, NO_INSETS, 56).buttons;
    const { secondary, ...rest } = all;
    expect(secondary).toBeDefined();
    expect(touchLayout(667, 375, NO_INSETS, 56, false, ['secondary']).buttons).toEqual(rest);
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

  it('tags the leader and counts down a relay node, however many enemies are nearer', () => {
    const drawn: string[] = [];
    const ctx = new Proxy({}, { get: (_, key) => (key === 'fillText' ? (text: string) => drawn.push(text) : () => {}), set: () => true });
    const hud = new Hud({ getContext: () => ctx } as unknown as HTMLCanvasElement, registry);
    let column = 0;
    hud.project = () => ({ x: 100 * ++column, y: 200, visible: true });
    const leader = registry.enemies.find((e) => e.tactics?.command)!;
    const plain = registry.enemies.find((e) => !e.tactics)!;
    const at = (actorId: string, defId: string, z: number) => ({ actorId, defId, position: { x: 0, y: 0, z }, disguised: false });
    const crowd = Array.from({ length: 6 }, (_, i) => at(`n${i}`, plain.id, 100 + i));
    const world = {
      player: { position: { x: 0, y: 0, z: 0 }, lockTargetId: null },
      mission: { events: [{ state: 'active', timer: 44.2, shotsLeft: 0, actorId: 'relay' }] },
      enemies: [...crowd, at('lead', leader.id, 900), at('relay', plain.id, 3000)],
    };
    (hud as unknown as { drawTags(w: unknown, touch: boolean): void }).drawTags(world, false);
    expect(drawn).toContain('領隊 900');
    expect(drawn).toContain('節點 45s 3000');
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
