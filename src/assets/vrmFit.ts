/**
 * Pure geometry measurement and anti-clipping fitting math for attaching procedural Striker Units
 * onto VRM humanoid legs (`leftLowerLeg` / `rightLowerLeg`).
 */
import * as THREE from 'three';
import type { VrmFitConfig } from '../core/types';
import { DEFAULT_STRIKER_DIMENSIONS, type StrikerDimensions } from './procedural/striker';

export const DEFAULT_VRM_HEIGHT_M = 1.55;
export const DEFAULT_STRIKER_CLEARANCE = 1.12;
export const DEFAULT_LEG_GAP_M = 0.03;
export const MAX_AUTO_LEG_SPREAD_DEG = 26;
export const MAX_TOTAL_LEG_SPREAD_DEG = 35;

export interface LegMetrics {
  /** Radial radius of the thickest part of the calf / boot in world meters (scaled by rig scale). */
  calfRadiusM: number;
  /** Length from knee (`lowerLeg`) to ankle (`foot`) in meters. */
  shinLengthM: number;
  /** Approximate thigh length from hip (`upperLeg`) to knee (`lowerLeg`) in meters. */
  thighLengthM: number;
  /** Approximate foot length from ankle to toes in meters. */
  footLengthM: number;
  /** Lateral center offset of the calf relative to the lower-leg bone axis (meters, +X right). */
  calfOffsetX: number;
  /** Fore/aft center offset of the calf relative to the lower-leg bone axis (meters, +Z dorsal/back). */
  calfOffsetZ: number;
  /** Half the lateral distance between left and right hip joints (meters). */
  hipHalfGapM: number;
  /** Whether radius came from actual mesh vertices or proportional fallback. */
  measured: boolean;
}

export interface StrikerFitResult {
  /** Local offset relative to the shin frame (origin at knee, +Y toward knee, -Y toward ankle, +Z dorsal/back). */
  position: { x: number; y: number; z: number };
  /** Extra local Euler rotation in radians (zero by default; frame alignment handles bone orientation). */
  rotation: { x: number; y: number; z: number };
  /** Uniform scale applied to the procedural striker unit. */
  scale: number;
  /** Effective minimum outward leg spread angle in degrees (per leg). */
  legSpreadDeg: number;
  /** Auto-computed spread angle before user minimum override (per leg). */
  autoLegSpreadDeg: number;
  /** Resulting hullRadiusM * scale / calfRadiusM (>= strikerClearance unless clamped). */
  radiusRatio: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Scale factor that normalizes a VRM's raw standing height to `targetHeightM`. */
export function computeVrmNormalization(rawHeightM: number, targetHeightM = DEFAULT_VRM_HEIGHT_M): number {
  if (!Number.isFinite(rawHeightM) || rawHeightM <= 0.05) return 1;
  return clamp(targetHeightM / rawHeightM, 0.05, 20);
}

/** Percentile helper on a non-empty array of numbers. */
function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = clamp(Math.floor(sorted.length * p), 0, sorted.length - 1);
  return sorted[idx]!;
}

/**
 * Measures the lower-leg cross-section radius, calf offset, and shin length in the scene's world
 * frame (already normalized to meters). Prefers skin-weighted vertices on `boneNode`, falls back to
 * vertices near the shin segment, and finally to a clean proportional heuristic.
 */
