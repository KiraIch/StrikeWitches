import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { importVrmToProject, listVrmStatus, parseCliArgs, removeVrmFromProject, validateRegisteredVrms } from '../../scripts/import-vrm';
import { AssetLibrary } from '../../src/assets/library';
import { buildStriker, measureStrikerDimensions } from '../../src/assets/procedural/striker';
import { applyHideFeet, findFootMeshes, inspectVrmBuffer, REQUIRED_VRM_BONES, type VrmRig } from '../../src/assets/vrm';
import { computeStrikerFit, computeVrmNormalization, DEFAULT_STRIKER_CLEARANCE, measureLowerLegGeometry } from '../../src/assets/vrmFit';
import { characterUnitFolder, characterVrmPath, isVrmPathForCharacter } from '../../src/assets/vrmPath';
import type { AssetData, AssetSource } from '../../src/core/types';
import { WitchView, type Flyer } from '../../src/render/witchView';

/** Packs a JSON object into a valid minimal GLB v2 buffer. */
function makeGlb(json: Record<string, unknown>): Uint8Array {
  const raw = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (raw.length % 4)) % 4;
  const jsonLen = raw.length + pad;
  const totalLen = 12 + 8 + jsonLen;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  view.setUint32(0, 0x46546c67, true); // glTF
  view.setUint32(4, 2, true); // v2
  view.setUint32(8, totalLen, true);
  view.setUint32(12, jsonLen, true);
  view.setUint32(16, 0x4e4f534a, true); // JSON
  const out = new Uint8Array(buf);
  out.set(raw, 20);
  for (let i = 0; i < pad; i++) out[20 + raw.length + i] = 0x20;
  return out;
}

function makeVrm1Json(options?: { omitBones?: string[]; triangles?: number; title?: string; author?: string }): Record<string, unknown> {
  const omitted = new Set(options?.omitBones ?? []);
  const nodes: { name: string }[] = [];
  const humanBones: Record<string, { node: number }> = {};
  REQUIRED_VRM_BONES.forEach((bone) => {
    if (omitted.has(bone)) return;
    humanBones[bone] = { node: nodes.length };
    nodes.push({ name: bone });
  });
  // Include optional arm/hand bones by default.
  for (const extra of ['leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand']) {
    if (omitted.has(extra)) continue;
    humanBones[extra] = { node: nodes.length };
    nodes.push({ name: extra });
  }
  const triCount = options?.triangles ?? 1200;
  return {
    asset: { version: '2.0' },
    nodes,
    accessors: [
      { count: triCount }, // POSITION
      { count: triCount * 3 }, // indices
    ],
    meshes: [{ primitives: [{ mode: 4, attributes: { POSITION: 0 }, indices: 1 }] }],
    materials: [{ name: 'Mat' }],
    textures: [{}],
    extensions: {
      VRMC_vrm: {
        specVersion: '1.0',
        meta: {
          name: options?.title ?? 'Test Witch',
          authors: [options?.author ?? 'Tester'],
        },
        humanoid: { humanBones },
      },
    },
  };
}

function makeVrm0Json(): Record<string, unknown> {
  const nodes = REQUIRED_VRM_BONES.map((bone) => ({ name: bone }));
  const humanBones = REQUIRED_VRM_BONES.map((bone, idx) => ({ bone, node: idx }));
  return {
    asset: { version: '2.0' },
    nodes,
    accessors: [{ count: 900 }],
    meshes: [{ primitives: [{ mode: 4, attributes: { POSITION: 0 } }] }],
    materials: [{}, {}],
    textures: [{}],
    extensions: {
      VRM: {
        specVersion: '0.0',
        meta: { title: 'Legacy Witch', author: 'OldAuthor' },
        humanoid: { humanBones },
      },
    },
  };
}

const dummyFlyer = (overrides?: Partial<Flyer>): { player: Flyer } => ({
  player: {
    flightState: 'CRUISE',
    flightTimer: 0,
    shieldState: 'DOWN',
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: -30 },
    recoilPitchDeg: 0,
    weapons: { main: { reloadTimer: 0 }, secondary: null },
    ...overrides,
  },
});

