/** Original placeholder shapes for enemies, attacks and the hexagonal shield. Reads WorldState only. */
import * as THREE from 'three';
import type { WorldState } from '../app/simulation';
import type { EnemyData, EnemyLook, EnemyState, OrnamentKind } from '../core/types';
import { boundingRadius, cloudRadius, coreDataOf, coreVisible, isMarked } from '../enemy/hitbox';
import { disposeObject } from '../assets/library';
import type { Particles } from '../vfx/particles';
import { sigilGeometry } from '../vfx/sigil';
import type { Vec3 } from '../core/math';
import type { Registry } from '../data/registry';
import { shared } from '../assets/procedural/materials';
import { hullMaterials, plateGeometry, SECTION_TONES, wreckMaterial, type HullMaterials } from '../assets/procedural/neuroi';
import { ornamentGeometry } from '../assets/procedural/ornament';
import { Shards } from './shatter';

/** Telegraph line of 04 §4.4. */
const TELEGRAPH_DIAMETER_M = 0.15;
const TELEGRAPH_OPACITY = 0.35;
const CHARGE_BLINK_HZ = 8;
const BOLT_CAPACITY = 300;
const EFFECT_LIFE_SEC = 0.3;
const CAST_LIFE_SEC = 1;

interface EnemyView {
  group: THREE.Group;
  /** The simulation's own record, to tell a retreat from a kill once it is gone. */
  state: EnemyState;
  look: EnemyLook;
  plates: THREE.Mesh[];
  /** Hit points of each plate when first seen, to show wear before it cracks. */
  fullHp: number[];
  emberClock: number;
  /** Thin parts without collision: the fixed one, if any, then the rotors in the order of the look. */
  trim: THREE.Mesh[];
  rotors: { mesh: THREE.Mesh; radPerSec: number }[];
  materials: HullMaterials;
  /** Only while it is coming apart. */
  fade: THREE.MeshLambertMaterial | null;
  sizeClass: keyof typeof DEATH;
  radius: number;
  core: THREE.Mesh | null;
  /** 0, or 1 once the true core has its own mesh. */
  coreStage: number;
  /** Which plate held a wandering core when last drawn. */
  coreSlot: number | undefined;
  cloud: THREE.Mesh | null;
  /** Glowing sleeves around the section with a wandering core and the one it is about to enter. */
  sleeves: THREE.Mesh[];
  /** Raised around a type that sends shots back. */
  mirror: THREE.Mesh | null;
  disguise: THREE.Group | null;
}

/** Visual remains: seconds, shard count and camera kick in degrees. */
const DEATH = {
  small: { span: 0.45, shards: 16, shake: 0.05 },
  medium: { span: 0.8, shards: 32, shake: 0.12 },
  large: { span: 1.4, shards: 70, shake: 0.22 },
  fortress: { span: 2.2, shards: 120, shake: 0.35 },
};

/** Hull material by attack phase. */
const HULL = { TELEGRAPH: 'warn', CHARGE: 'charge', ACTIVE: 'active' } as const;
const SHIELD_CELLS = 19;
/** Share of hit points below which a whole plate starts to glow through. */
const WORN_RATIO = 0.7;
/** Seconds between embers from an open wound, and how many wounds of a body burn. */
const EMBER_SEC = 0.16;
const EMBER_MAX = 4;

interface Effect {
  peak?: number;
  mesh: THREE.Mesh | THREE.LineSegments;
  life: number;
  span: number;
}

