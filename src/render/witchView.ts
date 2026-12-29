/** Poses the pilot's joints and carries flight units and weapons. Reads WorldState; supports both
 * procedural named-joint witches and VRM humanoid rigs with anti-clipping Striker Unit fitting. */
import * as THREE from 'three';
import { measureStrikerDimensions } from '../assets/procedural/striker';
import { getVrmFit, getVrmRig, type VrmRig } from '../assets/vrm';
import { computeStrikerFit, measureLowerLegGeometry, type LegMetrics, type StrikerFitResult } from '../assets/vrmFit';
import type { VrmFitConfig, WeaponState, WitchState } from '../core/types';

const DEG = Math.PI / 180;
const HIP_OUT = 0.15;

/** What the pose needs to know of a flyer; companions only provide this much. */
export type Flyer = Pick<WitchState, 'flightState' | 'flightTimer' | 'shieldState' | 'orientation' | 'velocity' | 'recoilPitchDeg'> & {
  weapons: { main: Pick<WeaponState, 'reloadTimer'>; secondary: Pick<WeaponState, 'swingTimer'> | null };
};

interface Pose {
  armL: number;
  armR: number;
  armSpread: number;
  legSwing: number;
  legSpread: number;
  torso: number;
  roll: number;
  aura: number;
  ribbon: number;
  exhaust: number;
}

const rest = (): Pose => ({ armL: 140, armR: 140, armSpread: 0, legSwing: 0, legSpread: 4, torso: 0, roll: 0, aura: 0, ribbon: 25, exhaust: 0.5 });

const REST: Readonly<Pose> = rest();
const POSE_KEYS = Object.keys(REST) as (keyof Pose)[];
const FORWARD_AXIS = new THREE.Vector3(0, 0, 1);

interface VrmFitCache {
  charModel: THREE.Object3D | undefined;
  unitModel: THREE.Object3D | undefined;
  fitKey: string;
  legL: LegMetrics;
  legR: LegMetrics;
  fitL: StrikerFitResult;
  fitR: StrikerFitResult;
}

const fitConfigKey = (fit?: VrmFitConfig): string =>
  fit
    ? `${fit.heightM ?? ''}|${fit.strikerScale ?? ''}|${fit.strikerClearance ?? ''}|${fit.strikerOffsetY ?? ''}|${fit.strikerOffsetZ ?? ''}|${fit.legSpreadDeg ?? ''}|${fit.hideFeet ? 1 : 0}`
    : '';

export class WitchView {
  private readonly pose = rest();
  private time = 0;
  private castSec = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly invParent = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly auxQuat = new THREE.Quaternion();
  private readonly auxEuler = new THREE.Euler();
  private readonly kneePos = new THREE.Vector3();
  private readonly footPos = new THREE.Vector3();
  private readonly axisUp = new THREE.Vector3();
  private readonly axisBack = new THREE.Vector3();
  private readonly axisRight = new THREE.Vector3();
  private readonly dorsal = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly goal = rest();
  private vrmCache: VrmFitCache | null = null;
  /** Joints by name, looked up again only when a node's model has been swapped. */
  private readonly joints = new Map<THREE.Object3D, { model: THREE.Object3D | undefined; parts: Map<string, THREE.Object3D> }>();

  constructor(
    private readonly character: THREE.Group,
    private readonly units: readonly THREE.Group[],
    private readonly guns: readonly THREE.Group[],
    private readonly melee: THREE.Group | null,
    private readonly idle: string,
    private readonly leanDeg: number,
    private readonly swingSec: number,
  ) {}

  /** Exposes the last computed VRM Striker Unit fit (for preview/diagnostics/tests). */
  get activeVrmFit(): { left: StrikerFitResult; right: StrikerFitResult } | null {
    return this.vrmCache ? { left: this.vrmCache.fitL, right: this.vrmCache.fitR } : null;
  }

  private part(node: THREE.Object3D, name: string): THREE.Object3D | undefined {
    let entry = this.joints.get(node);
    if (!entry || entry.model !== node.children[0]) {
      entry = { model: node.children[0], parts: new Map() };
      const { parts } = entry;
      node.traverse((child) => child.name && !parts.has(child.name) && parts.set(child.name, child));
      this.joints.set(node, entry);
    }
    return entry.parts.get(name);
  }

  cast(): void {
    this.castSec = 1.2;
  }

