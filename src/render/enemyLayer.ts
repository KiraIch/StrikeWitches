/** Original placeholder shapes for enemies, attacks and the hexagonal shield. Reads WorldState only. */
import * as THREE from 'three';
import type { WorldState } from '../app/simulation';
import type { EnemyState } from '../core/types';
import { coreVisible, isMarked } from '../enemy/hitbox';
import type { Vec3 } from '../core/math';
import type { Registry } from '../data/registry';

/** Telegraph line of 04 §4.4. */
const TELEGRAPH_DIAMETER_M = 0.15;
const TELEGRAPH_OPACITY = 0.35;
const CHARGE_BLINK_HZ = 8;
const BOLT_CAPACITY = 300;
const SHARDS = 60;
const SHARD_LIFE_SEC = 1.2;
const EFFECT_LIFE_SEC = 0.3;

interface PlateView {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>;
  edges: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
}

interface EnemyView {
  group: THREE.Group;
  plates: PlateView[];
  core: THREE.Mesh | null;
}

export class EnemyLayer {
  private readonly views = new Map<string, EnemyView>();
  private readonly beams: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly beamShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true).translate(0, 0.5, 0);
  private readonly bolts: THREE.InstancedMesh;
  private readonly shield = new THREE.Group();
  private readonly shards: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly shardVelocity: THREE.Vector3[] = [];
  private shardLife = 0;
  /** Original abstract effects: a fading arc for a swing and a hexagon ring for a cast. */
  private swing: { mesh: THREE.Mesh; life: number } | null = null;
  private cast: { mesh: THREE.Mesh; life: number } | null = null;
  private readonly dummy = new THREE.Object3D();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly registry: Registry,
    shieldRadiusM: number,
  ) {
    const boltColor = registry.asset('vis.attack.bolt_red')?.placeholder.color ?? '#ff4a3a';
    this.bolts = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: boltColor }), BOLT_CAPACITY);
    this.bolts.frustumCulled = false;
    scene.add(this.bolts);
    this.buildShield(shieldRadiusM);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(SHARDS * 3), 3));
    this.shards = new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#ffffff', size: 3, transparent: true }));
    this.shards.frustumCulled = false;
    this.shards.visible = false;
    scene.add(this.shards);
    // Fixed directions on a spiral, so the burst needs no random numbers.
    for (let i = 0; i < SHARDS; i++) {
      const y = 1 - (2 * i) / (SHARDS - 1);
      const r = Math.sqrt(1 - y * y);
      this.shardVelocity.push(new THREE.Vector3(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r).multiplyScalar(12 + (i % 5) * 5));
    }
  }

  /** A plain hexagon: translucent face, outline and three spokes. */
  private buildShield(radius: number): void {
    const color = this.registry.asset('vis.fx.shield')?.placeholder.color ?? '#7ad0ff';
    const face = new THREE.Mesh(
      new THREE.CircleGeometry(radius, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }),
    );
    const points: THREE.Vector3[] = [];
    const corner = (i: number, r: number) => new THREE.Vector3(Math.cos((i * Math.PI) / 3) * r, Math.sin((i * Math.PI) / 3) * r, 0);
    for (const r of [radius, radius * 0.55]) {
      for (let i = 0; i < 6; i++) points.push(corner(i, r), corner(i + 1, r));
    }
    for (let i = 0; i < 6; i++) points.push(corner(i, radius * 0.55), corner(i, radius));
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints(points),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }),
    );
    this.shield.add(face, lines);
    this.shield.visible = false;
    this.scene.add(this.shield);
  }

  private build(enemy: EnemyState): EnemyView {
    const data = this.registry.enemy(enemy.defId);
    const color = this.registry.asset(data.visualId)?.placeholder.color ?? '#2b2650';
    const group = new THREE.Group();
    const plates = data.plates.map((plate) => {
      const [x, y, z] = plate.sizeM;
      const geometry =
        plate.shape === 'sphere' ? new THREE.IcosahedronGeometry(Math.min(x, y, z) / 2, 1) : new THREE.BoxGeometry(x, y, z);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color, transparent: true }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color: '#8d84d8' }));
      mesh.position.set(...plate.offsetM);
      mesh.add(edges);
      group.add(mesh);
      return { mesh, edges };
    });
    let core: THREE.Mesh | null = null;
    if (data.core) {
      core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(data.core.diameterM / 2),
        new THREE.MeshBasicMaterial({ color: this.registry.asset('vis.fx.core_glow')?.placeholder.color ?? '#ff3040' }),
      );
      core.position.set(...data.core.offsetM);
      group.add(core);
    }
    this.scene.add(group);
    return { group, plates, core };
  }

  private burst(at: THREE.Vector3): void {
    const position = this.shards.geometry.getAttribute('position');
    for (let i = 0; i < SHARDS; i++) position.setXYZ(i, at.x, at.y, at.z);
    this.shardLife = SHARD_LIFE_SEC;
    this.shards.visible = true;
  }

  private dispose(view: EnemyView): void {
    this.scene.remove(view.group);
    view.group.traverse((node) => {
      if (node instanceof THREE.Mesh || node instanceof THREE.LineSegments) {
        node.geometry.dispose();
        (node.material as THREE.Material).dispose();
      }
    });
  }

  private flash(geometry: THREE.BufferGeometry, color: string): { mesh: THREE.Mesh; life: number } {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material);
    this.scene.add(mesh);
    return { mesh, life: EFFECT_LIFE_SEC };
  }

  private drop(effect: { mesh: THREE.Mesh } | null): void {
    if (!effect) return;
    this.scene.remove(effect.mesh);
    effect.mesh.geometry.dispose();
    (effect.mesh.material as THREE.Material).dispose();
  }

  showSwing(origin: Vec3, direction: Vec3, rangeM: number, arcDeg: number): void {
    this.drop(this.swing);
    const arc = (arcDeg * Math.PI) / 180;
    // A flat arc in the XY plane, turned so its middle points forward (-Z) and lies level.
    const geometry = new THREE.RingGeometry(rangeM * 0.75, rangeM, 24, 1, Math.PI / 2 - arc / 2, arc).rotateX(-Math.PI / 2);
    this.swing = this.flash(geometry, '#d8f0ff');
    this.swing.mesh.position.set(origin.x, origin.y, origin.z);
    this.swing.mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(direction.x, direction.y, direction.z),
    );
  }

  showCast(): void {
    this.drop(this.cast);
    const color = this.registry.asset('vis.fx.cast_circle')?.placeholder.color ?? '#9ad8ff';
    this.cast = this.flash(new THREE.RingGeometry(1.7, 2, 6).rotateX(-Math.PI / 2), color);
  }

  private fade(effect: { mesh: THREE.Mesh; life: number } | null, dt: number): void {
    if (!effect) return;
    effect.life = Math.max(0, effect.life - dt);
    (effect.mesh.material as THREE.MeshBasicMaterial).opacity = (effect.life / EFFECT_LIFE_SEC) * 0.7;
    effect.mesh.visible = effect.life > 0;
  }

  update(world: WorldState, playerPosition: THREE.Vector3, playerOrientation: THREE.Quaternion, frameSec: number): void {
    // Particles run in world time.
    const particleSec = frameSec * world.timeScale;
    this.fade(this.swing, particleSec);
    this.fade(this.cast, particleSec);
    this.cast?.mesh.position.copy(playerPosition).add(new THREE.Vector3(0, -1, 0));
    const alive = new Set(world.enemies.map((e) => e.actorId));
    for (const [id, view] of this.views) {
      if (alive.has(id)) continue;
      this.burst(view.group.position);
      this.dispose(view);
      this.views.delete(id);
    }

    let beamCount = 0;
    for (const enemy of world.enemies) {
      let view = this.views.get(enemy.actorId);
      if (!view) this.views.set(enemy.actorId, (view = this.build(enemy)));
      view.group.position.set(enemy.position.x, enemy.position.y, enemy.position.z);
      const q = enemy.orientation;
      view.group.quaternion.set(q.x, q.y, q.z, q.w);
      enemy.plates.forEach((plate, i) => {
        const { mesh, edges } = view.plates[i]!;
        mesh.visible = plate.state !== 'BROKEN';
        const regrowing = plate.state === 'REGENERATING';
        mesh.material.opacity = regrowing ? 0.35 : 1;
        mesh.material.emissive.set(regrowing ? '#ffffff' : '#000000');
        edges.material.color.set(plate.state === 'CRACKED' ? '#ffb060' : '#8d84d8');
      });
      if (view.core) {
        const data = this.registry.enemy(enemy.defId);
        view.core.visible = coreVisible(data, enemy, world.simTime);
        // A marked core shows through the shell.
        const material = view.core.material as THREE.MeshBasicMaterial;
        const through = isMarked(enemy, world.simTime) && enemy.core!.markReveals;
        material.depthTest = !through;
        view.core.renderOrder = through ? 2 : 0;
      }
      beamCount = this.drawAttack(enemy, world.simTime, beamCount);
    }
    for (let i = beamCount; i < this.beams.length; i++) this.beams[i]!.visible = false;

    let count = 0;
    for (const bolt of world.bolts.items) {
      if (!bolt.active) continue;
      this.dummy.position.set(bolt.position.x, bolt.position.y, bolt.position.z);
      this.dummy.scale.setScalar(Math.max(bolt.radiusM, 0.3) * (bolt.fadeSec > 0 ? bolt.fadeSec * 2 : 1));
      this.dummy.updateMatrix();
      this.bolts.setMatrixAt(count++, this.dummy.matrix);
    }
    this.bolts.count = count;
    this.bolts.instanceMatrix.needsUpdate = true;

    const state = world.player.shieldState;
    this.shield.visible = state !== 'DOWN';
    this.shield.position.copy(playerPosition).add(new THREE.Vector3(0, 0, -1).applyQuaternion(playerOrientation));
    this.shield.quaternion.copy(playerOrientation);
    this.shield.scale.setScalar(state === 'DEPLOYING' ? 0.6 : 1);

    if (this.shardLife > 0) {
      this.shardLife -= particleSec;
      const position = this.shards.geometry.getAttribute('position');
      this.shardVelocity.forEach((v, i) =>
        position.setXYZ(i, position.getX(i) + v.x * particleSec, position.getY(i) + v.y * particleSec, position.getZ(i) + v.z * particleSec),
      );
      position.needsUpdate = true;
      this.shards.material.opacity = Math.max(0, this.shardLife / SHARD_LIFE_SEC);
      this.shards.visible = this.shardLife > 0;
    }
  }

  private drawAttack(enemy: EnemyState, simTime: number, index: number): number {
    const attack = enemy.attack;
    if (!attack) return index;
    const data = this.registry.enemyAttack(attack.attackId);
    const color = this.registry.asset(data.visualId)?.placeholder.color ?? '#ff2a2a';
    for (const beam of attack.beams) {
      let mesh = this.beams[index];
      if (!mesh) {
        mesh = new THREE.Mesh(this.beamShape, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
        mesh.frustumCulled = false;
        this.beams.push(mesh);
        this.scene.add(mesh);
      }
      let width = data.widthM;
      let opacity = 0.9;
      if (attack.phase === 'TELEGRAPH') {
        width = TELEGRAPH_DIAMETER_M;
        opacity = TELEGRAPH_OPACITY;
      } else if (attack.phase === 'CHARGE') {
        const progress = 1 - Math.max(0, attack.timer) / data.chargeSec;
        width = TELEGRAPH_DIAMETER_M + (data.widthM - TELEGRAPH_DIAMETER_M) * progress * 0.6;
        opacity = Math.floor(simTime * CHARGE_BLINK_HZ * 2) % 2 === 0 ? 0.7 : 0.25;
      }
      // A bolt attack only warns with a line; its bolts are drawn separately.
      mesh.visible = true;
      mesh.material.color.set(color);
      mesh.material.opacity = opacity;
      mesh.position.set(beam.origin.x, beam.origin.y, beam.origin.z);
      mesh.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(beam.direction.x, beam.direction.y, beam.direction.z),
      );
      mesh.scale.set(width, beam.lengthM, width);
      index++;
    }
    return index;
  }
}