/** Builds a lightweight mock VrmRig with separable raw and normalized bone trees. */
function makeMockVrmRig(options?: { omitLegs?: boolean; omitHands?: boolean; shinLen?: number; calfRadius?: number }): {
  wrapper: THREE.Group;
  rig: VrmRig;
  normBones: Map<string, THREE.Object3D>;
  rawBones: Map<string, THREE.Object3D>;
  updateSpy: ReturnType<typeof vi.fn>;
  disposeSpy: ReturnType<typeof vi.fn>;
} {
  const shinLen = options?.shinLen ?? 0.38;
  const radius = options?.calfRadius ?? 0.06;
  const scene = new THREE.Group();
  const pivot = new THREE.Group();
  pivot.rotation.y = Math.PI;
  pivot.add(scene);

  const normBones = new Map<string, THREE.Object3D>();
  const rawBones = new Map<string, THREE.Object3D>();
  const makePair = (name: string, parent: THREE.Object3D, pos: [number, number, number]) => {
    const raw = new THREE.Object3D();
    raw.name = `raw_${name}`;
    raw.position.set(...pos);
    parent.add(raw);
    const norm = new THREE.Object3D();
    norm.name = `norm_${name}`;
    normBones.set(name, norm);
    rawBones.set(name, raw);
    return raw;
  };

  const hips = makePair('hips', scene, [0, 0.86, 0]);
  const spine = makePair('spine', hips, [0, 0.1, 0]);
  const chest = makePair('chest', spine, [0, 0.18, 0]);
  makePair('head', chest, [0, 0.25, 0]);
  const lUA = makePair('leftUpperArm', chest, [0.16, 0.12, 0]);
  const lLA = makePair('leftLowerArm', lUA, [0.24, 0, 0]);
  if (!options?.omitHands) makePair('leftHand', lLA, [0.22, 0, 0]);
  const rUA = makePair('rightUpperArm', chest, [-0.16, 0.12, 0]);
  const rLA = makePair('rightLowerArm', rUA, [-0.24, 0, 0]);
  if (!options?.omitHands) makePair('rightHand', rLA, [-0.22, 0, 0]);

  if (!options?.omitLegs) {
    const lUL = makePair('leftUpperLeg', hips, [0.09, -0.04, 0]);
    const lLL = makePair('leftLowerLeg', lUL, [0, -0.38, 0]);
    makePair('leftFoot', lLL, [0, -shinLen, 0]);
    const rUL = makePair('rightUpperLeg', hips, [-0.09, -0.04, 0]);
    const rLL = makePair('rightLowerLeg', rUL, [0, -0.38, 0]);
    makePair('rightFoot', rLL, [0, -shinLen, 0]);

    // Add cylindrical calf proxy meshes so real vertex measurement runs.
    const geo = new THREE.CylinderGeometry(radius, radius * 0.85, shinLen * 0.8, 12);
    const mat = new THREE.MeshBasicMaterial();
    const calfL = new THREE.Mesh(geo, mat);
    calfL.name = 'Calf_L';
    calfL.position.set(0, -shinLen * 0.45, 0);
    lLL.add(calfL);
    const calfR = new THREE.Mesh(geo, mat);
    calfR.name = 'Calf_R';
    calfR.position.set(0, -shinLen * 0.45, 0);
    rLL.add(calfR);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.2), mat);
    boot.name = 'Character_Boots';
    scene.add(boot);
  }

  const updateSpy = vi.fn();
  const disposeSpy = vi.fn();
  const rig: VrmRig = {
    version: '1.0',
    scene,
    pivot,
    getNormalizedBoneNode: (n) => normBones.get(n) ?? null,
    getRawBoneNode: (n) => rawBones.get(n) ?? null,
    update: updateSpy,
    dispose: disposeSpy,
    footMeshes: findFootMeshes(scene),
    rawHeightM: 1.55,
    baseScale: 1,
    raw: {},
  };

  const wrapper = new THREE.Group();
  wrapper.add(pivot);
  wrapper.userData.vrm = rig;
  return { wrapper, rig, normBones, rawBones, updateSpy, disposeSpy };
}

