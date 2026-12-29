/**
 * Lazy runtime VRM loader powered by `@pixiv/three-vrm`. The heavy loader chunk is fetched via
 * dynamic `import()` only when a VRM is actually requested, so the default procedural build stays
 * small. Pure binary inspection is re-exported from `./vrmInspect`.
 */
import * as THREE from 'three';
import type { VrmFitConfig } from '../core/types';
import { computeVrmNormalization, DEFAULT_VRM_HEIGHT_M } from './vrmFit';
import type { VrmVersion } from './vrmInspect';

export { inspectVrmBuffer, OPTIONAL_VRM_BONES, REQUIRED_VRM_BONES } from './vrmInspect';
export type { RequiredVrmBone, VrmInspection, VrmVersion } from './vrmInspect';

export interface VrmRig {
  version: VrmVersion;
  /** VRM's own root scene (faces +Z after VRMUtils.rotateVRM0). */
  scene: THREE.Object3D;
  /** Pivot inside the returned AssetLibrary object rotated so the model faces -Z like procedural witches. */
  pivot: THREE.Group;
  /** Normalized bone node in VRM +Z space (preferred for writing rotations). */
  getNormalizedBoneNode(name: string): THREE.Object3D | null;
  /** Raw skeleton bone node that actually deforms SkinnedMeshes (preferred for attaching strikers). */
  getRawBoneNode(name: string): THREE.Object3D | null;
  /** Advances humanoid sync + SpringBone simulation. */
  update(dt: number): void;
  /** Frees VRM-owned GPU resources cleanly. */
  dispose(): void;
  /** Sub-meshes identified as feet/shoes so `vrmFit.hideFeet` can hide bulky boots. */
  footMeshes: THREE.Object3D[];
  /** Unscaled standing height in meters measured at load time. */
  rawHeightM: number;
  /** Applied normalization scale factor so standing height equals `heightM`. */
  baseScale: number;
  /** Raw `@pixiv/three-vrm` VRM instance (opaque here to avoid top-level dependency). */
  raw: unknown;
}

const FOOT_NAME_RE = /(?:^|[_.\-\s])(shoe|shoes|boot|boots|foot|feet|sneaker|heel|sock_?foot)(?:$|[_.\-\s])/i;

/** Finds mesh/group nodes whose name looks like a foot/shoe/boot for optional `hideFeet` clipping guard. */
export function findFootMeshes(root: THREE.Object3D): THREE.Object3D[] {
  const found: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh && FOOT_NAME_RE.test(obj.name)) found.push(obj);
  });
  return found;
}

/** Toggles visibility of detected foot/shoe meshes on a VRM rig. */
export function applyHideFeet(rig: VrmRig | undefined, hideFeet: boolean): void {
  if (!rig) return;
  for (const mesh of rig.footMeshes) mesh.visible = !hideFeet;
}

/** Applies height normalization scale on a loaded VRM wrapper node. */
export function applyVrmHeight(root: THREE.Object3D, fit?: VrmFitConfig): void {
  const rig = getVrmRig(root);
  if (!rig) return;
  const targetHeightM = fit?.heightM ?? DEFAULT_VRM_HEIGHT_M;
  const scale = computeVrmNormalization(rig.rawHeightM, targetHeightM);
  rig.baseScale = scale;
  rig.pivot.scale.setScalar(scale);
  applyHideFeet(rig, Boolean(fit?.hideFeet));
}

/** Safely extracts the VrmRig attached to an AssetLibrary node (or its first child). */
export function getVrmRig(node: THREE.Object3D | null | undefined): VrmRig | undefined {
  if (!node) return undefined;
  if (node.userData.vrm) return node.userData.vrm as VrmRig;
  for (const child of node.children) {
    if (child.userData.vrm) return child.userData.vrm as VrmRig;
  }
  return undefined;
}

