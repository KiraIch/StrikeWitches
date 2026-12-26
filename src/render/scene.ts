/** Three.js view of WorldState. Reads only; never changes the simulation. */
import * as THREE from 'three';
import type { WorldState } from '../app/simulation';
import { createPlaceholder } from '../assets/placeholders';
import { MAX_PROJECTILES } from '../combat/projectiles';
import { FORWARD, quatFromAxisAngle, quatMul, RIGHT, rotate, UP, v3, type Quat, type Vec3 } from '../core/math';
import { createRng, nextRandom } from '../core/rng';
import { leadPoint } from '../combat/lock';
import { coreVisible, isMarked, toVec, worldPoint } from '../enemy/hitbox';
import { EnemyLayer } from './enemyLayer';
import type { Loadout } from '../core/types';
import type { Registry } from '../data/registry';

/** 02 §2.3: camera smoothing time constant, and the share of recoil the camera follows. */
const CAMERA_TAU_SEC = 0.08;
const RECOIL_FOLLOW = 0.3;

const toQuat = (q: Quat) => new THREE.Quaternion(q.x, q.y, q.z, q.w);
const lerpVec = (a: Vec3, b: Vec3, t: number) =>
  new THREE.Vector3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
const slerp = (a: Quat, b: Quat, t: number): Quat => {
  const q = toQuat(a).slerp(toQuat(b), t);
  return { x: q.x, y: q.y, z: q.z, w: q.w };
};

/** Screen direction (x right, y down) toward an attacker that is out of view. */
export interface ScreenThreat {
  x: number;
  y: number;
}

export interface Marker {
  x: number;
  y: number;
  visible: boolean;
}

export class SceneView {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly body = new THREE.Group();
  private readonly targets: THREE.Mesh[] = [];
  private readonly bullets: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private offset: THREE.Vector3 | null = null;
  private readonly enemyLayer: EnemyLayer;
  readonly threats: ScreenThreat[] = [];
  /** Screen markers for the locked enemy, its intercept point and revealed cores. */
  lock: Marker | null = null;
  lead: Marker | null = null;
  readonly coreMarks: Marker[] = [];
  private maxPixelRatio = 2;
  /** Screen position of the point straight ahead of the body. */
  readonly nose: Marker = { x: 0, y: 0, visible: false };