describe('vrmPath', () => {
  it('maps unit numbers to organized folders and falls back to other', () => {
    expect(characterUnitFolder('501')).toBe('501');
    expect(characterUnitFolder('502')).toBe('502');
    expect(characterUnitFolder('508')).toBe('508');
    expect(characterUnitFolder('504')).toBe('504');
    expect(characterUnitFolder(undefined)).toBe('other');
    expect(characterUnitFolder('')).toBe('other');
    expect(characterUnitFolder('unknown')).toBe('other');

    expect(characterVrmPath('501', 'test_pilot')).toBe('characters/501/test_pilot.vrm');
    expect(characterVrmPath('502', 'test_pilot')).toBe('characters/502/test_pilot.vrm');
    expect(characterVrmPath('508', 'test_pilot')).toBe('characters/508/test_pilot.vrm');
    expect(characterVrmPath(null, 'test_pilot')).toBe('characters/other/test_pilot.vrm');
    expect(isVrmPathForCharacter('characters/501/test_pilot.vrm', '501', 'test_pilot')).toBe(true);
    expect(isVrmPathForCharacter('characters/502/test_pilot.vrm', '501', 'test_pilot')).toBe(false);
  });
});

describe('inspectVrmBuffer', () => {
  it('validates a minimal VRM 1.0 GLB buffer', () => {
    const info = inspectVrmBuffer(makeGlb(makeVrm1Json({ title: 'Aria', author: 'UnitTest', triangles: 2400 })));
    expect(info.valid).toBe(true);
    expect(info.version).toBe('1.0');
    expect(info.title).toBe('Aria');
    expect(info.author).toBe('UnitTest');
    expect(info.triangles).toBe(2400);
    expect(info.vertices).toBe(2400);
    expect(info.materials).toBe(1);
    expect(info.textures).toBe(1);
    expect(info.missingRequiredBones).toEqual([]);
    expect(info.errors).toEqual([]);
  });

  it('validates a minimal VRM 0.x GLB buffer and warns about auto-rotation', () => {
    const info = inspectVrmBuffer(makeGlb(makeVrm0Json()));
    expect(info.valid).toBe(true);
    expect(info.version).toBe('0.x');
    expect(info.title).toBe('Legacy Witch');
    expect(info.author).toBe('OldAuthor');
    expect(info.triangles).toBe(300);
    expect(info.warnings.some((w) => w.includes('VRM 0.x'))).toBe(true);
  });

  it('rejects bad magic, plain GLB, and missing required bones', () => {
    expect(inspectVrmBuffer(new Uint8Array(8)).valid).toBe(false);
    expect(inspectVrmBuffer(new Uint8Array(64)).valid).toBe(false);

    const plainGlb = inspectVrmBuffer(makeGlb({ asset: { version: '2.0' }, nodes: [] }));
    expect(plainGlb.valid).toBe(false);
    expect(plainGlb.errors.some((e) => e.includes('VRMC_vrm'))).toBe(true);

    const missingLegs = inspectVrmBuffer(makeGlb(makeVrm1Json({ omitBones: ['leftLowerLeg', 'rightFoot'] })));
    expect(missingLegs.valid).toBe(false);
    expect(missingLegs.missingRequiredBones).toEqual(['leftLowerLeg', 'rightFoot']);
  });

  it('warns on high triangle count', () => {
    const heavy = inspectVrmBuffer(makeGlb(makeVrm1Json({ triangles: 130_000 })));
    expect(heavy.valid).toBe(true);
    expect(heavy.warnings.some((w) => w.includes('面數過高'))).toBe(true);
  });
});

