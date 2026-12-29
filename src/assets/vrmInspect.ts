/**
 * Pure binary VRM 0.x / 1.0 inspection helpers with zero Three.js dependency.
 * Safe to import from Node CLI scripts, unit tests, and the initial UI bundle.
 */

export const REQUIRED_VRM_BONES = [
  'hips',
  'spine',
  'head',
  'leftUpperArm',
  'rightUpperArm',
  'leftUpperLeg',
  'rightUpperLeg',
  'leftLowerLeg',
  'rightLowerLeg',
  'leftFoot',
  'rightFoot',
] as const;

export const OPTIONAL_VRM_BONES = [
  'chest',
  'upperChest',
  'neck',
  'leftShoulder',
  'rightShoulder',
  'leftLowerArm',
  'rightLowerArm',
  'leftHand',
  'rightHand',
  'leftToes',
  'rightToes',
] as const;

export type RequiredVrmBone = (typeof REQUIRED_VRM_BONES)[number];
export type VrmVersion = '1.0' | '0.x';

export interface VrmInspection {
  valid: boolean;
  version: VrmVersion | null;
  title: string | null;
  author: string | null;
  byteLength: number;
  triangles: number;
  vertices: number;
  materials: number;
  textures: number;
  humanoidBones: string[];
  missingRequiredBones: string[];
  errors: string[];
  warnings: string[];
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const GLB_JSON_CHUNK = 0x4e4f534a; // "JSON"
const MAX_RECOMMENDED_TRIS = 70_000;
const HIGH_TRIS_WARN = 120_000;
const MAX_RECOMMENDED_BYTES = 20 * 1024 * 1024;
const MAX_RECOMMENDED_TEXTURES = 16;

interface GltfAccessor {
  count?: number;
}
interface GltfPrimitive {
  indices?: number;
  mode?: number;
  attributes?: Record<string, number>;
}
interface GltfMesh {
  primitives?: GltfPrimitive[];
}
interface GltfJson {
  asset?: { version?: string };
  nodes?: unknown[];
  meshes?: GltfMesh[];
  materials?: unknown[];
  textures?: unknown[];
  accessors?: GltfAccessor[];
  extensions?: {
    VRMC_vrm?: {
      specVersion?: string;
      meta?: { name?: string; authors?: unknown[] };
      humanoid?: { humanBones?: Record<string, { node?: number }> };
    };
    VRM?: {
      exporterVersion?: string;
      specVersion?: string;
      meta?: { title?: string; author?: string };
      humanoid?: { humanBones?: { bone?: string; node?: number }[] };
    };
  };
}

const textDecoder = new TextDecoder('utf-8');

/** Pure binary inspection of a `.vrm` (GLB v2) buffer. Safe in both Node CLI and browsers. */
export function inspectVrmBuffer(bytes: Uint8Array): VrmInspection {
  const errors: string[] = [];
  const warnings: string[] = [];
  const base: VrmInspection = {
    valid: false,
    version: null,
    title: null,
    author: null,
    byteLength: bytes.byteLength,
    triangles: 0,
    vertices: 0,
    materials: 0,
    textures: 0,
    humanoidBones: [],
    missingRequiredBones: [...REQUIRED_VRM_BONES],
    errors,
    warnings,
  };

  if (bytes.byteLength < 20) {
    errors.push('檔案過小，不是有效的 GLB/VRM 檔案');
    return base;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== GLB_MAGIC) {
    errors.push('GLB 檔案標頭錯誤（非 glTF 二進位格式）');
    return base;
  }
  const glbVersion = view.getUint32(4, true);
  if (glbVersion !== 2) {
    errors.push(`不支援的 GLB 版本：${glbVersion}（需要 v2）`);
    return base;
  }
  const declaredLength = view.getUint32(8, true);
  if (declaredLength > bytes.byteLength) {
    errors.push(`GLB 檔案疑似截斷（標頭長度 ${declaredLength}，實際 ${bytes.byteLength} bytes）`);
    return base;
  }

  const chunkLength = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== GLB_JSON_CHUNK || 20 + chunkLength > bytes.byteLength) {
    errors.push('找不到有效的 GLB JSON 區段');
    return base;
  }

  let json: GltfJson;
  try {
    const jsonBytes = bytes.subarray(20, 20 + chunkLength);
    json = JSON.parse(textDecoder.decode(jsonBytes)) as GltfJson;
  } catch (error) {
    errors.push(`GLB JSON 解析失敗：${error instanceof Error ? error.message : String(error)}`);
    return base;
  }

