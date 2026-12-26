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
