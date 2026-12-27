/** Poses the pilot's joints and carries flight units and weapons. Reads WorldState; a model without
 * named joints (a swapped-in GLB) simply keeps the fixed mounting points. */
import * as THREE from 'three';
import type { WeaponState, WitchState } from '../core/types';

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

export class WitchView {
  private readonly pose = rest();
  private time = 0;
  private castSec = 0;
  private readonly matrix = new THREE.Matrix4();
  private readonly point = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly goal = rest();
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
    this.guns.forEach((gun, i) => {
      const side = this.guns.length === 1 ? 1 : i === 0 ? -1 : 1;
      gun.position.set(side * 0.25, -0.08 + bob, -0.72 + recoil);
      gun.rotation.z = p.roll * DEG * 0.4;
      // The muzzle hangs a little and slowly finds its line.
      gun.rotation.x = idling && this.idle === 'calibrate' ? -0.1 + Math.sin(this.time * 0.9) * 0.06 : 0;
    });
    if (this.melee) {
      const inHand = swing > 0;
      this.melee.position.set(inHand ? 0.4 : -0.14, inHand ? 0.05 : 0.27 + bob, inHand ? -0.7 : 0.05);
      this.melee.rotation.set(inHand ? (0.9 - swung * 1.8) : 0.12, inHand ? 0 : 0.5, 0);
    }
  }
}