export function measureLowerLegGeometry(
  meshes: readonly THREE.Object3D[],
  boneNode: THREE.Object3D | null | undefined,
  footNode: THREE.Object3D | null | undefined,
  options?: {
    upperLegNode?: THREE.Object3D | null;
    otherUpperLegNode?: THREE.Object3D | null;
    toeNode?: THREE.Object3D | null;
    /** Unit vector pointing toward character's dorsal/back side in world space (+Z after pivot). */
    dorsalWorld?: THREE.Vector3;
    /** Unit vector pointing toward character's right side in world space (+X after pivot). */
    rightWorld?: THREE.Vector3;
    /** Character height in meters used for fallback heuristics. */
    characterHeightM?: number;
  },
): LegMetrics {
  const heightM = options?.characterHeightM ?? DEFAULT_VRM_HEIGHT_M;
  const defaultShin = heightM * 0.245;
  const defaultThigh = heightM * 0.255;
  const defaultFoot = heightM * 0.095;
  const defaultHipHalf = heightM * 0.06;

  if (!boneNode || !footNode) {
    return {
      calfRadiusM: defaultShin * 0.165,
      shinLengthM: defaultShin,
      thighLengthM: defaultThigh,
      footLengthM: defaultFoot,
      calfOffsetX: 0,
      calfOffsetZ: 0,
      hipHalfGapM: defaultHipHalf,
      measured: false,
    };
  }

  const kneePos = new THREE.Vector3();
  const footPos = new THREE.Vector3();
  boneNode.getWorldPosition(kneePos);
  footNode.getWorldPosition(footPos);

  const shinVec = new THREE.Vector3().subVectors(footPos, kneePos);
  const shinLengthM = shinVec.length() > 0.05 ? shinVec.length() : defaultShin;
  const shinDir = shinVec.length() > 0.05 ? shinVec.normalize() : new THREE.Vector3(0, -1, 0);

  let thighLengthM = defaultThigh;
  if (options?.upperLegNode) {
    const hipPos = new THREE.Vector3();
    options.upperLegNode.getWorldPosition(hipPos);
    const d = hipPos.distanceTo(kneePos);
    if (d > 0.05) thighLengthM = d;
  }

  let hipHalfGapM = defaultHipHalf;
  if (options?.upperLegNode && options?.otherUpperLegNode) {
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    options.upperLegNode.getWorldPosition(a);
    options.otherUpperLegNode.getWorldPosition(b);
    const d = a.distanceTo(b) * 0.5;
    if (d > 0.02 && d < 0.4) hipHalfGapM = d;
  }

  let footLengthM = defaultFoot;
  if (options?.toeNode) {
    const toePos = new THREE.Vector3();
    options.toeNode.getWorldPosition(toePos);
    const d = footPos.distanceTo(toePos);
    if (d > 0.03 && d < 0.4) footLengthM = d * 1.45;
  }

  // Orthonormal basis perpendicular to shinDir for measuring calf offset (right + dorsal/back).
  const dorsalRef = options?.dorsalWorld ? options.dorsalWorld.clone().normalize() : new THREE.Vector3(0, 0, 1);
  const rightRef = options?.rightWorld
    ? options.rightWorld.clone().normalize()
    : new THREE.Vector3().crossVectors(dorsalRef, shinDir).normalize();
  const dorsalOrtho = new THREE.Vector3().crossVectors(shinDir, rightRef).normalize();

  const weightedRadii: number[] = [];
  const weightedDX: number[] = [];
  const weightedDZ: number[] = [];
  const proxRadii: number[] = [];
  const proxDX: number[] = [];
  const proxDZ: number[] = [];

  const v = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const perp = new THREE.Vector3();

  const collectSample = (worldPoint: THREE.Vector3, isWeighted: boolean) => {
    rel.subVectors(worldPoint, kneePos);
    const t = rel.dot(shinDir);
    if (t < shinLengthM * 0.06 || t > shinLengthM * 1.05) return;
    perp.copy(rel).addScaledVector(shinDir, -t);
    const r = perp.length();
    // Ignore extreme outliers (long skirts / ribbons / far geometry).
    const maxR = shinLengthM * (isWeighted ? 0.52 : 0.34);
    if (r < 0.005 || r > maxR) return;
    const dx = perp.dot(rightRef);
    const dz = perp.dot(dorsalOrtho);
    if (isWeighted) {
      weightedRadii.push(r);
      if (t <= shinLengthM * 0.85) {
        weightedDX.push(dx);
        weightedDZ.push(dz);
      }
    } else {
      proxRadii.push(r);
      if (t <= shinLengthM * 0.85) {
        proxDX.push(dx);
        proxDZ.push(dz);
      }
    }
  };

  for (const obj of meshes) {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) continue;
    const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count === 0) continue;

    const skinned = mesh as THREE.SkinnedMesh;
    const isSkinned = Boolean(skinned.isSkinnedMesh && skinned.skeleton);
    const targetBoneIndices = new Set<number>();
    if (isSkinned) {
      skinned.skeleton.bones.forEach((b, idx) => {
        if (b === boneNode || b === footNode || (options?.toeNode && b === options.toeNode)) {
          targetBoneIndices.add(idx);
        }
      });
    }

    const skinIndexAttr = isSkinned ? (mesh.geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined) : undefined;
    const skinWeightAttr = isSkinned ? (mesh.geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined) : undefined;
    const hasWeights = targetBoneIndices.size > 0 && Boolean(skinIndexAttr && skinWeightAttr);

    // Stride-sample high-poly meshes so fitting stays fast on mobile/web.
    const stride = Math.max(1, Math.floor(posAttr.count / 1200));
    for (let i = 0; i < posAttr.count; i += stride) {
      let weighted = false;
      if (hasWeights && skinIndexAttr && skinWeightAttr) {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          const bIdx =
            k === 0
              ? skinIndexAttr.getX(i)
              : k === 1
                ? skinIndexAttr.getY(i)
                : k === 2
                  ? skinIndexAttr.getZ(i)
                  : skinIndexAttr.getW(i);
          if (targetBoneIndices.has(bIdx)) {
            w +=
              k === 0
                ? skinWeightAttr.getX(i)
                : k === 1
                  ? skinWeightAttr.getY(i)
                  : k === 2
                    ? skinWeightAttr.getZ(i)
                    : skinWeightAttr.getW(i);
          }
        }
        weighted = w >= 0.25;
      }

      if (hasWeights && !weighted) continue;

      if (isSkinned && typeof skinned.getVertexPosition === 'function') {
        skinned.getVertexPosition(i, v);
        v.applyMatrix4(skinned.matrixWorld);
      } else {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      }
      collectSample(v, weighted);
    }
  }

  const radii = weightedRadii.length >= 12 ? weightedRadii : proxRadii.length >= 12 ? proxRadii : [];
  if (radii.length === 0) {
    return {
      calfRadiusM: shinLengthM * 0.165,
      shinLengthM,
      thighLengthM,
      footLengthM,
      calfOffsetX: 0,
      calfOffsetZ: 0,
      hipHalfGapM,
      measured: false,
    };
  }

  const dxs = weightedRadii.length >= 12 ? weightedDX : proxDX;
  const dzs = weightedRadii.length >= 12 ? weightedDZ : proxDZ;
  // Use 92nd percentile to cover boots/calf bulge without letting stray outlier verts explode the unit.
  const calfRadiusM = clamp(percentile(radii, 0.92), shinLengthM * 0.1, shinLengthM * 0.45);
  const calfOffsetX = dxs.length > 0 ? clamp(percentile(dxs, 0.5), -0.05, 0.05) : 0;
  const calfOffsetZ = dzs.length > 0 ? clamp(percentile(dzs, 0.5), -0.06, 0.06) : 0;

  return {
    calfRadiusM,
    shinLengthM,
    thighLengthM,
    footLengthM,
    calfOffsetX,
    calfOffsetZ,
    hipHalfGapM,
    measured: true,
  };
}