describe('vrmFit & procedural striker dimensions', () => {
  it('normalizes short and tall heights cleanly', () => {
    expect(computeVrmNormalization(1.55, 1.55)).toBeCloseTo(1, 5);
    expect(computeVrmNormalization(1.24, 1.55)).toBeCloseTo(1.25, 5);
    expect(computeVrmNormalization(1.86, 1.55)).toBeCloseTo(1.55 / 1.86, 5);
    expect(computeVrmNormalization(0, 1.55)).toBe(1);
  });

  it('reads real striker dimensions from procedural buildStriker', () => {
    const striker = buildStriker({
      assetId: 'vis.striker.mock',
      tier: 2,
      hull: '#556677',
      trim: '#ffffff',
      nose: 'sharp',
      girth: 1.2,
      lengthScale: 1.1,
      finScale: 1.15,
      extra: 'none',
      pushVanes: false,
      role: 'land_twin',
      nation: 'karlsland',
    });
    const dims = measureStrikerDimensions(striker);
    expect(dims.hullRadiusM).toBeCloseTo(0.075 * 1.2, 4);
    expect(dims.hullLengthM).toBeGreaterThan(0.45);
    expect(dims.totalSpanHalfM).toBeGreaterThan(dims.hullRadiusM * 2);
  });

  it('encloses thin and thick calves with clearance and widens leg spread for wide wings', () => {
    const narrowDims = { hullRadiusM: 0.075, hullLengthM: 0.42, cuffTopOffsetM: 0.21, totalSpanHalfM: 0.16, isJet: false };
    const wideDims = { hullRadiusM: 0.075, hullLengthM: 0.42, cuffTopOffsetM: 0.21, totalSpanHalfM: 0.34, isJet: false };

    const thinLeg = { calfRadiusM: 0.048, shinLengthM: 0.36, thighLengthM: 0.38, footLengthM: 0.14, calfOffsetX: 0, calfOffsetZ: 0.01, hipHalfGapM: 0.09, measured: true };
    const thickLeg = { ...thinLeg, calfRadiusM: 0.09 };

    const fitThin = computeStrikerFit(thinLeg, narrowDims);
    const fitThick = computeStrikerFit(thickLeg, narrowDims);
    expect(fitThin.radiusRatio).toBeGreaterThanOrEqual(DEFAULT_STRIKER_CLEARANCE);
    expect(fitThick.radiusRatio).toBeGreaterThanOrEqual(DEFAULT_STRIKER_CLEARANCE);
    expect(fitThick.scale).toBeGreaterThan(fitThin.scale);

    const fitWide = computeStrikerFit(thinLeg, wideDims);
    expect(fitWide.legSpreadDeg).toBeGreaterThan(fitThin.legSpreadDeg);

    const overridden = computeStrikerFit(thinLeg, narrowDims, {
      strikerScale: 1.2,
      strikerClearance: 1.3,
      strikerOffsetY: 0.04,
      strikerOffsetZ: -0.02,
      legSpreadDeg: 22,
    });
    expect(overridden.scale).toBeGreaterThan(fitThin.scale);
    expect(overridden.position.y).toBeCloseTo(fitThin.position.y + 0.04, 4);
    expect(overridden.position.z).toBeCloseTo(fitThin.position.z - 0.02, 4);
    expect(overridden.legSpreadDeg).toBe(22);
  });

  it('measures synthetic lower-leg meshes and falls back cleanly when bones are absent', () => {
    const { wrapper, rig } = makeMockVrmRig({ shinLen: 0.4, calfRadius: 0.072 });
    wrapper.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    rig.scene.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) meshes.push(c);
    });
    const measured = measureLowerLegGeometry(meshes, rig.getRawBoneNode('leftLowerLeg'), rig.getRawBoneNode('leftFoot'));
    expect(measured.measured).toBe(true);
    expect(measured.shinLengthM).toBeCloseTo(0.4, 3);
    expect(measured.calfRadiusM).toBeGreaterThan(0.06);

    const fallback = measureLowerLegGeometry([], null, null);
    expect(fallback.measured).toBe(false);
    expect(fallback.calfRadiusM).toBeGreaterThan(0.04);
  });
});

