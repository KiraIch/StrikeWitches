/** Three.js view of WorldState. Reads only; never changes the simulation. */
import * as THREE from 'three';
import type { WorldState } from '../app/simulation';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AssetLibrary, disposeObject } from '../assets/library';
import { PARTICLE_CAPACITY, Particles } from '../vfx/particles';
import { createRecipes } from '../assets/procedural';
import { releaseShared } from '../assets/procedural/materials';
import { EnvironmentView } from './environment';
import { miasmaMaterial } from './landmarks';
import { Degrader } from './degrade';
import { WitchView, type Flyer } from './witchView';
import { CombatLayer } from './combatLayer';
import { MAX_PROJECTILES } from '../combat/projectiles';
import { FORWARD, quatFromAxisAngle, quatMul, RIGHT, rotate, UP, v3, type Quat, type Vec3 } from '../core/math';
import { leadPoint } from '../combat/lock';
import { senseContacts } from '../stats/contacts';
import { coreDataOf, coreVisible, focusPoint, isMarked, toVec, worldPoint } from '../enemy/hitbox';
import { EnemyLayer } from './enemyLayer';
import type { Loadout, MissionData, Settings, AttackPhase } from '../core/types';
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

/** Camera kick: cap in degrees and decay time (never moves the camera). */
const SHAKE_MAX_DEG = 0.45;
const SHAKE_TAU_SEC = 0.18;
const HURT_SHAKE_DEG = 0.18;
const SINK_SEC = 5;

export interface ViewOptions {
  mission?: MissionData | null;
  quality?: Settings['quality'];
  reduceFlashes?: boolean;
  library?: AssetLibrary;
}

/** Screen direction (x right, y down) toward an attacker that is out of view. */
export interface ScreenThreat {
  x: number;
  y: number;
  onScreen: boolean;
  kind: 'beam' | 'bolt' | 'rocket' | 'cone' | 'ram' | 'shell';
  phase: AttackPhase;
  /** Seconds until the attack turns active. */
  etaSec: number;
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
  private readonly localPoint = new THREE.Vector3();
  private readonly screenVec = new THREE.Vector3();
  private offset: THREE.Vector3 | null = null;
  private readonly enemyLayer: EnemyLayer;
  private readonly combatLayer: CombatLayer;
  private readonly wing: { body: THREE.Group; view: WitchView; flyer: { player: Flyer } }[] = [];
  private rivalActor: { body: THREE.Group; view: WitchView; flyer: { player: Flyer } } | null = null;
  private rivalSmokeClock = 0;
  readonly threats: ScreenThreat[] = [];
  /** Screen markers for the locked enemy, its intercept point and revealed cores. */
  lock: Marker | null = null;
  lead: Marker | null = null;
  readonly coreMarks: Marker[] = [];
  /** Enemies reported by detection or foresight magic. */
  readonly contacts: (Marker & { distanceM: number })[] = [];
  private maxPixelRatio = 2;
  private readonly environment: EnvironmentView;
  private readonly degrader: Degrader;
  private readonly ratioCap: number;
  private witch!: WitchView;
  private shake = 0;
  private lastSimTime = 0;
  private shakeClock = 0;
  private lastHp: number;
  private readonly sinking: number[] = [];
  private buoys: THREE.Mesh[] = [];
  private smokeClock = 0;
  private readonly library: AssetLibrary;
  private readonly particles: Particles;
  private readonly reduceFlashes: boolean;
  private readonly ships: THREE.Group[] = [];
  private trailClock = 0;
  /** Its own small points: the trail sits between the camera and the body, where burst-sized ones fill the view. */
  private readonly trail = new Particles(64, 0.07);
  /** Screen position of the resupply zone, in a mission. */
  zone: Marker | null = null;
  /** Screen position of the recon point still to scan. */
  recon: Marker | null = null;
  /** Screen position of the next race gate and the rival racer. */
  checkpoint: Marker | null = null;
  rival: Marker | null = null;
  private reconBeacon: THREE.Group | null = null;
  private raceBeacon: THREE.Group | null = null;
  /** Screen position of the point straight ahead of the body. */
  readonly nose: Marker = { x: 0, y: 0, visible: false };

