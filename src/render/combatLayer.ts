/** Marked blasts, lit mines, the cover of a guard, the thread of a mender and pickups. Everything is instanced and reused. */
import * as THREE from 'three';
import type { WorldState } from '../app/simulation';
import type { Vec3 } from '../core/math';
import type { Registry } from '../data/registry';
import { boundingRadius } from '../enemy/hitbox';

const MAX_SPHERES = 96;
const MAX_LINKS = 48;
const MAX_ITEMS = 24;

export class CombatLayer {
  private readonly dummy = new THREE.Object3D();
  private readonly fill: THREE.InstancedMesh;
  private readonly edge: THREE.InstancedMesh;
  private readonly cover: THREE.InstancedMesh;
  private readonly knit: THREE.InstancedMesh;
  private readonly items: Record<'hp' | 'mp', THREE.InstancedMesh>;
  private readonly links: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly ends = new Float32Array(MAX_LINKS * 6);
  private readonly counts = { fill: 0, edge: 0, cover: 0, knit: 0, hp: 0, mp: 0 };

  constructor(scene: THREE.Scene, private readonly registry: Registry) {
    const glass = (color: string, opacity: number, wireframe = false) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, wireframe, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material, count);
      mesh.count = 0;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    };
    this.fill = instanced(new THREE.IcosahedronGeometry(1, 2), glass('#ff2a36', 0.14), MAX_SPHERES);
    this.edge = instanced(new THREE.IcosahedronGeometry(1, 1), glass('#ff5a4a', 0.4, true), MAX_SPHERES);
    this.cover = instanced(new THREE.IcosahedronGeometry(1, 1), glass('#ff7a86', 0.22, true), MAX_LINKS);
    this.knit = instanced(new THREE.IcosahedronGeometry(1, 0), glass('#ffe2c4', 0.4, true), MAX_LINKS);
    this.items = {
      hp: instanced(new THREE.OctahedronGeometry(2.4), glass('#7dffb0', 0.9), MAX_ITEMS),
      mp: instanced(new THREE.OctahedronGeometry(2.4), glass('#7ac8ff', 0.9), MAX_ITEMS),
    };
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(this.ends, 3));
    this.links = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ff6a78', transparent: true, opacity: 0.7, depthWrite: false }));
    this.links.frustumCulled = false;
    scene.add(this.links);
  }

  private put(mesh: THREE.InstancedMesh, index: number, at: Vec3, scale: number, spin = 0): number {
    if (index >= mesh.instanceMatrix.count) return index;
    this.dummy.position.set(at.x, at.y, at.z);
    this.dummy.rotation.set(0, spin, 0);
    this.dummy.scale.setScalar(scale);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
    return index + 1;
  }

  /** The outer shell is the reach; the inner one fills it as the time runs out. */
  private warn(at: Vec3, radiusM: number, progress: number): void {
    const n = this.counts;
    n.edge = this.put(this.edge, n.edge, at, radiusM);
    n.fill = this.put(this.fill, n.fill, at, radiusM * Math.max(0.05, progress));
  }

  update(world: WorldState): void {
    const n = this.counts;
    n.fill = n.edge = n.cover = n.knit = n.hp = n.mp = 0;
    for (const blast of world.blasts.items) if (blast.active) this.warn(blast.position, blast.radiusM, 1 - blast.timer / blast.totalSec);
    let links = 0;
    const link = (a: Vec3, b: Vec3) => this.ends.set([a.x, a.y, a.z, b.x, b.y, b.z], links++ * 6);
    for (const enemy of world.enemies) {
      const data = this.registry.enemy(enemy.defId);
      const fuse = data.tactics?.fuse;
      if (fuse && enemy.fuseSec >= 0) this.warn(enemy.position, fuse.blastRadiusM, 1 - enemy.fuseSec / fuse.fuseSec);
      const mend = data.tactics?.mend;
      if (mend && enemy.windupSec > 0 && links < MAX_LINKS) {
        const patient = world.enemies.find((e) => e.actorId === enemy.mendTargetId);
        if (patient) {
          link(enemy.position, patient.position);
          // A net that tightens until the shell is whole.
          const size = boundingRadius(this.registry.enemy(patient.defId)) * (1.1 + enemy.windupSec / mend.warnSec);
          n.knit = this.put(this.knit, n.knit, patient.position, size, world.simTime * 1.5);
        }
      }
      if (enemy.guardedBy === null || enemy.disguised || links >= MAX_LINKS) continue;
      for (const guard of world.enemies) {
        if (guard.actorId !== enemy.guardedBy) continue;
        link(guard.position, enemy.position);
        n.cover = this.put(this.cover, n.cover, enemy.position, boundingRadius(data) * 1.15, world.simTime * 0.6);
        break;
      }
    }
    for (const item of world.pickups.items) {
      if (!item.active) continue;
      // It shrinks away in its last seconds.
      n[item.kind] = this.put(this.items[item.kind], n[item.kind], item.position, Math.min(1, item.lifeSec / 3), world.simTime * 2);
    }
    const meshes = { fill: this.fill, edge: this.edge, cover: this.cover, knit: this.knit, ...this.items };
    for (const key of Object.keys(n) as (keyof typeof n)[]) {
      const mesh = meshes[key];
      mesh.visible = n[key] > 0;
      mesh.count = n[key];
      if (n[key] > 0) mesh.instanceMatrix.needsUpdate = true;
    }
    this.links.visible = links > 0;
    this.links.geometry.setDrawRange(0, links * 2);
    if (links > 0) this.links.geometry.getAttribute('position').needsUpdate = true;
  }
}