describe('WitchView with VRM rig', () => {
  it('mounts strikers along lower legs, poses bones, calls update(dt), and toggles hideFeet', () => {
    const body = new THREE.Group();
    const character = new THREE.Group();
    const { wrapper, rig, normBones, updateSpy } = makeMockVrmRig({ calfRadius: 0.075 });
    character.add(wrapper);

    const unitL = new THREE.Group();
    const unitR = new THREE.Group();
    const gun = new THREE.Group();
    body.add(character, unitL, unitR, gun);

    const view = new WitchView(character, [unitL, unitR], [gun], null, 'scan', 0, 0.4);
    view.update(dummyFlyer(), 1 / 60);

    expect(updateSpy).toHaveBeenCalledWith(1 / 60);
    expect(view.activeVrmFit).not.toBeNull();
    expect(unitL.scale.x).toBeGreaterThan(0.8);
    expect(unitR.scale.x).toBeCloseTo(unitL.scale.x, 4);
    // Legs should spread symmetrically outward with safe clearance.
    expect(normBones.get('leftUpperLeg')!.rotation.z).toBeGreaterThan(0);
    expect(normBones.get('rightUpperLeg')!.rotation.z).toBeLessThan(0);
    // Feet plantarflexed to tuck toes inside striker cowling.
    expect(normBones.get('leftFoot')!.rotation.x).toBeGreaterThan(0.5);
    expect(normBones.get('rightFoot')!.rotation.x).toBeGreaterThan(0.5);
    // Strikers separated laterally.
    expect(unitL.position.x).toBeLessThan(unitR.position.x);

    expect(rig.footMeshes.length).toBe(1);
    applyHideFeet(rig, true);
    expect(rig.footMeshes[0]!.visible).toBe(false);
    applyHideFeet(rig, false);
    expect(rig.footMeshes[0]!.visible).toBe(true);
  });

  it('handles missing leg/hand bones without throwing', () => {
    const body = new THREE.Group();
    const character = new THREE.Group();
    const { wrapper, updateSpy } = makeMockVrmRig({ omitLegs: true, omitHands: true });
    character.add(wrapper);
    const unitL = new THREE.Group();
    const unitR = new THREE.Group();
    const gun = new THREE.Group();
    body.add(character, unitL, unitR, gun);

    const view = new WitchView(character, [unitL, unitR], [gun], null, 'still', 0, 0.4);
    expect(() => view.update(dummyFlyer(), 1 / 60)).not.toThrow();
    expect(updateSpy).toHaveBeenCalledOnce();
    expect(unitL.position.x).toBeLessThan(0);
    expect(unitR.position.x).toBeGreaterThan(0);
  });
});

describe('AssetLibrary VRM support & overrides', () => {
  const baseAsset: AssetData = {
    id: 'vis.character.mock',
    kind: 'mesh',
    placeholder: { primitive: 'capsule', color: '#ffffff', sizeM: [0.5, 1.6, 0.5] },
    source: {
      url: 'characters/501/mock.vrm',
      format: 'vrm',
      scale: 1,
      rotationDeg: [0, 0, 0],
      anchors: {},
      vrmFit: { heightM: 1.6 },
    },
  };

  it('loads VRM source, supports live override updates, and keeps procedural fallback on error', async () => {
    const { wrapper, rig } = makeMockVrmRig();
    const loader = vi.fn(async (src: AssetSource) => {
      expect(src.format).toBe('vrm');
      return wrapper;
    });
    const procedural = () => {
      const g = new THREE.Group();
      g.name = 'proceduralWitch';
      return g;
    };
    const lib = new AssetLibrary([baseAsset], () => {}, loader, 'assets/', procedural);
    const node = lib.node('vis.character.mock');
    expect(node.children[0]!.name).toBe('proceduralWitch');
    await Promise.resolve();
    await Promise.resolve();
    expect(loader).toHaveBeenCalledOnce();
    expect(node.children[0]).toBe(wrapper);
    expect((node.children[0]!.userData.vrmFit as { heightM: number }).heightM).toBe(1.6);

    lib.updateOverrideFit('vis.character.mock', { heightM: 1.72, hideFeet: true });
    expect(rig.baseScale).toBeCloseTo(1.72 / 1.55, 4);
    expect(rig.footMeshes[0]!.visible).toBe(false);

    // Fallback test when loader rejects.
    const fallbackSpy = vi.fn();
    const failLib = new AssetLibrary(
      [baseAsset],
      fallbackSpy,
      async () => {
        throw new Error('network error');
      },
      'assets/',
      procedural,
    );
    const failNode = failLib.node('vis.character.mock');
    await Promise.resolve();
    await Promise.resolve();
    expect(failNode.children[0]!.name).toBe('proceduralWitch');
    expect(fallbackSpy).toHaveBeenCalledWith('vis.character.mock', 'network error');
  });
});