  update(world: { player: Flyer }, dt: number): void {
    const player = world.player;
    this.time += dt;
    this.castSec = Math.max(0, this.castSec - dt);
    const state = player.flightState;
    const limp = state === 'STALL' || state === 'DEFEATED';
    const swing = player.weapons.secondary?.swingTimer ?? 0;
    const reload = player.weapons.main.reloadTimer;
    const goal = Object.assign(this.goal, REST);
    let tau = 0.18;
    if (state === 'BOOST') Object.assign(goal, { armL: 120, armR: 140, legSpread: 2, ribbon: 4, exhaust: 2.2 });
    if (state === 'BRAKE') Object.assign(goal, { torso: -28, legSwing: 18, exhaust: 0.25 });
    if (limp) Object.assign(goal, { armL: 30, armR: 50, armSpread: 35, legSwing: 14, legSpread: 12, exhaust: 0, ribbon: 60 });
    if (player.shieldState !== 'DOWN') Object.assign(goal, { armL: 165, armSpread: 8, aura: 1 });
    if (this.castSec > 0) Object.assign(goal, { armL: 110, armSpread: 30, aura: 1 });
    if (reload > 0) goal.armL = 140 - Math.abs(Math.sin(this.time * 5)) * 55;
    const swung = Math.max(0, Math.min(1, 1 - swing / this.swingSec));
    // Habits show only while cruising with the hands free.
    const idling = state === 'CRUISE' && player.shieldState === 'DOWN' && this.castSec <= 0 && swing <= 0;
    if (idling && this.idle === 'reach') Object.assign(goal, { armL: 122, armR: 122, armSpread: 16 });
    if (idling && this.idle === 'tucked') goal.armSpread = -7;
    if (swing > 0) {
      goal.armR = -80 + 150 * swung;
      tau = 0.05;
    }
    // Sideways speed in body axes drives the bank.
    const q = player.orientation;
    const local = this.point.set(player.velocity.x, player.velocity.y, player.velocity.z).applyQuaternion(this.turn.set(q.x, q.y, q.z, q.w).invert());
    goal.roll = Math.max(-32, Math.min(32, -local.x * (this.idle === 'loose' ? 0.9 : 0.6)));
    // Every five seconds, one second of a small lean.
    if (idling && this.idle === 'tilt' && this.time % 5 < 1) goal.roll += Math.sin((this.time % 5) * Math.PI) * 10;
    const k = 1 - Math.exp(-dt / tau);
    for (const key of POSE_KEYS) this.pose[key] += (goal[key] - this.pose[key]) * k;

    const p = this.pose;
    const beat = Math.sin(this.time * Math.PI * 2 * (this.idle === 'kick' ? 1.6 : 0.8));
    const bob = beat * (this.idle === 'float' ? 0.08 : this.idle === 'still' || this.idle === 'braced' ? 0.02 : 0.05);
    const flutter = Math.sin(this.time * 11) * 4;
    const recoil = Math.min(0.1, Math.abs(player.recoilPitchDeg) * 0.03);

    this.character.position.set(0, bob, 0);
    this.character.rotation.set((-75 + p.torso + this.leanDeg * -0.5) * DEG, 0, 0);
    // One full roll over the dodge (0.3 s is the usual dodge; the angle only ever eases back to zero).
    const spin = state === 'EVADE' ? Math.min(1, player.flightTimer / 0.3) * Math.PI * 2 : 0;
    this.character.quaternion.premultiply(this.turn.setFromAxisAngle(FORWARD_AXIS, p.roll * DEG + spin));

    const vrm = getVrmRig(this.character);
    if (vrm) {
      this.updateVrm(vrm, p, beat, bob, recoil, swung, swing, state, limp, idling, dt);
      return;
    }
    this.vrmCache = null;

    const witch = this.part(this.character, 'witch');
    const find = (name: string) => witch && this.part(this.character, name);
    find('armL')?.rotation.set(p.armL * DEG, 0, -(p.armSpread + (this.idle === 'braced' ? 10 : 0)) * DEG);
    find('armR')?.rotation.set(p.armR * DEG - recoil, 0, p.armSpread * DEG);
    const kick = this.idle === 'kick' ? beat * 7 : beat * 3;
    find('legL')?.rotation.set((-p.legSwing + kick) * DEG, 0, -p.legSpread * DEG);
    find('legR')?.rotation.set((-p.legSwing - kick) * DEG, 0, p.legSpread * DEG);
    const head = find('head');
    if (head) head.rotation.set(58 * DEG, this.idle === 'scan' ? Math.sin(this.time * 1.5) * 0.4 : 0, -p.roll * 0.4 * DEG);
    const ribbon = find('ribbon');
    if (ribbon) ribbon.rotation.x = -(p.ribbon + flutter) * DEG;
    const aura = find('aura');
    if (aura) {
      aura.scale.setScalar(p.aura);
      aura.visible = p.aura > 0.01;
    }

    this.character.updateMatrix();
    this.units.forEach((unit, i) => {
      const side = i === 0 ? -1 : 1;
      unit.scale.setScalar(1);
      const leg = witch && find(side < 0 ? 'legL' : 'legR');
      if (leg) {
        witch.updateMatrix();
        leg.updateMatrix();
        this.matrix.multiplyMatrices(this.character.matrix, witch.matrix).multiply(leg.matrix);
        unit.position.set(side * HIP_OUT, -0.47, 0.01).applyMatrix4(this.matrix);
        this.matrix.decompose(this.point, unit.quaternion, this.scale);
      } else {
        unit.position.set(side * 0.22, -0.3, 0.8);
        unit.rotation.set(-Math.PI / 2, 0, 0);
      }
      const vanes = this.part(unit, 'vanes');
      if (vanes) vanes.rotation.y += limp ? 0 : dt * Math.PI * 2 * (state === 'BOOST' ? 11 : 6) * side;
      const exhaust = this.part(unit, 'exhaust');
      if (exhaust) exhaust.scale.y = Math.max(0.001, p.exhaust);
    });
    this.positionWeapons(bob, recoil, swung, swing, p.roll, idling);
  }