/**
 * Pure anti-clipping Striker Unit fit calculator.
 * Ensures the striker fuselage encloses the calf/ankle with `strikerClearance`, aligns the collar
 * below the knee down over the ankle, and enforces a minimum outward `legSpreadDeg` so the left
 * and right striker units (including wings) clear each other laterally.
 */
export function computeStrikerFit(
  legMetrics: LegMetrics,
  strikerDims: StrikerDimensions = DEFAULT_STRIKER_DIMENSIONS,
  overrides: VrmFitConfig = {},
): StrikerFitResult {
  const clearance = clamp(overrides.strikerClearance ?? DEFAULT_STRIKER_CLEARANCE, 1.0, 2.0);
  const userScale = clamp(overrides.strikerScale ?? 1.0, 0.4, 2.5);
  const offsetY = overrides.strikerOffsetY ?? 0;
  const offsetZ = overrides.strikerOffsetZ ?? 0;

  const hullRadius = Math.max(strikerDims.hullRadiusM, 0.01);
  const hullLength = Math.max(strikerDims.hullLengthM, 0.05);

  // Required uniform scale so hull cross-section encloses calf radius * clearance.
  const radiusScale = (legMetrics.calfRadiusM * clearance) / hullRadius;
  // Desired length covers from right below the knee through the ankle / tucked foot.
  const desiredLengthM = (legMetrics.shinLengthM + legMetrics.footLengthM * 0.55) * 0.96;
  const lengthScale = desiredLengthM / hullLength;

  const baseScale = Math.max(radiusScale, lengthScale * 0.92);
  const scale = clamp(baseScale * userScale, 0.35, 3.0);

  // Align the unit so its top collar sits just below the knee and its housing runs down past the ankle.
  const shinCenterOffsetY = -legMetrics.shinLengthM * 0.56 + offsetY;

  // Compute safe minimum outward leg spread so left & right strikers (including wings) do not collide.
  const effectiveHalfSpan = strikerDims.totalSpanHalfM * scale;
  const distToMidCalf = Math.max(0.2, legMetrics.thighLengthM + legMetrics.shinLengthM * 0.5);
  const neededSine = (effectiveHalfSpan + DEFAULT_LEG_GAP_M * 0.5 - legMetrics.hipHalfGapM) / distToMidCalf;
  const autoLegSpreadDeg =
    neededSine <= 0
      ? 0
      : clamp(Math.asin(Math.min(0.95, neededSine)) * (180 / Math.PI), 0, MAX_AUTO_LEG_SPREAD_DEG);

  const legSpreadDeg = clamp(Math.max(autoLegSpreadDeg, overrides.legSpreadDeg ?? 0), 0, MAX_TOTAL_LEG_SPREAD_DEG);
  const radiusRatio = (hullRadius * scale) / Math.max(legMetrics.calfRadiusM, 0.001);

  return {
    position: {
      x: legMetrics.calfOffsetX,
      y: shinCenterOffsetY,
      z: legMetrics.calfOffsetZ + offsetZ,
    },
    rotation: { x: 0, y: 0, z: 0 },
    scale,
    legSpreadDeg,
    autoLegSpreadDeg,
    radiusRatio,
  };
}