  constructor(
    canvas: HTMLCanvasElement,
    private readonly registry: Registry,
    loadout: Loadout,
    characterVisualId: string,
    world: WorldState,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.camera = new THREE.PerspectiveCamera(registry.tuning.camera.fovDeg, 1, 0.1, 12000);
    this.scene.background = new THREE.Color('#8fb8dc');
    this.scene.fog = new THREE.Fog('#8fb8dc', 1500, 9000);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#35506a', 2));
    const sun = new THREE.DirectionalLight('#fff4dc', 1.5);
    sun.position.set(1, 2, 1);
    this.scene.add(sun);
    this.buildEnvironment();
    this.buildBody(characterVisualId, loadout);

    for (const target of world.targets) {
      const mesh = new THREE.Mesh(
        new THREE.IcosahedronGeometry(target.radiusM, 1),
        new THREE.MeshBasicMaterial({ color: '#ffb000', wireframe: true }),
      );
      mesh.position.set(target.position.x, target.position.y, target.position.z);
      this.targets.push(mesh);
      this.scene.add(mesh);
    }

    this.bullets = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.15, 0.15, 6),
      new THREE.MeshBasicMaterial({ color: '#fff0a0' }),
      MAX_PROJECTILES,
    );
    this.bullets.frustumCulled = false;
    this.scene.add(this.bullets);
    const character = registry.character(world.player.defId);
    this.enemyLayer = new EnemyLayer(this.scene, registry, character.shieldRadiusM);
    this.resize();
    window.addEventListener('resize', this.onResize);
  }

  private buildEnvironment(): void {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(24000, 24000), new THREE.MeshLambertMaterial({ color: '#27567a' }));
    sea.rotation.x = -Math.PI / 2;
    this.scene.add(sea);
    const grid = new THREE.GridHelper(12000, 60, '#5d8fb0', '#3d7095');
    grid.position.y = 0.5;
    this.scene.add(grid);

    // Drifting puffs give a sense of speed. Seeded so every run looks the same.
    const rng = createRng(7);
    const points: number[] = [];
    for (let i = 0; i < 1200; i++) {
      points.push((nextRandom(rng) - 0.5) * 7000, 100 + nextRandom(rng) * 1400, (nextRandom(rng) - 0.5) * 7000);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.scene.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#ffffff', size: 4 })));
  }

  private collectThreats(world: WorldState): void {
    this.threats.length = 0;
    for (const enemy of world.enemies) {
      if (!enemy.attack) continue;
      const local = new THREE.Vector3(enemy.position.x, enemy.position.y, enemy.position.z).applyMatrix4(
        this.camera.matrixWorldInverse,
      );
      const projected = local.clone().applyMatrix4(this.camera.projectionMatrix);
      if (local.z < 0 && Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1) continue;
      this.threats.push({ x: local.x, y: -local.y });
    }
  }

  /** Simple primitives only: a capsule, two cones for the striker units, boxes for weapons. */
  private buildBody(characterVisualId: string, loadout: Loadout): void {
    const asset = (id: string) => this.registry.asset(id);
    const torso = createPlaceholder(asset(characterVisualId));
    torso.rotation.x = -Math.PI / 2.4;
    this.body.add(torso);
    for (const side of [-1, 1]) {
      const unit = createPlaceholder(asset(this.registry.striker(loadout.strikerId).visualId));
      unit.rotation.x = -Math.PI / 2;
      unit.position.set(side * 0.22, -0.3, 1);
      this.body.add(unit);
    }
    const main = asset(this.registry.weapon(loadout.mainWeaponId).visualId);
    for (const side of loadout.dualWield ? [-1, 1] : [1]) {
      const gun = createPlaceholder(main);
      gun.position.set(side * 0.45, -0.1, -0.5);
      this.body.add(gun);
    }
    if (loadout.secondaryWeaponId) {
      const second = createPlaceholder(asset(this.registry.weapon(loadout.secondaryWeaponId).visualId));
      second.position.set(-0.3, 0.3, 0.2);
      second.rotation.x = Math.PI / 5;
      this.body.add(second);
    }
    this.scene.add(this.body);
  }

  showSwing(origin: Vec3, direction: Vec3, rangeM: number, arcDeg: number): void {
    this.enemyLayer.showSwing(origin, direction, rangeM, arcDeg);
  }

  showCast(): void {
    this.enemyLayer.showCast();
  }

  private project(point: Vec3): Marker {
    const p = new THREE.Vector3(point.x, point.y, point.z).project(this.camera);
    return {
      x: ((p.x + 1) / 2) * window.innerWidth,
      y: ((1 - p.y) / 2) * window.innerHeight,
      visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1,
    };
  }

  private collectMarkers(world: WorldState): void {
    this.lock = this.lead = null;
    this.coreMarks.length = 0;
    const main = this.registry.weapon(world.player.weapons.main.weaponId).ranged;
    for (const enemy of world.enemies) {
      const data = this.registry.enemy(enemy.defId);
      if (data.core && isMarked(enemy, world.simTime) && coreVisible(data, enemy, world.simTime)) {
        this.coreMarks.push(this.project(worldPoint(enemy, toVec(data.core.offsetM))));
      }
      if (enemy.actorId !== world.player.lockTargetId) continue;
      this.lock = this.project(enemy.position);
      const lead = main && leadPoint(world.player.position, enemy.position, enemy.velocity, main.muzzleVelocityMps);
      if (lead) this.lead = this.project(lead);
    }
  }

  setMaxPixelRatio(ratio: number): void {
    if (ratio === this.maxPixelRatio) return;
    this.maxPixelRatio = ratio;
    this.resize();
  }

  private readonly onResize = () => this.resize();

  /** Frees GPU resources when the sortie is left. */
  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.scene.traverse((object) => {
      const mesh = object as Partial<THREE.Mesh>;
      // Instance buffers are not freed by disposing the geometry.
      if (object instanceof THREE.InstancedMesh) object.dispose();
      mesh.geometry?.dispose();
      for (const material of [mesh.material].flat()) material?.dispose();
    });
    this.renderer.dispose();
  }

  private resize(): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.maxPixelRatio));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera.updateProjectionMatrix();
  }

  render(world: WorldState, alpha: number, frameSec: number): void {
    const t = this.registry.tuning.camera;
    const player = world.player;
    const position = lerpVec(world.previous.position, player.position, alpha);
    const orientation = slerp(world.previous.orientation, player.orientation, alpha);
    const look = slerp(world.previous.look, world.look.orientation, alpha);
    this.body.position.copy(position);
    this.body.quaternion.copy(toQuat(orientation));

    // Smooth the offset, not the absolute position, so the camera never lags behind at speed.
    const desired = rotate(look, v3(0, t.heightM, t.distanceM));
    const target = new THREE.Vector3(desired.x, desired.y, desired.z);
    this.offset ??= target.clone();
    this.offset.lerp(target, 1 - Math.exp(-frameSec / CAMERA_TAU_SEC));
    this.camera.position.copy(position).add(this.offset);
    const kick = quatMul(
      quatFromAxisAngle(rotate(look, UP), player.recoilYawDeg * RECOIL_FOLLOW),
      quatFromAxisAngle(rotate(look, RIGHT), player.recoilPitchDeg * RECOIL_FOLLOW),
    );
    this.camera.quaternion.copy(toQuat(quatMul(kick, look)));

    const fov = player.flightState === 'BOOST' ? t.boostFovDeg : t.fovDeg;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-frameSec / 0.15));
    this.camera.updateProjectionMatrix();

    world.targets.forEach((dummyTarget, i) => {
      const flash = dummyTarget.lastHitTime >= 0 && world.simTime - dummyTarget.lastHitTime < 0.1;
      (this.targets[i]!.material as THREE.MeshBasicMaterial).color.set(flash ? '#ffffff' : '#ffb000');
    });

    let count = 0;
    for (const p of world.projectiles.items) {
      if (!p.active) continue;
      this.dummy.position.set(p.position.x, p.position.y, p.position.z);
      this.dummy.lookAt(p.position.x + p.velocity.x, p.position.y + p.velocity.y, p.position.z + p.velocity.z);
      this.dummy.updateMatrix();
      this.bullets.setMatrixAt(count++, this.dummy.matrix);
    }
    this.bullets.count = count;
    this.bullets.instanceMatrix.needsUpdate = true;

    this.camera.updateMatrixWorld();
    this.enemyLayer.update(world, position, toQuat(orientation), frameSec);
    this.collectThreats(world);
    this.collectMarkers(world);
    const ahead = rotate(orientation, FORWARD);
    const point = new THREE.Vector3(ahead.x, ahead.y, ahead.z).multiplyScalar(1000).add(position).project(this.camera);
    this.nose.visible = point.z < 1;
    this.nose.x = ((point.x + 1) / 2) * window.innerWidth;
    this.nose.y = ((1 - point.y) / 2) * window.innerHeight;
    this.renderer.render(this.scene, this.camera);
  }
}