export class EnemyLayer {
  private readonly views = new Map<string, EnemyView>();
  private readonly beams: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly beamShape = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, true).translate(0, 0.5, 0);
  private readonly bolts: THREE.InstancedMesh;
  private readonly shield = new THREE.Group();
  readonly shards: Shards;
  private readonly dying: { view: EnemyView; age: number; ring: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[] = [];
  private readonly ringTemplate: THREE.MeshBasicMaterial;
  /** Degrees of camera kick asked for since the view last took it. */
  impulse = 0;
  /** Original abstract effects: a fading arc for a swing and a hexagon ring for a cast. */
  private swing: Effect | null = null;
  private cast: Effect | null = null;
  private readonly cones: THREE.Mesh<THREE.ConeGeometry, THREE.MeshBasicMaterial>[] = [];
  /** Apex at the origin, opening along +Y, one unit long with a unit radius. */
  private readonly coneShape = new THREE.ConeGeometry(1, 1, 16, 1, true).rotateX(Math.PI).translate(0, 0.5, 0);
  private readonly dummy = new THREE.Object3D();
  private readonly alive = new Set<string>();
  private readonly temp = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly registry: Registry,
    shieldRadiusM: number,
    private readonly particles: Particles,
    private readonly reduceFlashes: boolean,
    shardCapacity = 200,
  ) {
    this.shards = new Shards(scene, shardCapacity);
    const boltColor = registry.asset('vis.attack.bolt_red')?.placeholder.color ?? '#ff4a3a';
    this.bolts = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), new THREE.MeshBasicMaterial({ color: boltColor }), BOLT_CAPACITY);
    this.bolts.frustumCulled = false;
    scene.add(this.bolts);
    this.buildShield(shieldRadiusM);
    this.ringTemplate = new THREE.MeshBasicMaterial({ color: '#BFF6FF', transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    this.buildWarmup();
  }

  /** Nineteen small hexagons and their outlines: this game's own shield. */
  private buildShield(radius: number): void {
    const color = this.registry.asset('vis.fx.shield')?.placeholder.color ?? '#7ad0ff';
    const cell = radius / 4.4;
    const face: number[] = [];
    const lines: number[] = [];
    let cells = 0;
    for (let q = -2; q <= 2; q++) {
      for (let r = -2; r <= 2; r++) {
        if (Math.abs(q + r) > 2 || cells >= SHIELD_CELLS) continue;
        cells++;
        const cx = cell * 1.5 * q;
        const cy = cell * Math.sqrt(3) * (r + q / 2);
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const b = ((i + 1) * Math.PI) / 3;
          const edge = cell * 0.92;
          face.push(cx, cy, 0, cx + Math.cos(a) * edge, cy + Math.sin(a) * edge, 0, cx + Math.cos(b) * edge, cy + Math.sin(b) * edge, 0);
          lines.push(cx + Math.cos(a) * edge, cy + Math.sin(a) * edge, 0, cx + Math.cos(b) * edge, cy + Math.sin(b) * edge, 0);
        }
      }
    }
    const geometry = (points: number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.shield.add(
      new THREE.Mesh(geometry(face), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.08, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false })),
      new THREE.LineSegments(geometry(lines), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.6, depthWrite: false })),
    );
    this.shield.visible = false;
    this.scene.add(this.shield);
  }

  /** Hidden meshes holding one material of every enemy shader until the sortie ends. */
  private buildWarmup(): void {
    const group = new THREE.Group();
    group.visible = false;
    const look = this.registry.visuals.enemies[0]!;
    const parts = [this.coreMaterial(false), haloMaterial(), cloudMaterial(), sleeveMaterial(), mirrorMaterial(), disguiseMaterial(true), disguiseMaterial(false)];
    for (const material of [...Object.values(hullMaterials(look)), wreckMaterial(look), this.ringTemplate, ...parts] as THREE.Material[]) {
      group.add(new THREE.Mesh(plateGeometry(look, [1, 1, 1]), material));
    }
    this.scene.add(group);
  }

  private build(enemy: EnemyState): EnemyView {
    const data = this.registry.enemy(enemy.defId);
    const look = this.registry.visuals.enemies.find((e) => e.assetId === data.visualId)!;
    const materials = hullMaterials(look);
    const group = new THREE.Group();
    const trunk = Math.max(...data.plates.map((p) => p.sizeM[0] * p.sizeM[1] * p.sizeM[2]));
    const plates = data.plates.map((plate) => {
      const volume = plate.sizeM[0] * plate.sizeM[1] * plate.sizeM[2];
      // Sections of a large body differ in tone: trunk, outer parts, thin caps.
      const tone = data.sizeClass === 'small' || data.sizeClass === 'medium' || volume > trunk * 0.7 ? 0 : volume > trunk * 0.12 ? 1 : 2;
      const geometry = shared(`plate|${look.assetId}|${plate.shape}|${plate.sizeM}|${tone}`, () =>
        plate.shape === 'sphere' ? sphereHull(Math.min(...plate.sizeM) / 2, look.hull) : plateGeometry(look, plate.sizeM, SECTION_TONES[tone]),
      );
      const mesh = new THREE.Mesh(geometry, materials.normal);
      mesh.position.set(...plate.offsetM);
      group.add(mesh);
      return mesh;
    });
    const adorn = (kind: OrnamentKind) =>
      new THREE.Mesh(shared(`trim|${look.assetId}|${kind}`, () => ornamentGeometry(kind, look, boundingRadius(data), halfBox(data.plates))), materials.normal);
    const rotors = (look.rotors ?? []).map(({ ornament, degPerSec }) => ({ mesh: adorn(ornament), radPerSec: THREE.MathUtils.degToRad(degPerSec) }));
    const trim = [...(look.ornament ? [adorn(look.ornament)] : []), ...rotors.map((r) => r.mesh)];
    for (const mesh of trim) group.add(mesh);
    let core: THREE.Mesh | null = null;
    if (data.core) {
      core = new THREE.Mesh(
        coreGeometry(),
        this.coreMaterial(false),
      );
      core.scale.setScalar(data.core.diameterM / 2);
      core.add(new THREE.Mesh(coreGeometry(), haloMaterial()));
      core.position.set(...data.core.offsetM);
      group.add(core);
    }
    let cloud: THREE.Mesh | null = null;
    if (data.core && data.traits.cloudShield) {
      cloud = new THREE.Mesh(
        shared(`cloud|${cloudRadius(data.core)}`, () => new THREE.IcosahedronGeometry(cloudRadius(data.core!), 2)),
        cloudMaterial(),
      );
      cloud.position.set(...data.core.offsetM);
      group.add(cloud);
    }
    const sleeves = data.tactics?.shift ? [0, 1].map(() => new THREE.Mesh(sleeveGeometry(), sleeveMaterial())) : [];
    for (const sleeve of sleeves) {
      sleeve.visible = false;
      group.add(sleeve);
    }
    let mirror: THREE.Mesh | null = null;
    if (data.tactics?.mirror) {
      mirror = new THREE.Mesh(mirrorGeometry(), mirrorMaterial());
      mirror.visible = false;
      group.add(mirror);
    }
    const disguise = data.traits.disguise ? this.buildDisguise(data.traits.disguise.kind, boundingRadius(data)) : null;
    this.scene.add(group);
    return { group, state: enemy, look, plates, fullHp: enemy.plates.map((p) => p.hp), emberClock: 0, trim, rotors, materials, fade: null, sizeClass: data.sizeClass, radius: boundingRadius(data), core, coreStage: 0, coreSlot: undefined, cloud, sleeves, mirror, disguise };
  }

  /** A marked core shows through the shell. */
  private coreMaterial(through: boolean): THREE.MeshBasicMaterial {
    const color = this.registry.asset('vis.fx.core_glow')?.placeholder.color ?? '#ff3040';
    return shared(`core|${through}`, () => new THREE.MeshBasicMaterial({ color, vertexColors: true, toneMapped: false, depthTest: !through }));
  }

  /** Bright debris is thinned and dimmed with reduced flashing. */
  private get flashShare(): number {
    return this.reduceFlashes ? 0.4 : 1;
  }

  /** White crystal shards, for a broken plate or a whole body. */
  shatter(at: Vec3, count: number): void {
    const color = this.reduceFlashes ? '#4A5A62' : (this.registry.asset('vis.fx.shatter')?.placeholder.color ?? '#ffffff');
    this.particles.emit(at, { count: Math.ceil(count * this.flashShare), speed: 30, life: 1.2, color });
  }

  /** A plain grey puff or a pale wedge hides a disguised body. Both are generic shapes. */
  private buildDisguise(kind: string, radius: number): THREE.Group {
    const group = new THREE.Group();
    const cloud = kind === 'cloud';
    const material = disguiseMaterial(cloud);
    for (let i = 0; i < 5; i++) {
      const size = radius * (i === 0 ? 0.8 : 0.5);
      const mesh = new THREE.Mesh(
        shared(`disguise|${cloud}|${size}`, () => (cloud ? new THREE.IcosahedronGeometry(size, 1) : new THREE.ConeGeometry(size, size * 1.6, 4))),
        material,
      );
      if (i > 0) mesh.position.set(Math.cos(i * 1.7) * radius * 0.6, cloud ? Math.sin(i * 2.3) * radius * 0.2 : 0, Math.sin(i * 1.7) * radius * 0.6);
      group.add(mesh);
    }
    this.scene.add(group);
    return group;
  }

  private dispose(view: EnemyView): void {
    this.scene.remove(view.group);
    disposeObject(view.group);
    view.fade?.dispose();
    if (view.disguise) {
      this.scene.remove(view.disguise);
      disposeObject(view.disguise);
    }
  }

  private drop(effect: Effect | null): void {
    if (!effect) return;
    this.scene.remove(effect.mesh);
    disposeObject(effect.mesh);
  }

  showSwing(origin: Vec3, direction: Vec3, rangeM: number, arcDeg: number): void {
    this.drop(this.swing);
    const arc = (arcDeg * Math.PI) / 180;
    // A flat arc in the XY plane, turned so its middle points forward (-Z) and lies level.
    const geometry = new THREE.RingGeometry(rangeM * 0.75, rangeM, 24, 1, Math.PI / 2 - arc / 2, arc).rotateX(-Math.PI / 2);
    const material = new THREE.MeshBasicMaterial({ color: this.reduceFlashes ? '#5F7684' : '#d8f0ff', transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
    this.swing = { peak: this.reduceFlashes ? 0.3 : 0.7, mesh: new THREE.Mesh(geometry, material), life: EFFECT_LIFE_SEC, span: EFFECT_LIFE_SEC };
    this.scene.add(this.swing.mesh);
    this.swing.mesh.position.set(origin.x, origin.y, origin.z);
    this.swing.mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(direction.x, direction.y, direction.z),
    );
  }

  showCast(): void {
    this.drop(this.cast);
    const color = this.registry.asset('vis.fx.cast_circle')?.placeholder.color ?? '#9ad8ff';
    const material = new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false });
    this.cast = { mesh: new THREE.LineSegments(sigilGeometry(2.4), material), life: CAST_LIFE_SEC, span: CAST_LIFE_SEC };
    this.scene.add(this.cast.mesh);
  }

  private fade(effect: Effect | null, dt: number): void {
    if (!effect) return;
    effect.life = Math.max(0, effect.life - dt);
    (effect.mesh.material as THREE.Material).opacity = (effect.life / effect.span) * (effect.peak ?? 0.7);
    effect.mesh.visible = effect.life > 0;
  }

  update(world: WorldState, playerPosition: THREE.Vector3, playerOrientation: THREE.Quaternion, frameSec: number): void {
    // Particles run in world time.
    const particleSec = frameSec * world.timeScale;
    this.fade(this.swing, particleSec);
    this.fade(this.cast, particleSec);
    this.cast?.mesh.position.copy(playerPosition).add(this.temp.set(0, -1, 0));
    this.cast?.mesh.rotateY(particleSec * 1.5);
    this.alive.clear();
    for (const e of world.enemies) this.alive.add(e.actorId);
    for (const [id, view] of this.views) {
      if (this.alive.has(id)) continue;
      if (view.state.withdrawn) this.dispose(view);
      else this.wreck(view);
      this.views.delete(id);
    }
    this.updateWrecks(particleSec);
    this.shards.update(particleSec);

    // A smooth 4 Hz swell while charging; steady with reduced flashing.
    const swell = this.reduceFlashes ? 1.3 : 0.9 + 0.4 * Math.sin(world.simTime * Math.PI * 8);
    let beamCount = 0;
    let coneCount = 0;
    for (const enemy of world.enemies) {
      let view = this.views.get(enemy.actorId);
      if (!view) this.views.set(enemy.actorId, (view = this.build(enemy)));
      const enemyData = this.registry.enemy(enemy.defId);
      const cloaked = enemy.disguised && enemy.cloakSec !== null;
      view.group.visible = !enemy.disguised || cloaked;
      if (view.disguise) {
        view.disguise.visible = enemy.disguised;
        view.disguise.position.set(enemy.position.x, enemy.position.y, enemy.position.z);
      }
      // The true core sits elsewhere and may be another size; a wandering one changes its section.
      if (enemy.coreStage !== view.coreStage || enemy.coreSlot !== view.coreSlot) {
        view.coreStage = enemy.coreStage;
        view.coreSlot = enemy.coreSlot;
        const core = coreDataOf(enemyData, enemy);
        if (view.core && core) {
          view.core.scale.setScalar(core.diameterM / 2);
          view.core.position.set(...core.offsetM);
          view.cloud?.position.set(...core.offsetM);
        }
      }
      if (view.cloud) view.cloud.visible = (enemy.cloud?.hp ?? 0) > 0;
      view.group.position.set(enemy.position.x, enemy.position.y, enemy.position.z);
      const q = enemy.orientation;
      view.group.quaternion.set(q.x, q.y, q.z, q.w);
      const { materials } = view;
      materials.charge.emissiveIntensity = swell;
      const phase = enemy.attack?.phase;
      // A launch or a lit fuse warns in the same way as a charging attack.
      const hull = cloaked ? materials.shimmer
        : enemy.windupSec > 0 || enemy.fuseSec >= 0 ? materials.charge
          : phase ? materials[HULL[phase]] : materials.normal;
      // Only the section with the wandering core glows, and the one it is about to enter pulses.
      const wander = enemy.coreSlot !== undefined && !cloaked;
      const moving = wander && enemy.windupSec > 0;
      const hotter = phase && !moving ? materials[HULL[phase]] : materials.active;
      view.sleeves.forEach((sleeve, k) => {
        const slot = k === 0 ? enemy.coreSlot! : enemy.coreNext;
        sleeve.visible = wander && (k === 0 || moving);
        if (!sleeve.visible || slot === undefined) return;
        const { offsetM, sizeM } = enemyData.plates[slot]!;
        // The refuge beats four times a second; with reduced flashing it is only wider.
        const beat = k === 0 ? 1.12 : this.reduceFlashes ? 1.35 : 1.25 + 0.15 * Math.sin(world.simTime * Math.PI * 8);
        sleeve.position.set(...offsetM);
        sleeve.scale.set(sizeM[0] * beat, sizeM[1] * beat, sizeM[2] * 0.8);
      });
      if (view.mirror) {
        // The facets unfold during the warning.
        const warn = enemyData.tactics!.mirror!.warnSec;
        const open = enemy.mirrorSec ? 1 : enemy.windupSec > 0 ? 0.35 + 0.4 * (1 - enemy.windupSec / warn) : 0;
        view.mirror.visible = open > 0;
        view.mirror.scale.setScalar(view.radius * 1.15 * open);
        view.mirror.rotation.z = world.simTime * 0.5;
      }
      for (const mesh of view.trim) mesh.material = wander ? materials.normal : hull;
      for (const { mesh, radPerSec } of view.rotors) mesh.rotation.z = world.simTime * radPerSec;
      view.emberClock += particleSec;
      let embers = view.emberClock >= EMBER_SEC && !enemy.disguised ? EMBER_MAX : 0;
      if (embers) view.emberClock = 0;
      enemy.plates.forEach((plate, i) => {
        const mesh = view.plates[i]!;
        if (mesh.visible && plate.state === 'BROKEN') {
          const at = mesh.getWorldPosition(new THREE.Vector3());
          this.shards.emit(at, (DEATH[view.sizeClass].shards / 2) * this.flashShare, 14, '#3A5A60', view.radius * 0.07);
          this.shatter(at, 12);
          this.impulse += DEATH[view.sizeClass].shake / 2;
        }
        mesh.visible = plate.state !== 'BROKEN';
        const skin = !wander ? hull : i === enemy.coreSlot ? hotter : moving && i === enemy.coreNext ? materials.charge : materials.normal;
        const worn = skin === materials.normal && plate.hp < view.fullHp[i]! * WORN_RATIO;
        mesh.material = cloaked || plate.state === 'INTACT' || plate.state === 'BROKEN' ? (worn ? materials.worn : skin) : plate.state === 'CRACKED' ? materials.cracked : materials.regen;
        // Wounds burn: a few sparks drift off cracked and broken sections.
        if (embers > 0 && (plate.state === 'CRACKED' || plate.state === 'BROKEN')) {
          embers--;
          this.particles.emit(mesh.getWorldPosition(this.temp), { count: this.reduceFlashes ? 1 : 2, speed: view.radius * 0.35, life: 0.9, color: this.reduceFlashes ? '#6A3A28' : '#ff7a3a' });
        }
      });
      if (view.core) {
        const data = this.registry.enemy(enemy.defId);
        view.core.visible = coreVisible(data, enemy, world.simTime);
        const through = isMarked(enemy, world.simTime) && enemy.core!.markReveals;
        view.core.material = this.coreMaterial(through);
        view.core.renderOrder = through ? 2 : 0;
        // A slow turn and a heartbeat in its glow.
        view.core.rotation.y = world.simTime * 0.8;
        view.core.children[0]!.scale.setScalar(this.reduceFlashes ? 1.45 : 1.45 + 0.15 * Math.sin(world.simTime * 5));
      }
      if (enemy.attack && this.registry.enemyAttack(enemy.attack.attackId).pattern === 'freeze_cone') {
        coneCount = this.drawCone(enemy, coneCount);
      } else beamCount = this.drawAttack(enemy, world.simTime, beamCount);
    }
    for (let i = beamCount; i < this.beams.length; i++) this.beams[i]!.visible = false;
    for (let i = coneCount; i < this.cones.length; i++) this.cones[i]!.visible = false;

    let count = 0;
    for (const bolt of world.bolts.items) {
      if (!bolt.active) continue;
      this.dummy.position.set(bolt.position.x, bolt.position.y, bolt.position.z);
      this.dummy.scale.setScalar(Math.max(bolt.radiusM, 0.3) * (bolt.fadeSec > 0 ? bolt.fadeSec * 2 : 1));
      this.dummy.updateMatrix();
      this.bolts.setMatrixAt(count++, this.dummy.matrix);
    }
    this.bolts.count = count;
    this.bolts.visible = count > 0;
    this.bolts.instanceMatrix.needsUpdate = true;

    const state = world.player.shieldState;
    this.shield.visible = state !== 'DOWN';
    this.shield.position.copy(playerPosition).add(this.temp.set(0, 0, -1).applyQuaternion(playerOrientation));
    this.shield.quaternion.copy(playerOrientation);
    this.shield.scale.setScalar(state === 'DEPLOYING' ? 0.6 : 1);

  }

  /** The body stays for a moment, coming apart. No collision: the simulation has already removed it. */
  private wreck(view: EnemyView): void {
    const death = DEATH[view.sizeClass];
    const at = view.group.position;
    this.shards.emit(at, death.shards * this.flashShare, view.radius * 0.8, '#3A5A60', view.radius * 0.08);
    this.shards.emit(at, (death.shards / 4) * this.flashShare, view.radius, this.reduceFlashes ? '#5D7A80' : '#E8FBFF', view.radius * 0.05);
    this.shatter(at, 50);
    this.impulse += death.shake;
    if (view.core) view.core.visible = false;
    if (view.cloud) view.cloud.visible = false;
    for (const mesh of [...view.sleeves, ...(view.mirror ? [view.mirror] : [])]) mesh.visible = false;
    view.group.visible = true;
    if (view.disguise) view.disguise.visible = false;
    view.fade = wreckMaterial(view.look);
    for (const part of [...view.plates, ...view.trim]) part.material = view.fade;
    const ring = new THREE.Mesh(shared('ring', () => new THREE.RingGeometry(0.94, 1, 24)), this.ringTemplate.clone());
    ring.position.copy(at);
    ring.quaternion.copy(view.group.quaternion);
    this.scene.add(ring);
    this.dying.push({ view, age: 0, ring });
  }

  private updateWrecks(dt: number): void {
    for (let i = this.dying.length - 1; i >= 0; i--) {
      const wreck = this.dying[i]!;
      const { view, ring } = wreck;
      wreck.age += dt;
      const t = wreck.age / DEATH[view.sizeClass].span;
      if (t >= 1) {
        this.scene.remove(ring);
        disposeObject(ring);
        this.dispose(view);
        this.dying.splice(i, 1);
        continue;
      }
      for (const plate of view.plates) {
        plate.position.addScaledVector(plate.position.clone().normalize(), dt * view.radius * 0.5);
        plate.rotation.x += dt * 0.7;
        plate.rotation.z += dt * 0.4;
      }
      view.fade!.opacity = 1 - t * t;
      ring.scale.setScalar(view.radius * (0.5 + t * 2.5));
      ring.material.opacity = (1 - t) * (this.reduceFlashes ? 0.35 : 0.8);
    }
  }

  private drawCone(enemy: EnemyState, index: number): number {
    const attack = enemy.attack!;
    const data = this.registry.enemyAttack(attack.attackId);
    const beam = attack.beams[0];
    if (!beam) return index;
    let mesh = this.cones[index];
    if (!mesh) {
      mesh = new THREE.Mesh(
        this.coneShape,
        new THREE.MeshBasicMaterial({ color: '#a8e4ff', transparent: true, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }),
      );
      mesh.frustumCulled = false;
      this.cones.push(mesh);
      this.scene.add(mesh);
    }
    const radius = beam.lengthM * Math.tan((data.spreadDeg * Math.PI) / 360);
    mesh.visible = true;
    mesh.material.opacity = attack.phase === 'ACTIVE' ? 0.35 : attack.phase === 'CHARGE' ? 0.2 : 0.08;
    mesh.position.set(beam.origin.x, beam.origin.y, beam.origin.z);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(beam.direction.x, beam.direction.y, beam.direction.z),
    );
    mesh.scale.set(radius, beam.lengthM, radius);
    return index + 1;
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
        // Reduced flashing: no blinking, the line only widens and brightens (04 §4.4).
        opacity = this.reduceFlashes
          ? TELEGRAPH_OPACITY + 0.35 * progress
          : Math.floor(simTime * CHARGE_BLINK_HZ * 2) % 2 === 0 ? 0.7 : 0.25;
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