  private gates: THREE.Mesh[] = [];
  private gateAge = 0;
  private readonly chargeRing: THREE.Mesh;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly registry: Registry,
    loadout: Loadout,
    characterVisualId: string,
    world: WorldState,
    private readonly options: ViewOptions = {},
  ) {
    const quality = options.quality ?? 'medium';
    this.reduceFlashes = options.reduceFlashes ?? false;
    const visuals = registry.visuals;
    const touch = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    const budget = touch && quality !== 'low' ? visuals.quality.touch : visuals.quality[quality];
    this.library = options.library ?? new AssetLibrary(registry.assets, undefined, undefined, undefined, createRecipes(visuals));
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera = new THREE.PerspectiveCamera(registry.tuning.camera.fovDeg, 1, 0.1, 12000);
    this.environment = new EnvironmentView(this.scene, visuals.environments[options.mission?.environment ?? 'channel_day'], budget, this.reduceFlashes,
      options.mission ? visuals.theaters.find((t) => t.missions.includes(options.mission!.id)) : undefined, options.mission?.id, options.mission?.arenaRadiusM);
    this.degrader = new Degrader(budget.degradeMs);
    this.ratioCap = budget.maxPixelRatio;
    this.lastHp = world.player.hp;
    this.particles = new Particles(PARTICLE_CAPACITY[quality]);
    this.scene.add(this.particles.points, this.trail.points);
    this.buildMission(world);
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

    // Two crossed, pointed strips per tracer: visible from any side in one draw.
    const streak = new THREE.OctahedronGeometry(1).scale(0.11, 0.02, 5);
    this.bullets = new THREE.InstancedMesh(
      mergeGeometries([streak, streak.clone().rotateZ(Math.PI / 2)]),
      new THREE.MeshBasicMaterial({ color: '#FFE6A3', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      MAX_PROJECTILES,
    );
    streak.dispose();
    this.bullets.frustumCulled = false;
    this.scene.add(this.bullets);
    const character = registry.character(world.player.defId);
    this.enemyLayer = new EnemyLayer(this.scene, registry, character.shieldRadiusM, this.particles, this.reduceFlashes, budget.shards);
    this.combatLayer = new CombatLayer(this.scene, registry);
    this.buildWing(world);
    this.buildRival(world);
    this.chargeRing = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 6),
      new THREE.MeshBasicMaterial({ color: '#8fffd0', side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthTest: false }),
    );
    this.chargeRing.visible = false;
    this.scene.add(this.chargeRing);
    this.resize();
    // Compile every shader now, not at the first hit or kill.
    this.renderer.compile?.(this.scene, this.camera);
    window.addEventListener('resize', this.onResize);
  }

  /** Convoy ships, the resupply buoys and any miasma. */
  private buildMission(world: WorldState): void {
    const mission = this.options.mission;
    for (const ship of world.convoy) {
      const node = this.library.node(ship.defId);
      const wake = new THREE.Mesh(
        new THREE.PlaneGeometry(18, 90).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: '#cfe8ee', transparent: true, opacity: 0.18, depthWrite: false }),
      );
      wake.position.set(0, -ship.position.y + 0.6, 80);
      const group = new THREE.Group();
      group.add(node, wake);
      this.ships.push(group);
      this.sinking.push(0);
      this.scene.add(group);
    }
    if (!mission) return;
    const zone = mission.resupplyZone;
    const rings = new THREE.Group();
    // Three ring buoys (180 faces each) around a faint pillar of light.
    for (const height of [-150, 0, 150]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(zone.radiusM, 1.6, 3, 30),
        new THREE.MeshBasicMaterial({ color: '#7dfff0', transparent: true, opacity: height === 0 ? 0.7 : 0.35, depthWrite: false }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = height;
      this.buoys.push(ring);
      rings.add(ring);
    }
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(zone.radiusM * 0.2, zone.radiusM * 0.2, 300, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: '#7dfff0', transparent: true, opacity: 0.07, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }),
    );
    rings.add(pillar);
    rings.position.set(...zone.centerM);
    this.scene.add(rings);
    const first = mission.objective.reconPoints?.[0];
    if (first) {
      this.reconBeacon = new THREE.Group();
      for (const height of [-150, 150]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(first.radiusM, 1.6, 3, 30),
          new THREE.MeshBasicMaterial({ color: '#ffd45e', transparent: true, opacity: 0.6, depthWrite: false }),
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.y = height;
        this.reconBeacon.add(ring);
      }
      this.reconBeacon.position.set(...first.centerM);
      this.scene.add(this.reconBeacon);
    }
    const firstGate = mission.objective.checkpoints?.[0];
    if (firstGate) {
      this.raceBeacon = new THREE.Group();
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(firstGate.radiusM, 4.5, 6, 40),
        new THREE.MeshBasicMaterial({ color: '#ffd45e', transparent: true, opacity: 0.85, depthWrite: false }),
      );
      const inner = new THREE.Mesh(
        new THREE.TorusGeometry(firstGate.radiusM * 0.82, 2.2, 4, 32),
        new THREE.MeshBasicMaterial({ color: '#7dfff0', transparent: true, opacity: 0.55, depthWrite: false }),
      );
      this.raceBeacon.add(outer, inner);
      this.raceBeacon.position.set(...firstGate.centerM);
      this.scene.add(this.raceBeacon);
    }
    for (const miasma of mission.miasmaZones) {
      const cloud = new THREE.Mesh(
        new THREE.IcosahedronGeometry(miasma.radiusM, 4),
        miasmaMaterial(),
      );
      cloud.position.set(...miasma.centerM);
      this.scene.add(cloud);
    }
  }

  private updateMission(world: WorldState, dt: number): void {
    this.smokeClock += dt;
    const puff = this.smokeClock >= 0.2;
    if (puff) this.smokeClock = 0;
    world.convoy.forEach((ship, i) => {
      const node = this.ships[i]!;
      // A sunk ship lists and goes under before it disappears.
      const sunk = (this.sinking[i] = ship.alive ? 0 : this.sinking[i]! + dt);
      const t = Math.min(1, sunk / SINK_SEC);
      node.visible = t < 1;
      node.position.set(ship.position.x, ship.position.y - 14 * t, ship.position.z);
      node.rotation.z = THREE.MathUtils.degToRad(18 * t);
      if (puff && ship.alive && ship.hp < ship.hpMax / 2) {
        this.particles.emit({ x: ship.position.x, y: ship.position.y + 6, z: ship.position.z + 8 }, { count: 2, speed: 2, life: 1.6, color: '#555a60', drift: { x: 0, y: 7, z: 0 } });
      }
    });
    const mission = this.options.mission;
    const state = world.mission;
    if (!mission || !state) return;
    const point = mission.objective.reconPoints?.[state.reconIndex];
    if (this.reconBeacon) {
      this.reconBeacon.visible = !!point;
      if (point) this.reconBeacon.position.set(...point.centerM);
    }
    const gate = mission.objective.checkpoints?.[state.raceIndex ?? 0];
    if (this.raceBeacon) {
      this.raceBeacon.visible = !!gate;
      if (gate) {
        this.raceBeacon.position.set(...gate.centerM);
        this.raceBeacon.lookAt(this.camera.position);
      }
    }
    const spent = state.usesLeft <= 0;
    const filled = state.dwellSec / mission.resupplyZone.dwellSec;
    this.buoys.forEach((ring, i) => {
      // Rings light up from the bottom as the stay progresses.
      (ring.material as THREE.MeshBasicMaterial).color.set(spent ? '#6c747a' : filled * 3 > i ? '#ffffff' : '#7dfff0');
      if (!spent) ring.rotation.z += dt * 0.4;
    });
  }

  /** A short spark at a muzzle; smaller and dimmer with reduced flashing. */
  showMuzzle(muzzle: Vec3, velocity: Vec3): void {
    this.particles.emit(muzzle, {
      count: this.reduceFlashes ? 2 : 6,
      speed: 3,
      life: 0.06,
      color: this.library.color('vis.fx.muzzle', '#ffe0a0'),
      drift: velocity,
    });
  }

  showShieldHit(at: Vec3): void {
    this.particles.emit(at, { count: this.reduceFlashes ? 3 : 12, speed: 8, life: 0.25, color: this.library.color('vis.fx.shield', '#7ad0ff') });
  }

  showShieldBreak(at: Vec3): void {
    // The cells of the shield fly apart.
    this.enemyLayer.shards.emit(at, this.reduceFlashes ? 8 : 19, 6, '#8FD8FF', 0.22);
    this.particles.emit(at, { count: this.reduceFlashes ? 20 : 80, speed: 14, life: 0.8, color: this.library.color('vis.fx.shield', '#7ad0ff') });
  }

  private collectThreats(world: WorldState): void {
    this.threats.length = 0;
    for (const enemy of world.enemies) {
      const attack = enemy.attack;
      if (!attack || attack.targetId !== world.player.actorId) continue;
      const data = this.registry.enemyAttack(attack.attackId);
      const local = this.localPoint.set(enemy.position.x, enemy.position.y, enemy.position.z).applyMatrix4(
        this.camera.matrixWorldInverse,
      );
      const projected = this.screenVec.copy(local).applyMatrix4(this.camera.projectionMatrix);
      const onScreen = local.z < 0 && Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1;
      this.threats.push({
        x: onScreen ? (projected.x * 0.5 + 0.5) * window.innerWidth : local.x,
        y: onScreen ? (-projected.y * 0.5 + 0.5) * window.innerHeight : -local.y,
        onScreen,
        kind: data.pattern === 'freeze_cone' ? 'cone' : data.pattern === 'rocket_salvo' ? 'rocket' : data.pattern === 'ram' ? 'ram' : data.pattern === 'barrage' ? 'shell' : data.kind,
        phase: attack.phase,
        etaSec: attack.phase === 'ACTIVE' ? 0 : attack.timer + (attack.phase === 'TELEGRAPH' ? data.chargeSec : 0),
      });
    }
  }

  /** Where a world point lands on screen. */
  screenPoint(p: { x: number; y: number; z: number }): Marker {
    const v = this.screenVec.set(p.x, p.y, p.z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight, visible: v.z < 1 };
  }

  /** Canvas angle of a world direction: ahead points up, behind points down. */
  bearing(direction: { x: number; y: number; z: number }): number {
    const v = new THREE.Vector3(direction.x, direction.y, direction.z).transformDirection(this.camera.matrixWorldInverse);
    return Math.atan2(v.x, -v.z) - Math.PI / 2;
  }

  private buildBody(characterVisualId: string, loadout: Loadout): void {
    const part = (id: string) => {
      const node = this.library.node(id);
      this.body.add(node);
      return node;
    };
    const character = part(characterVisualId);
    const unit = this.registry.striker(loadout.strikerId).visualId;
    const units = [part(unit), part(unit)];
    const main = this.registry.weapon(loadout.mainWeaponId).visualId;
    const guns = (loadout.dualWield ? [-1, 1] : [1]).map(() => part(main));
    const melee = loadout.secondaryWeaponId ? part(this.registry.weapon(loadout.secondaryWeaponId).visualId) : null;
    const look = this.registry.visuals.characters.find((c) => c.assetId === characterVisualId);
    this.witch = new WitchView(
      character, units, guns, melee, look?.idle ?? 'still', look?.leanDeg ?? 0,
      (loadout.secondaryWeaponId && this.registry.weapon(loadout.secondaryWeaponId).melee?.swingSec) || 0.4,
    );
    this.scene.add(this.body);
  }

  /** Companions wear their own issue: unit and gun of their default loadout. */
  private buildWing(world: WorldState): void {
    for (const w of world.wingmen) {
      const data = this.registry.character(w.characterId);
      const body = new THREE.Group();
      const part = (id: string) => {
        const node = this.library.node(id);
        body.add(node);
        return node;
      };
      const unit = this.registry.striker(data.defaultLoadout.strikerId).visualId;
      const look = this.registry.visuals.characters.find((c) => c.assetId === data.visualId);
      const view = new WitchView(
        part(data.visualId), [part(unit), part(unit)], [part(this.registry.weapon(data.defaultLoadout.mainWeaponId).visualId)],
        null, look?.idle ?? 'still', look?.leanDeg ?? 0, 0.4,
      );
      const flyer = {
        player: {
          flightState: 'CRUISE' as const, flightTimer: 0, shieldState: 'DOWN' as const, recoilPitchDeg: 0,
          orientation: w.orientation, velocity: w.velocity, weapons: { main: { reloadTimer: 0 }, secondary: null },
        },
      };
      this.wing.push({ body, view, flyer });
      this.scene.add(body);
    }
  }

  private updateWing(world: WorldState, alpha: number, dt: number): void {
    world.wingmen.forEach((w, i) => {
      const { body, view, flyer } = this.wing[i]!;
      const { previous: a, position: b } = w;
      body.position.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
      body.quaternion.set(w.orientation.x, w.orientation.y, w.orientation.z, w.orientation.w);
      flyer.player.orientation = w.orientation;
      flyer.player.velocity = w.velocity;
      view.update(flyer, dt);
    });
  }

  private buildRival(world: WorldState): void {
    const r = world.mission?.rival;
    if (!r) return;
    const data = this.registry.character(r.characterId);
    const body = new THREE.Group();
    const part = (id: string) => {
      const node = this.library.node(id);
      body.add(node);
      return node;
    };
    const unit = this.registry.striker(r.strikerId).visualId;
    const look = this.registry.visuals.characters.find((c) => c.assetId === data.visualId);
    const view = new WitchView(
      part(data.visualId), [part(unit), part(unit)], [part(this.registry.weapon(data.defaultLoadout.mainWeaponId).visualId)],
      null, look?.idle ?? 'still', look?.leanDeg ?? 0, 0.4,
    );
    const flyer = {
      player: {
        flightState: 'BOOST' as const, flightTimer: 0, shieldState: 'DOWN' as const, recoilPitchDeg: 0,
        orientation: r.orientation, velocity: r.velocity, weapons: { main: { reloadTimer: 0 }, secondary: null },
      },
    };
    this.rivalActor = { body, view, flyer };
    this.scene.add(body);
  }

  private updateRival(world: WorldState, alpha: number, dt: number): void {
    const r = world.mission?.rival;
    if (!r || !this.rivalActor) return;
    const { body, view, flyer } = this.rivalActor;
    const { previous: a, position: b } = r;
    body.position.set(a.x + (b.x - a.x) * alpha, a.y + (b.y - a.y) * alpha, a.z + (b.z - a.z) * alpha);
    body.quaternion.set(r.orientation.x, r.orientation.y, r.orientation.z, r.orientation.w);
    flyer.player.flightState = r.phase === 'burst' ? 'BOOST' : 'CRUISE';
    flyer.player.orientation = r.orientation;
    flyer.player.velocity = r.velocity;
    view.update(flyer, dt);
    this.rivalSmokeClock += dt;
    if (this.rivalSmokeClock >= 0.08) {
      this.rivalSmokeClock = 0;
      const color = r.phase === 'fault' ? '#50555c' : '#ff9c4a';
      this.particles.emit(
        { x: body.position.x, y: body.position.y, z: body.position.z },
        { count: r.phase === 'fault' ? 3 : 2, speed: r.phase === 'fault' ? 4 : 2, life: r.phase === 'fault' ? 1.1 : 0.4, color, drift: { x: 0, y: r.phase === 'fault' ? 6 : 0, z: 0 } },
      );
    }
  }

  /** A blast: sparks over its reach and a kick. */
  showBlast(at: Vec3, radiusM: number): void {
    this.particles.emit(at, { count: this.reduceFlashes ? 14 : 40, speed: radiusM * 1.2, life: 0.7, color: this.reduceFlashes ? '#8a5a48' : '#ff8a4a' });
    this.enemyLayer.shards.emit(at, this.reduceFlashes ? 6 : 14, radiusM * 0.6, '#3A2A2E', radiusM * 0.03);
    this.enemyLayer.impulse += 0.12;
  }

  showSwing(origin: Vec3, direction: Vec3, rangeM: number, arcDeg: number): void {
    this.enemyLayer.showSwing(origin, direction, rangeM, arcDeg);
  }

  /** Six-sided gates rush out along the cone, widening with it. */
  showUltimate(origin: Vec3, direction: Vec3, rangeM: number, arcDeg: number): void {
    this.clearGates();
    const slope = Math.tan((arcDeg / 2) * (Math.PI / 180));
    const axis = new THREE.Vector3(direction.x, direction.y, direction.z).normalize();
    for (let i = 1; i <= 6; i++) {
      const at = (rangeM * i) / 6;
      const radius = at * slope;
      const gate = new THREE.Mesh(
        new THREE.RingGeometry(radius * 0.88, radius, 6),
        new THREE.MeshBasicMaterial({
          color: i % 2 ? '#8fffd0' : '#ffffff',
          transparent: true,
          side: THREE.DoubleSide, forceSinglePass: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      gate.position.set(origin.x, origin.y, origin.z).addScaledVector(axis, at);
      gate.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
      gate.rotateZ((i * Math.PI) / 12);
      this.gates.push(gate);
      this.scene.add(gate);
    }
    this.gateAge = 0;
  }

  private clearGates(): void {
    for (const gate of this.gates) {
      this.scene.remove(gate);
      gate.geometry.dispose();
      (gate.material as THREE.Material).dispose();
    }
    this.gates = [];
  }

  /** The draw shows as a closing six-sided ring; released gates appear in order and fade. */
  private updateUltimate(world: WorldState, position: THREE.Vector3, frameSec: number): void {
    const charge = world.player.ultimate?.chargeSec ?? 0;
    this.chargeRing.visible = charge > 0;
    if (charge > 0) {
      this.chargeRing.position.copy(position);
      this.chargeRing.quaternion.copy(this.camera.quaternion);
      this.chargeRing.scale.setScalar(2 + charge * 8);
      this.chargeRing.rotateZ(charge * 6);
    }
    if (this.gates.length === 0) return;
    this.gateAge += frameSec;
    this.gates.forEach((gate, i) => {
      const age = this.gateAge - i * 0.05;
      gate.visible = age > 0;
      (gate.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - age / 0.6) * (this.reduceFlashes ? 0.4 : 0.9);
    });
    if (this.gateAge > 1) this.clearGates();
  }

  showCast(): void {
    this.witch.cast();
    this.enemyLayer.showCast();
  }

  private project(point: Vec3): Marker {
    const p = this.screenVec.set(point.x, point.y, point.z).project(this.camera);
    return {
      x: ((p.x + 1) / 2) * window.innerWidth,
      y: ((1 - p.y) / 2) * window.innerHeight,
      visible: p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1,
    };
  }

  private collectMarkers(world: WorldState): void {
    this.lock = this.lead = null;
    this.coreMarks.length = 0;
    this.contacts.length = 0;
    const sense = world.player.sense;
    if (sense) {
      for (const { enemy: e, distanceM } of senseContacts(world.enemies, world.player.position, sense)) {
        const p = e.position;
        const v = e.velocity;
        const k = sense.leadSec;
        const mark = this.project(v3(p.x + v.x * k, p.y + v.y * k, p.z + v.z * k));
        this.contacts.push({ ...mark, distanceM });
      }
    }
    const main = this.registry.weapon(world.player.weapons.main.weaponId).ranged;
    for (const enemy of world.enemies) {
      const data = this.registry.enemy(enemy.defId);
      const core = coreDataOf(data, enemy);
      if (core && isMarked(enemy, world.simTime) && coreVisible(data, enemy, world.simTime)) {
        this.coreMarks.push(this.project(worldPoint(enemy, toVec(core.offsetM))));
      }
      if (enemy.actorId !== world.player.lockTargetId) continue;
      const at = focusPoint(data, enemy);
      this.lock = this.project(at);
      const lead = main && leadPoint(world.player.position, at, enemy.velocity, main.muzzleVelocityMps);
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
    this.library.releaseAll();
    disposeObject(this.scene);
    releaseShared();
    this.renderer.dispose();
  }

  private resize(): void {
    const lowered = this.degrader.stage >= 4 ? 0.25 : 0;
    this.renderer.setPixelRatio(Math.max(0.75, Math.min(window.devicePixelRatio, this.maxPixelRatio, this.ratioCap) - lowered));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / Math.max(window.innerHeight, 1);
    this.camera.updateProjectionMatrix();
  }

  /** Two incommensurate sines stand in for filtered noise; off with reduced flashing. */
  private applyShake(dt: number): void {
    this.shake = Math.min(SHAKE_MAX_DEG, this.shake * Math.exp(-dt / SHAKE_TAU_SEC) + this.enemyLayer.impulse);
    this.enemyLayer.impulse = 0;
    if (this.reduceFlashes || this.shake < 0.002) return;
    this.shakeClock += dt;
    const t = this.shakeClock * Math.PI * 2 * 18;
    this.camera.rotateX(THREE.MathUtils.degToRad(this.shake * Math.sin(t)));
    this.camera.rotateY(THREE.MathUtils.degToRad(this.shake * Math.sin(t * 0.73 + 1.7)));
  }

  /** Developer numbers only. */
  stats(): { calls: number; triangles: number; points: number; pixelRatio: number; degradeStage: number } {
    const render = this.renderer.info?.render;
    return {
      calls: render?.calls ?? 0,
      triangles: render?.triangles ?? 0,
      points: render?.points ?? 0,
      pixelRatio: this.renderer.getPixelRatio?.() ?? 1,
      degradeStage: this.degrader.stage,
    };
  }

  render(world: WorldState, alpha: number, frameSec: number): void {
    const t = this.registry.tuning.camera;
    const player = world.player;
    const position = lerpVec(world.previous.position, player.position, alpha);
    const orientation = slerp(world.previous.orientation, player.orientation, alpha);
    const look = slerp(world.previous.look, world.look.orientation, alpha);
    this.body.position.copy(position);
    this.body.quaternion.copy(toQuat(orientation));
    const worldSec = frameSec * world.timeScale;
    this.updateMission(world, worldSec);
    this.witch.update(world, worldSec);
    // Only frames in which the sortie actually ran count toward degrading.
    const running = world.simTime !== this.lastSimTime;
    this.lastSimTime = world.simTime;
    if (running && this.degrader.push(frameSec)) {
      this.environment.setDegrade(this.degrader.stage);
      if (this.degrader.stage >= 3) this.enemyLayer.shards.share = 0.5;
      this.resize();
    }
    // Exhaust trail, emitted on a fixed beat so the frame rate does not change its density.
    this.trailClock += frameSec * world.timeScale;
    if (this.trailClock >= 0.04) {
      this.trailClock = 0;
      for (const side of [-0.16, 0.16]) {
        const at = rotate(orientation, v3(side, -0.25, 1.35));
        this.trail.emit(
          { x: position.x + at.x, y: position.y + at.y, z: position.z + at.z },
          {
            count: player.jetFaultSec > 0 ? 2 : 1,
            speed: player.jetFaultSec > 0 ? 2 : 0.5,
            life: player.jetFaultSec > 0 ? 0.9 : player.flightState === 'BOOST' ? 0.5 : 0.25,
            color: player.jetFaultSec > 0 ? '#44484d' : this.library.color('vis.fx.trail', '#a0e0ff'),
          },
        );
      }
    }
    this.particles.update(frameSec * world.timeScale);
    this.trail.update(frameSec * world.timeScale);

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

    const fov = player.sniperMode ? 22 : player.flightState === 'BOOST' ? t.boostFovDeg : t.fovDeg;
    this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-frameSec / 0.15));
    this.camera.updateProjectionMatrix();
    this.body.visible = !player.sniperMode;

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
    this.bullets.visible = count > 0;
    this.bullets.instanceMatrix.needsUpdate = true;

    if (player.hp < this.lastHp) this.enemyLayer.impulse += HURT_SHAKE_DEG;
    this.lastHp = player.hp;
    this.camera.updateMatrixWorld();
    this.updateUltimate(world, position, frameSec);
    this.combatLayer.update(world);
    this.updateWing(world, alpha, worldSec);
    this.updateRival(world, alpha, worldSec);
    this.enemyLayer.update(world, position, toQuat(orientation), frameSec);
    this.applyShake(worldSec);
    this.camera.updateMatrixWorld();
    this.environment.update(this.camera, worldSec, player.flightState === 'BOOST');
    this.collectThreats(world);
    this.collectMarkers(world);
    const zone = this.options.mission?.resupplyZone;
    this.zone = zone ? this.project(v3(...zone.centerM)) : null;
    const recon = this.options.mission?.objective.reconPoints?.[world.mission?.reconIndex ?? 0];
    this.recon = recon ? this.project(v3(...recon.centerM)) : null;
    const gate = this.options.mission?.objective.checkpoints?.[world.mission?.raceIndex ?? 0];
    this.checkpoint = gate ? this.project(v3(...gate.centerM)) : null;
    const rival = world.mission?.rival;
    this.rival = rival ? this.project(rival.position) : null;
    const ahead = rotate(orientation, FORWARD);
    const point = new THREE.Vector3(ahead.x, ahead.y, ahead.z).multiplyScalar(1000).add(position).project(this.camera);
    this.nose.visible = point.z < 1;
    this.nose.x = ((point.x + 1) / 2) * window.innerWidth;
    this.nose.y = ((1 - point.y) / 2) * window.innerHeight;
    this.renderer.render(this.scene, this.camera);
  }
}
