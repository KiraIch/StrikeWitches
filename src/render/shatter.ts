/** Instanced hull shards: one draw, fixed capacity, the oldest is replaced. */
import * as THREE from 'three';
import { createRng, nextRandom } from '../core/rng';

const GRAVITY = 4;

export class Shards {
  private readonly mesh: THREE.InstancedMesh;
  private readonly position: THREE.Vector3[];
  private readonly velocity: THREE.Vector3[];
  private readonly spin: THREE.Vector3[];
  private readonly life: number[];
  private readonly size: number[];
  private readonly rng = createRng(31);
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private next = 0;
  /** Upper bound of the flakes still falling. */
  private live = 0;
  /** Lowered by auto degrade. */
  share = 1;

  constructor(scene: THREE.Scene, private readonly capacity: number) {
    // An uneven five-sided flake.
    const geometry = new THREE.CircleGeometry(1, 5).scale(1, 0.6, 1);
    this.mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), capacity);
    this.mesh.frustumCulled = false;
    const make = () => Array.from({ length: capacity }, () => new THREE.Vector3());
    this.position = make();
    this.velocity = make();
    this.spin = make();
    this.life = new Array<number>(capacity).fill(0);
    this.size = new Array<number>(capacity).fill(0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < capacity; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.tint);
    }
    scene.add(this.mesh);
  }

  emit(at: { x: number; y: number; z: number }, count: number, speed: number, color: string, size: number): void {
    this.tint.set(color);
    const random = () => nextRandom(this.rng) * 2 - 1;
    this.live += Math.ceil(count * this.share);
    for (let n = 0; n < Math.ceil(count * this.share); n++) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      this.position[i]!.set(at.x, at.y, at.z);
      this.velocity[i]!.set(random(), random(), random()).multiplyScalar(speed);
      this.spin[i]!.set(random(), random(), random()).multiplyScalar(6);
      this.life[i] = 0.9 + nextRandom(this.rng) * 0.7;
      this.size[i] = size * (0.5 + nextRandom(this.rng));
      this.mesh.setColorAt(i, this.tint);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    this.mesh.visible = this.live > 0;
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i] = this.life[i]! - dt;
      if (this.life[i]! > 0) live++;
      this.velocity[i]!.y -= GRAVITY * dt;
      this.position[i]!.addScaledVector(this.velocity[i]!, dt);
      const spin = this.spin[i]!;
      const age = this.life[i]!;
      this.dummy.position.copy(this.position[i]!);
      this.dummy.rotation.set(spin.x * age, spin.y * age, spin.z * age);
      this.dummy.scale.setScalar(this.size[i]! * Math.max(0, Math.min(1, age * 2)));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.live = live;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
