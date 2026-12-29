/**
 * Resolves visual ids to nodes and hot-swaps them (01 §1.7): the placeholder shows at once, a listed
 * source replaces it inside the same node, and a failed load keeps the placeholder. Looks only —
 * collision and muzzle positions always come from game data.
 */
import * as THREE from 'three';
import type { AssetData, AssetSource, VrmFitConfig } from '../core/types';
import { createPlaceholder } from './placeholders';
import type { Recipes } from './procedural';
import { applyVrmHeight, loadVrmObject, type VrmRig } from './vrm';

export type AssetLoader = (source: AssetSource, url: string) => Promise<THREE.Object3D>;

/** glTF, VRM and images; the loaders are fetched only when a source is actually listed. */
export const loadAsset: AssetLoader = async (source, url) => {
  if (source.format === 'vrm') {
    return loadVrmObject(url, source.vrmFit);
  }
  if (source.format === 'glb') {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    return (await new GLTFLoader().loadAsync(url)).scene;
  }
  if (source.format === 'png' || source.format === 'webp') {
    const map = await new THREE.TextureLoader().loadAsync(url);
    return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, transparent: true }));
  }
  throw new Error(`unsupported visual format ${source.format}`);
};

/** Frees every geometry, material and texture under a node (handles VRM rigs safely). */
export function disposeObject(root: THREE.Object3D): void {
  const disposedVrmRoots = new Set<THREE.Object3D>();
  root.traverse((node) => {
    const rig = node.userData.vrm as VrmRig | undefined;
    if (rig) {
      disposedVrmRoots.add(rig.scene);
      rig.dispose();
    }
  });
  const underVrm = (node: THREE.Object3D): boolean => {
    let cur: THREE.Object3D | null = node;
    while (cur) {
      if (disposedVrmRoots.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };
  root.traverse((node) => {
    if (underVrm(node)) return;
    const mesh = node as Partial<THREE.Mesh>;
    if (node instanceof THREE.InstancedMesh) node.dispose();
    if (!mesh.geometry?.userData.shared) mesh.geometry?.dispose();
    for (const material of [mesh.material].flat()) {
      if (!material) continue;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && !value.userData.shared) value.dispose();
      // Shared procedural materials are freed once, by releaseShared.
      if (!material.userData.shared) material.dispose();
    }
  });
}

interface Live {
  id: string;
  /** Bumped on every change so a late load is thrown away. */
  version: number;
}

export class AssetLibrary {
  private assets = new Map<string, AssetData>();
  /** Temporary in-memory source overrides (e.g. hangar VRM local preview, never saved). */
  private readonly overrides = new Map<string, AssetSource>();
  private readonly live = new Map<THREE.Group, Live>();
  /** Added to URLs after a reload, so a changed file is fetched again. */
  private stamp = 0;

  constructor(
    assets: readonly AssetData[],
    private readonly fallback: (assetId: string, reason: string) => void = () => {},
    private readonly loader: AssetLoader = loadAsset,
    private readonly baseUrl = 'assets/',
    private readonly recipes: Recipes = () => null,
  ) {
    this.setAssets(assets);
  }

  private setAssets(assets: readonly AssetData[]): void {
    this.assets = new Map(assets.map((a) => [a.id, a]));
  }

  color(id: string, otherwise: string): string {
    return this.assets.get(id)?.placeholder.color ?? otherwise;
  }

  node(id: string): THREE.Group {
    const node = new THREE.Group();
    this.live.set(node, { id, version: 0 });
    this.fill(node);
    return node;
  }

  /** Removes and frees a node made by `node`. */
  release(node: THREE.Group): void {
    this.live.delete(node);
    node.removeFromParent();
    this.clear(node);
  }

  releaseAll(): void {
    for (const node of [...this.live.keys()]) this.release(node);
  }

  /** Development hot swap: new asset list, same nodes, simulation untouched. */
  update(assets: readonly AssetData[]): void {
    this.setAssets(assets);
    this.stamp += 1;
    for (const [node, entry] of this.live) {
      entry.version += 1;
      this.fill(node);
    }
  }

  /** Sets or clears a temporary in-memory override (e.g. blob URL for local VRM preview). */
  setOverride(id: string, source: AssetSource | null): void {
    if (source) this.overrides.set(id, { ...source, vrmFit: source.vrmFit ? { ...source.vrmFit } : undefined });
    else this.overrides.delete(id);
    for (const [node, entry] of this.live) {
      if (entry.id !== id) continue;
      entry.version += 1;
      this.fill(node);
    }
  }

  /** Updates only the `vrmFit` parameters on an existing override without reloading the mesh. */
  updateOverrideFit(id: string, vrmFit: VrmFitConfig): void {
    const existing = this.overrides.get(id);
    if (existing) existing.vrmFit = { ...vrmFit };
    for (const [node, entry] of this.live) {
      if (entry.id !== id) continue;
      for (const child of node.children) {
        if (child.userData.vrm) {
          child.userData.vrmFit = { ...vrmFit };
          applyVrmHeight(child, vrmFit);
        }
      }
    }
  }

  clearOverride(id: string): void {
    this.setOverride(id, null);
  }

  private resolveUrl(url: string): string {
    if (/^(?:blob:|data:|https?:\/\/)/.test(url)) return url;
    return `${this.baseUrl}${url}${this.stamp ? `?v=${this.stamp}` : ''}`;
  }

  private clear(node: THREE.Group): void {
    for (const child of [...node.children]) {
      node.remove(child);
      disposeObject(child);
    }
  }

  private fill(node: THREE.Group): void {
    const entry = this.live.get(node)!;
    const { id, version } = entry;
    const asset = this.assets.get(id);
    this.clear(node);
    // External source (override first), then procedural recipe, then the plain placeholder.
    node.add(this.recipes(id) ?? createPlaceholder(asset));
    const source = this.overrides.get(id) ?? asset?.source;
    if (!source) return;
    const url = this.resolveUrl(source.url);
    this.loader(source, url).then(
      (object) => {
        if (this.live.get(node)?.version !== version) return disposeObject(object);
        object.scale.setScalar(source.scale);
        const [x, y, z] = source.rotationDeg;
        object.rotation.set(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z));
        if (source.vrmFit) object.userData.vrmFit = { ...source.vrmFit };
        this.clear(node);
        node.add(object);
      },
      (error: unknown) => {
        console.warn('asset load failed, keeping the placeholder', id, error);
        if (this.live.get(node)?.version === version) this.fallback(id, error instanceof Error ? error.message : String(error));
      },
    );
  }
}