  private positionWeapons(bob: number, recoil: number, swung: number, swing: number, rollDeg: number, idling: boolean): void {
    this.guns.forEach((gun, i) => {
      const side = this.guns.length === 1 ? 1 : i === 0 ? -1 : 1;
      gun.position.set(side * 0.25, -0.08 + bob, -0.72 + recoil);
      gun.rotation.z = rollDeg * DEG * 0.4;
      // The muzzle hangs a little and slowly finds its line.
      gun.rotation.x = idling && this.idle === 'calibrate' ? -0.1 + Math.sin(this.time * 0.9) * 0.06 : 0;
    });
    if (this.melee) {
      const inHand = swing > 0;
      this.melee.position.set(inHand ? 0.4 : -0.14, inHand ? 0.05 : 0.27 + bob, inHand ? -0.7 : 0.05);
      this.melee.rotation.set(inHand ? 0.9 - swung * 1.8 : 0.12, inHand ? 0 : 0.5, 0);
    }
  }

  private ensureVrmFit(vrm: VrmRig): VrmFitCache {
    const fitConfig = getVrmFit(this.character);
    const key = fitConfigKey(fitConfig);
    const charModel = this.character.children[0];
    const unitModel = this.units[0]?.children[0];
    if (this.vrmCache && this.vrmCache.charModel === charModel && this.vrmCache.unitModel === unitModel && this.vrmCache.fitKey === key) {
      return this.vrmCache;
    }

    // Measure in the unposed standing frame before applying flight pitch/spread.
    this.character.updateMatrixWorld(true);
    const meshes: THREE.Object3D[] = [];
    vrm.scene.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) meshes.push(child);
    });
    const bone = (name: string) => vrm.getRawBoneNode(name) ?? vrm.getNormalizedBoneNode(name);
    const dorsalWorld = new THREE.Vector3(0, 0, -1).applyQuaternion(vrm.scene.getWorldQuaternion(this.auxQuat)).normalize();
    const rightWorld = new THREE.Vector3(-1, 0, 0).applyQuaternion(vrm.scene.getWorldQuaternion(this.auxQuat)).normalize();
    const targetHeight = fitConfig?.heightM ?? vrm.rawHeightM * vrm.baseScale;

    const legL = measureLowerLegGeometry(meshes, bone('leftLowerLeg'), bone('leftFoot'), {
      upperLegNode: bone('leftUpperLeg'),
      otherUpperLegNode: bone('rightUpperLeg'),
      toeNode: bone('leftToes'),
      dorsalWorld,
      rightWorld,
      characterHeightM: targetHeight,
    });
    const legR = measureLowerLegGeometry(meshes, bone('rightLowerLeg'), bone('rightFoot'), {
      upperLegNode: bone('rightUpperLeg'),
      otherUpperLegNode: bone('leftUpperLeg'),
      toeNode: bone('rightToes'),
      dorsalWorld,
      rightWorld,
      characterHeightM: targetHeight,
    });
    const dims = measureStrikerDimensions(this.units[0]);
    const fitL = computeStrikerFit(legL, dims, fitConfig);
    const fitR = computeStrikerFit(legR, dims, fitConfig);

    this.vrmCache = { charModel, unitModel, fitKey: key, legL, legR, fitL, fitR };
    return this.vrmCache;
  }

  /**
   * Poses a VRM humanoid in +Z-facing normalized bone space (pivot rotates Y by 180° to face -Z)
   * and mounts procedural Striker Units along the real lower-leg bones to avoid clipping.
   */
  private updateVrm(
    vrm: VrmRig,
    p: Pose,
    beat: number,
    bob: number,
    recoil: number,
    swung: number,
    swing: number,
    state: Flyer['flightState'],
    limp: boolean,
    idling: boolean,
    dt: number,
  ): void {
    const cache = this.ensureVrmFit(vrm);
    const norm = (name: string) => vrm.getNormalizedBoneNode(name);
    const rawOrNorm = (name: string) => vrm.getRawBoneNode(name) ?? vrm.getNormalizedBoneNode(name);

    // Subtle torso pitch & counter-roll (gentle so skirts/collars do not clip).
    const spine = norm('spine');
    if (spine) spine.rotation.set(THREE.MathUtils.clamp(p.torso * 0.25, -12, 12) * DEG, 0, -p.roll * 0.15 * DEG);
    const chest = norm('chest');
    if (chest) chest.rotation.set(-6 * DEG, 0, 0);

    // Head looks forward in prone flight (in VRM +Z space, negative X pitches face up toward horizon).
    const head = norm('head');
    if (head) {
      const scanYaw = this.idle === 'scan' ? Math.sin(this.time * 1.5) * 0.35 : 0;
      head.rotation.set(-56 * DEG, scanYaw, p.roll * 0.35 * DEG);
    }

    // Arms: T-pose rest is +X (left) / -X (right).
    const brace = this.idle === 'braced' ? 10 : 0;
    const armL = norm('leftUpperArm');
    if (armL) {
      const drop = THREE.MathUtils.clamp(70 - (p.armSpread + brace) * 0.65, 18, 82) * DEG;
      const fwd = THREE.MathUtils.clamp((p.armL - 55) * 0.85, -35, 95) * DEG;
      this.auxEuler.set(0, -fwd, -drop, 'YXZ');
      armL.quaternion.setFromEuler(this.auxEuler);
    }
    const armR = norm('rightUpperArm');
    if (armR) {
      const drop = THREE.MathUtils.clamp(70 - p.armSpread * 0.65, 18, 82) * DEG;
      const fwd = THREE.MathUtils.clamp((p.armR - 55) * 0.85 - recoil * 28, -50, 95) * DEG;
      this.auxEuler.set(0, fwd, drop, 'YXZ');
      armR.quaternion.setFromEuler(this.auxEuler);
    }
    const lowerArmL = norm('leftLowerArm');
    if (lowerArmL) lowerArmL.rotation.set(0, -28 * DEG, 0);
    const lowerArmR = norm('rightLowerArm');
    if (lowerArmR) lowerArmR.rotation.set(0, (swing > 0 ? 12 : 28) * DEG, 0);

    // Legs: guarantee safe outward spread so left & right procedural strikers clear each other.
    const safeSpreadL = Math.max(p.legSpread, cache.fitL.legSpreadDeg);
    const safeSpreadR = Math.max(p.legSpread, cache.fitR.legSpreadDeg);
    const kick = this.idle === 'kick' ? beat * 6 : beat * 2.5;
    const thighL = norm('leftUpperLeg');
    if (thighL) {
      // Negative X swings leg forward (+Z in VRM space), positive Z spreads left leg outward (+X in VRM space).
      thighL.rotation.set((p.legSwing - kick) * 0.6 * DEG, 0, safeSpreadL * DEG);
    }
    const thighR = norm('rightUpperLeg');
    if (thighR) {
      thighR.rotation.set((p.legSwing + kick) * 0.6 * DEG, 0, -safeSpreadR * DEG);
    }
    const kneeL = norm('leftLowerLeg');
    if (kneeL) kneeL.rotation.set(5 * DEG, 0, 0);
    const kneeR = norm('rightLowerLeg');
    if (kneeR) kneeR.rotation.set(5 * DEG, 0, 0);
    // Point toes downward along the shin axis so feet tuck cleanly inside the striker cowling.
    const footL = norm('leftFoot');
    if (footL) footL.rotation.set(52 * DEG, 0, 0);
    const footR = norm('rightFoot');
    if (footR) footR.rotation.set(52 * DEG, 0, 0);

    // Advance humanoid sync + SpringBone hair/ribbon/skirt physics.
    vrm.update(dt);
    this.character.updateMatrixWorld(true);

    // Express unit positions in character.parent space (same local frame as this.units).
    const parent = this.character.parent;
    if (parent) {
      parent.updateMatrixWorld(true);
      this.invParent.copy(parent.matrixWorld).invert();
    } else {
      this.invParent.identity();
    }

    // Character dorsal (+Z in game body space) transformed into parent local space.
    this.dorsal.set(0, 0, 1).applyQuaternion(this.character.quaternion).normalize();

    this.units.forEach((unit, i) => {
      const isLeft = i === 0;
      const side = isLeft ? -1 : 1;
      const fit = isLeft ? cache.fitL : cache.fitR;
      const lowerLeg = rawOrNorm(isLeft ? 'leftLowerLeg' : 'rightLowerLeg');
      const foot = rawOrNorm(isLeft ? 'leftFoot' : 'rightFoot');

      unit.scale.setScalar(fit.scale);
      if (lowerLeg && foot) {
        lowerLeg.getWorldPosition(this.kneePos).applyMatrix4(this.invParent);
        foot.getWorldPosition(this.footPos).applyMatrix4(this.invParent);
        this.axisUp.subVectors(this.kneePos, this.footPos);
        if (this.axisUp.lengthSq() > 1e-5) {
          this.axisUp.normalize();
          this.axisBack.copy(this.dorsal).addScaledVector(this.axisUp, -this.dorsal.dot(this.axisUp));
          if (this.axisBack.lengthSq() < 1e-5) this.axisBack.set(0, 1, 0);
          else this.axisBack.normalize();
          this.axisRight.crossVectors(this.axisUp, this.axisBack).normalize();
          this.axisBack.crossVectors(this.axisRight, this.axisUp).normalize();
          this.basis.makeBasis(this.axisRight, this.axisUp, this.axisBack);
          unit.quaternion.setFromRotationMatrix(this.basis);
          unit.position
            .copy(this.kneePos)
            .addScaledVector(this.axisRight, fit.position.x)
            .addScaledVector(this.axisUp, fit.position.y)
            .addScaledVector(this.axisBack, fit.position.z);
        } else {
          unit.position.set(side * 0.24, -0.32, 0.78);
          unit.rotation.set(-Math.PI / 2, 0, 0);
        }
      } else {
        unit.position.set(side * 0.24, -0.32, 0.78);
        unit.rotation.set(-Math.PI / 2, 0, 0);
      }

      const vanes = this.part(unit, 'vanes');
      if (vanes) vanes.rotation.y += limp ? 0 : dt * Math.PI * 2 * (state === 'BOOST' ? 11 : 6) * side;
      const exhaust = this.part(unit, 'exhaust');
      if (exhaust) exhaust.scale.y = Math.max(0.001, p.exhaust);
    });

    // Weapons: anchor relative to hands when present while keeping barrel aimed forward along -Z.
    this.guns.forEach((gun, i) => {
      const isLeftGun = this.guns.length > 1 && i === 0;
      const side = this.guns.length === 1 ? 1 : i === 0 ? -1 : 1;
      const hand = rawOrNorm(isLeftGun ? 'leftHand' : 'rightHand');
      if (hand) {
        hand.getWorldPosition(this.point).applyMatrix4(this.invParent);
        gun.position.set(this.point.x, this.point.y, this.point.z - 0.14 + recoil);
      } else {
        gun.position.set(side * 0.25, -0.08 + bob, -0.72 + recoil);
      }
      gun.rotation.z = p.roll * DEG * 0.4;
      gun.rotation.x = idling && this.idle === 'calibrate' ? -0.1 + Math.sin(this.time * 0.9) * 0.06 : 0;
    });
    if (this.melee) {
      const inHand = swing > 0;
      const rHand = inHand ? rawOrNorm('rightHand') : null;
      if (rHand) {
        rHand.getWorldPosition(this.point).applyMatrix4(this.invParent);
        this.melee.position.set(this.point.x + 0.05, this.point.y + 0.04, this.point.z - 0.18);
      } else {
        this.melee.position.set(inHand ? 0.4 : -0.14, inHand ? 0.05 : 0.27 + bob, inHand ? -0.7 : 0.05);
      }
      this.melee.rotation.set(inHand ? 0.9 - swung * 1.8 : 0.12, inHand ? 0 : 0.5, 0);
    }
  }
}