  const vrm1 = json.extensions?.VRMC_vrm;
  const vrm0 = json.extensions?.VRM;
  const nodeCount = Array.isArray(json.nodes) ? json.nodes.length : 0;
  const bones = new Set<string>();

  if (vrm1) {
    base.version = '1.0';
    base.title = typeof vrm1.meta?.name === 'string' && vrm1.meta.name.trim() ? vrm1.meta.name.trim() : null;
    if (Array.isArray(vrm1.meta?.authors)) {
      const authors = vrm1.meta.authors.filter((a): a is string => typeof a === 'string' && a.trim().length > 0);
      base.author = authors.length > 0 ? authors.join(', ') : null;
    }
    const map = vrm1.humanoid?.humanBones ?? {};
    for (const [name, entry] of Object.entries(map)) {
      const nodeIdx = entry?.node;
      if (typeof nodeIdx === 'number' && Number.isInteger(nodeIdx) && nodeIdx >= 0 && nodeIdx < nodeCount) {
        bones.add(name);
      }
    }
  } else if (vrm0) {
    base.version = '0.x';
    base.title = typeof vrm0.meta?.title === 'string' && vrm0.meta.title.trim() ? vrm0.meta.title.trim() : null;
    base.author = typeof vrm0.meta?.author === 'string' && vrm0.meta.author.trim() ? vrm0.meta.author.trim() : null;
    const list = Array.isArray(vrm0.humanoid?.humanBones) ? vrm0.humanoid.humanBones : [];
    for (const entry of list) {
      const name = entry?.bone;
      const nodeIdx = entry?.node;
      if (typeof name === 'string' && typeof nodeIdx === 'number' && Number.isInteger(nodeIdx) && nodeIdx >= 0 && nodeIdx < nodeCount) {
        bones.add(name);
      }
    }
    warnings.push('偵測為 VRM 0.x 格式，載入時會自動旋轉 180° 轉正朝向');
  } else {
    errors.push('缺少 VRM 擴充資訊（VRMC_vrm 或 VRM），這可能是普通 GLB 而非 VRM');
    return base;
  }

  base.humanoidBones = [...bones].sort();
  base.missingRequiredBones = REQUIRED_VRM_BONES.filter((bone) => !bones.has(bone));
  if (base.missingRequiredBones.length > 0) {
    errors.push(`缺少必要的 Humanoid 骨骼：${base.missingRequiredBones.join(', ')}`);
  }

  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  let triangles = 0;
  let vertices = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const mode = prim.mode ?? 4;
      const posIdx = prim.attributes?.POSITION;
      const posCount = typeof posIdx === 'number' ? (accessors[posIdx]?.count ?? 0) : 0;
      vertices += posCount;
      if (mode === 4) {
        if (typeof prim.indices === 'number') triangles += Math.floor((accessors[prim.indices]?.count ?? 0) / 3);
        else triangles += Math.floor(posCount / 3);
      } else if (mode === 5 || mode === 6) {
        const count = typeof prim.indices === 'number' ? (accessors[prim.indices]?.count ?? 0) : posCount;
        triangles += Math.max(0, count - 2);
      }
    }
  }

  base.triangles = triangles;
  base.vertices = vertices;
  base.materials = Array.isArray(json.materials) ? json.materials.length : 0;
  base.textures = Array.isArray(json.textures) ? json.textures.length : 0;

  if (triangles > HIGH_TRIS_WARN) {
    warnings.push(`面數過高（${triangles.toLocaleString()} tris），行動裝置可能大幅掉幀，強烈建議減面至 70,000 以下`);
  } else if (triangles > MAX_RECOMMENDED_TRIS) {
    warnings.push(`面數偏高（${triangles.toLocaleString()} tris），建議控制在 ${MAX_RECOMMENDED_TRIS.toLocaleString()} 以內以兼顧手機效能`);
  }
  if (bytes.byteLength > MAX_RECOMMENDED_BYTES) {
    warnings.push(`檔案偏大（${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB），建議壓縮貼圖至 20 MB 以下`);
  }
  if (base.textures > MAX_RECOMMENDED_TEXTURES) {
    warnings.push(`貼圖數量偏多（${base.textures} 張），建議合併貼圖圖集至 ${MAX_RECOMMENDED_TEXTURES} 張以內`);
  }
  const missingArmBones = (['leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'] as const).filter((b) => !bones.has(b));
  if (missingArmBones.length > 0) {
    warnings.push(`未設定選用骨骼（${missingArmBones.join(', ')}），武器將採用固定掛載位置`);
  }

  base.valid = errors.length === 0;
  return base;
}