const haloMaterial = (): THREE.MeshBasicMaterial =>
  shared('core|halo', () => new THREE.MeshBasicMaterial({ color: '#ff5a50', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }));

const cloudMaterial = (): THREE.MeshBasicMaterial =>
  shared('cloud', () => new THREE.MeshBasicMaterial({ color: '#cfd8e6', transparent: true, opacity: 0.45, depthWrite: false }));

const sleeveMaterial = (): THREE.MeshBasicMaterial =>
  shared('sleeve', () => new THREE.MeshBasicMaterial({ color: '#ff5a3c', transparent: true, opacity: 0.6, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));

/** An open six-sided band around a unit box. */
const sleeveGeometry = (): THREE.BufferGeometry =>
  shared('sleeve|band', () => new THREE.CylinderGeometry(0.62, 0.62, 1, 6, 1, true).rotateX(Math.PI / 2));

const mirrorMaterial = (): THREE.MeshBasicMaterial =>
  shared('mirror', () => new THREE.MeshBasicMaterial({ color: '#ff5a66', vertexColors: true, transparent: true, opacity: 0.5, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));

/** Two rings of flat facets around a unit body, light and dark in turn like cut glass. */
const mirrorGeometry = (): THREE.BufferGeometry =>
  shared('mirror|facets', () => {
    const position: number[] = [];
    const color: number[] = [];
    const at = (k: number, radius: number, z: number) => [Math.cos((k * Math.PI) / 3) * radius, Math.sin((k * Math.PI) / 3) * radius, z];
    for (const s of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        // A gap between the facets keeps each one readable as a mirror of its own.
        const [a, b] = [k + 0.05, k + 0.95];
        position.push(...at(a, 1, s * 0.04), ...at(b, 1, s * 0.04), ...at(b, 0.45, s * 0.85), ...at(a, 1, s * 0.04), ...at(b, 0.45, s * 0.85), ...at(a, 0.45, s * 0.85));
        const shade = [1.3, 0.55, 0.9][(k + (s > 0 ? 1 : 0)) % 3]!;
        for (let i = 0; i < 6; i++) color.push(shade, shade, shade);
      }
    }
    return new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  });

const disguiseMaterial = (cloud: boolean): THREE.MeshLambertMaterial =>
  shared(`disguise|${cloud}`, () => new THREE.MeshLambertMaterial({ color: cloud ? '#dfe6ee' : '#bfe2ee', transparent: true, opacity: cloud ? 0.85 : 1 }));

/** A cut gem of unit radius: every facet has its own brightness, so it needs no light. */
const coreGeometry = (): THREE.BufferGeometry =>
  shared('core', () => {
    const geometry = new THREE.IcosahedronGeometry(1, 1);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const k = [1.25, 0.75, 1, 0.6, 1.5][Math.floor(i / 3) % 5]!;
      colors.set([k, k, k], i * 3);
    }
    return geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  });

/** Half the box around every plate, for parts that must sit outside the body. */
function halfBox(plates: EnemyData['plates']): [number, number, number] {
  const reach = (k: 0 | 1 | 2) => Math.max(...plates.map((p) => Math.abs(p.offsetM[k]) + p.sizeM[k] / 2));
  return [reach(0), reach(1), reach(2)];
}

/** A faceted ball for sphere plates, with the attributes the hull material expects. */
function sphereHull(radius: number, color: string): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(radius, 1);
  const tint = new THREE.Color(color);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([tint.r, tint.g, tint.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}