/** Reads any `vrmFit` override attached to an AssetLibrary node (or its first child). */
export function getVrmFit(node: THREE.Object3D | null | undefined): VrmFitConfig | undefined {
  if (!node) return undefined;
  if (node.userData.vrmFit) return node.userData.vrmFit as VrmFitConfig;
  for (const child of node.children) {
    if (child.userData.vrmFit) return child.userData.vrmFit as VrmFitConfig;
  }
  return undefined;
}

/** Measures standing height of a loaded VRM scene (top of head/box minus feet). */
function measureStandingHeight(scene: THREE.Object3D): number {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  if (!box.isEmpty()) {
    const height = box.max.y - box.min.y;
    if (Number.isFinite(height) && height > 0.05) return height;
  }
  return DEFAULT_VRM_HEIGHT_M;
}

/** Lazy runtime VRM loader backed by `@pixiv/three-vrm`. */
export async function loadVrmObject(urlOrBuffer: string | ArrayBuffer | Uint8Array, fit?: VrmFitConfig): Promise<THREE.Object3D> {
  const [{ GLTFLoader }, threeVrm] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('@pixiv/three-vrm'),
  ]);
  const loader = new GLTFLoader();
  loader.register((parser) => new threeVrm.VRMLoaderPlugin(parser));

  const gltf =
    typeof urlOrBuffer === 'string'
      ? await loader.loadAsync(urlOrBuffer)
      : await loader.parseAsync(
          urlOrBuffer instanceof Uint8Array
            ? urlOrBuffer.slice().buffer
            : urlOrBuffer,
          '',
        );

  const vrm = gltf.userData.vrm as InstanceType<typeof threeVrm.VRM> | undefined;
  if (!vrm) {
    throw new Error('檔案中找不到有效的 VRM 資料');
  }

  const version: VrmVersion = vrm.meta?.metaVersion === '0' ? '0.x' : '1.0';
  // Rotate VRM 0.x so both 0.x and 1.0 face +Z in vrm.scene space.
  threeVrm.VRMUtils.rotateVRM0(vrm);

  // Avoid culling issues when prone/rolling or deformed by SpringBone.
  vrm.scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.frustumCulled = false;
    }
  });

  const rawHeightM = measureStandingHeight(vrm.scene);
  const baseScale = computeVrmNormalization(rawHeightM, fit?.heightM ?? DEFAULT_VRM_HEIGHT_M);

  // Wrap inside a pivot rotated 180° around Y so the VRM faces -Z, matching procedural witches.
  const pivot = new THREE.Group();
  pivot.name = 'vrmPivot';
  pivot.rotation.y = Math.PI;
  pivot.scale.setScalar(baseScale);
  pivot.add(vrm.scene);

  const footMeshes = findFootMeshes(vrm.scene);
  const rig: VrmRig = {
    version,
    scene: vrm.scene,
    pivot,
    getNormalizedBoneNode: (name) => vrm.humanoid.getNormalizedBoneNode(name as Parameters<typeof vrm.humanoid.getNormalizedBoneNode>[0]),
    getRawBoneNode: (name) => vrm.humanoid.getRawBoneNode(name as Parameters<typeof vrm.humanoid.getRawBoneNode>[0]),
    update: (dt) => {
      try {
        vrm.update(dt);
      } catch {
        // Guard against malformed SpringBone colliders in third-party VRMs.
      }
    },
    dispose: () => {
      try {
        threeVrm.VRMUtils.deepDispose(vrm.scene);
      } catch {
        // Fallback cleanup is handled by disposeObject.
      }
    },
    footMeshes,
    rawHeightM,
    baseScale,
    raw: vrm,
  };

  if (fit?.hideFeet) applyHideFeet(rig, true);

  const wrapper = new THREE.Group();
  wrapper.name = 'vrmRoot';
  wrapper.add(pivot);
  wrapper.userData.vrm = rig;
  if (fit) wrapper.userData.vrmFit = { ...fit };
  return wrapper;
}