describe('scripts/import-vrm helpers', () => {
  it('parses CLI flags and runs list, dry-run, import, validate, and remove on a temp project', () => {
    const parsed = parseCliArgs([
      '--character', 'alpha', '--file', 'a.vrm', '--height', '1.6', '--scale', '1.1',
      '--clearance', '1.2', '--offset-y', '0.02', '--offset-z', '-0.01', '--leg-spread', '12', '--hide-feet', '--dry-run',
    ]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.vrmFit).toEqual({
      heightM: 1.6,
      strikerScale: 1.1,
      strikerClearance: 1.2,
      strikerOffsetY: 0.02,
      strikerOffsetZ: -0.01,
      legSpreadDeg: 12,
      hideFeet: true,
    });

    const tmp = mkdtempSync(join(tmpdir(), 'sw-vrm-test-'));
    try {
      mkdirSync(join(tmp, 'data'), { recursive: true });
      mkdirSync(join(tmp, 'public', 'assets'), { recursive: true });
      writeFileSync(
        join(tmp, 'data', 'characters.json'),
        JSON.stringify({
          schemaVersion: 1,
          items: [{ id: 'alpha', displayName: 'Alpha', unit: '502', visualId: 'vis.character.alpha' }],
        }),
      );
      writeFileSync(
        join(tmp, 'data', 'assets.json'),
        JSON.stringify({
          schemaVersion: 1,
          items: [{ id: 'vis.character.alpha', kind: 'mesh', placeholder: { primitive: 'capsule', color: '#ffffff', sizeM: [0.5, 1.6, 0.5] }, source: null }],
        }),
      );
      const srcVrm = join(tmp, 'alpha_src.vrm');
      writeFileSync(srcVrm, makeGlb(makeVrm1Json({ title: 'Alpha VRM' })));

      const before = listVrmStatus(tmp);
      expect(before[0]).toMatchObject({ id: 'alpha', unit: '502', fileExists: false, registered: false });

      const dry = importVrmToProject(tmp, { characterId: 'alpha', filePath: srcVrm, dryRun: true, vrmFit: { strikerClearance: 1.2 } });
      expect(dry.dryRun).toBe(true);
      expect(existsSync(dry.destPath)).toBe(false);

      const imported = importVrmToProject(tmp, { characterId: 'alpha', filePath: srcVrm, vrmFit: { strikerClearance: 1.2 } });
      expect(imported.relPath).toBe('characters/502/alpha.vrm');
      expect(existsSync(imported.destPath)).toBe(true);
      const updatedAssets = JSON.parse(readFileSync(join(tmp, 'data', 'assets.json'), 'utf8')) as { items: AssetData[] };
      expect(updatedAssets.items[0]!.source).toMatchObject({
        url: 'characters/502/alpha.vrm',
        format: 'vrm',
        vrmFit: { strikerClearance: 1.2 },
      });

      const validation = validateRegisteredVrms(tmp);
      expect(validation).toHaveLength(1);
      expect(validation[0]!.ok).toBe(true);

      const removed = removeVrmFromProject(tmp, 'alpha', true);
      expect(removed.hadSource).toBe(true);
      expect(removed.fileDeleted).toBe(true);
      expect(existsSync(imported.destPath)).toBe(false);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
