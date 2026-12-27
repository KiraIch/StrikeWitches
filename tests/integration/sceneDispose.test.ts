import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createSimulation } from '../../src/app/simulation';
import { EventBus } from '../../src/core/eventBus';
import { SceneView } from '../../src/render/scene';
import { registry } from '../unit/helpers';

vi.mock('three', async (load) => ({
  ...(await load<typeof import('three')>()),
  WebGLRenderer: class {
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  },
}));

describe('leaving a sortie', () => {
  it('disposes the instance buffers of every instanced mesh', () => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} });
    const dispose = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const character = registry.characters[0]!;
    const { world } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus());
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world);
    const instanced = added.mock.calls.flat().filter((o) => o instanceof THREE.InstancedMesh);
    expect(instanced.length).toBeGreaterThan(0);
    view.dispose();
    expect(dispose).toHaveBeenCalledTimes(instanced.length);
    vi.unstubAllGlobals();
  });
});

describe('reduced flashing (04 §4.4)', () => {
  it.each([
    [false, 2],
    [true, 1],
  ])('reduceFlashes=%s gives the charge line %i opacities at the same charge progress', (reduceFlashes, distinct) => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} });
    const character = registry.characters[0]!;
    const enemy = registry.enemies.find((e) => e.core)!;
    const simulation = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus(), {
      spawns: [{ enemyId: enemy.id, position: { x: 0, y: 600, z: -400 } }],
    });
    const { world } = simulation;
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world, { reduceFlashes });
    const foe = world.enemies[0]!;
    foe.attack = {
      instanceId: 1, attackId: enemy.attacks.find((a) => registry.enemyAttack(a.attackId).kind === 'beam')!.attackId,
      phase: 'CHARGE', timer: 0.25, axis: { x: 0, y: 0, z: 1 }, targetId: 'player', emitterOffsetM: { x: 0, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 }, angleDeg: 0, spinSign: 1, shotsFired: 0, cutSec: 0, cutBeams: [],
      beams: [{ origin: foe.position, direction: { x: 0, y: 0, z: 1 }, lengthM: 900 }],
    };
    const opacities = new Set<number>();
    for (const simTime of [1, 1.0625, 1.125, 1.1875]) {
      world.simTime = simTime;
      view.render(world, 1, 1 / 60);
      const beam = added.mock.calls.flat().find(
        (o) => o instanceof THREE.Mesh && o.geometry instanceof THREE.CylinderGeometry,
      ) as THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
      opacities.add(beam.material.opacity);
    }
    expect(opacities.size).toBe(distinct);
    view.dispose();
    added.mockRestore();
    vi.unstubAllGlobals();
  });
});

/** What decides which program three.js picks for a drawn object, as far as this game varies it. */
function programOf(node: THREE.Object3D, material: THREE.Material): string {
  const m = material as THREE.MeshLambertMaterial;
  return [
    m.type, node instanceof THREE.InstancedMesh, m.vertexColors, m.toneMapped, m.fog, m.flatShading, m.side === THREE.DoubleSide,
    !m.transparent && m.blending === THREE.NormalBlending, !!m.map, !!m.emissiveMap, String(m.onBeforeCompile),
    m instanceof THREE.ShaderMaterial ? m.fragmentShader : '',
  ].join('|');
}

function programsIn(scene: THREE.Object3D): Set<string> {
  const programs = new Set<string>();
  scene.traverse((node) => {
    for (const material of [(node as Partial<THREE.Mesh>).material].flat()) if (material) programs.add(programOf(node, material));
  });
  return programs;
}

describe('shaders ready at the start of a sortie', () => {
  it('no enemy brings a shader that was not there to be compiled', () => {
    vi.stubGlobal('window', { innerWidth: 812, innerHeight: 375, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} });
    const character = registry.characters[0]!;
    const { world, enemies } = createSimulation(registry, { characterId: character.id, loadout: character.defaultLoadout }, new EventBus());
    const added = vi.spyOn(THREE.Scene.prototype, 'add');
    const view = new SceneView({} as HTMLCanvasElement, registry, character.defaultLoadout, character.visualId, world);
    const scene = added.mock.contexts[0] as THREE.Scene;
    added.mockRestore();
    const ready = programsIn(scene);
    for (const enemy of registry.enemies) enemies.spawn(enemy.id, { x: 0, y: 600, z: -400 }, { x: 0, y: 0, z: 1 });
    view.render(world, 1, 1 / 60);
    const late = [...programsIn(scene)].filter((program) => !ready.has(program));
    view.dispose();
    vi.unstubAllGlobals();
    expect(late).toEqual([]);
  });
});
