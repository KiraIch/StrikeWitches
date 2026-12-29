/**
 * The pair of flight units on the hangar's turntable: seen from above at a slant, turning slowly, and
 * turned by dragging. It owns a small WebGL context, which `dispose` gives back; it draws only while
 * its canvas is on screen.
 */
import * as THREE from 'three';
import type { AssetLibrary } from '../assets/library';
import { releaseShared } from '../assets/procedural/materials';
import type { VrmFitConfig } from '../core/types';
import { WitchView, type Flyer } from './witchView';

export const TURN_RAD_PER_SEC = 0.35;
/** Camera height above the units' plane; the limits keep the plan view readable while dragging. */
export const PITCH = { start: 0.68, min: 0.15, max: 1.45 };
const DRAG_RAD_PER_PX = 0.011;
/** Rest after a drag before the turntable moves on. */
const HOLD_SEC = 1.5;
const FOV_DEG = 18;
/** Length of the exhaust flame at idle: a full one would be longer than the hull. */
const IDLE_FLAME = 0.12;
/** Built models are kept for quick comparisons, up to this many. */
export const MODELS_KEPT = 24;
/** Gap between the wing tips of the pair, as a share of one unit's width. */
const GAP = 0.08;

const PREVIEW_FLYER: { player: Flyer } = {
  player: {
    flightState: 'CRUISE',
    flightTimer: 0,
    shieldState: 'DOWN',
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: -20 },
    recoilPitchDeg: 0,
    weapons: { main: { reloadTimer: 0 }, secondary: null },
  },
};

export class UnitPreview {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.1, 50);
  /** Turns; the units inside lie flat with the nose away from the camera. */
  private readonly table = new THREE.Group();
  private units: THREE.Group[] = [];
  private characterNode: THREE.Group | null = null;
  private witchView: WitchView | null = null;
  private wanted: string | null = null;
  private wantedCharacter: string | null = null;
  private built: string | null = null;
  private builtCharacter: string | null = null;
  private readonly seen = new Set<string>();
  /** Half extents of the pair while turning: the swept radius, and the height. */
  private reach = { radius: 1, height: 0.2 };
  private pitch = PITCH.start;
  private hold = 0;
  private visible = false;
  private frame = 0;
  private last = 0;
  private dirty = true;
  private size = '';
  private readonly listeners = new AbortController();
  private readonly observer: IntersectionObserver;

  /** Null where the browser gives no WebGL; nothing is logged for that. */
  static open(canvas: HTMLCanvasElement, library: AssetLibrary, still = false): UnitPreview | null {
    const context = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!context) return null;
    return new UnitPreview(canvas, new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true }), library, still);
  }

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly library: AssetLibrary,
    /** Reduced motion: it only turns by hand. */
    private readonly still = false,
  ) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const key = new THREE.DirectionalLight('#FFF4E0', 2.6);
    key.position.set(-1.2, 3, 1.6);
    const rim = new THREE.DirectionalLight('#8FB4E8', 1.4);
    rim.position.set(1.5, 0.6, -2);
    this.scene.add(new THREE.HemisphereLight('#DCEBFA', '#4A5A6C', 1.8), key, rim, this.table);
    this.table.rotation.y = -0.5;
    this.listen();
    this.observer = new IntersectionObserver((entries) => {
      this.visible = entries.at(-1)!.isIntersecting;
      if (this.visible) this.wake();
      else this.sleep();
    });
    this.observer.observe(canvas);
  }

  /** The model is swapped with the next drawn frame, so sweeping over many cards builds only what is seen. */
  show(visualId: string): void {
    this.wanted = visualId;
    this.wantedCharacter = null;
    this.invalidate();
  }

  /** Shows a character (procedural or VRM override) wearing a pair of procedural Striker Units. */
  showCharacter(characterVisualId: string, strikerVisualId: string): void {
    this.wantedCharacter = characterVisualId;
    this.wanted = strikerVisualId;
    this.invalidate();
  }

  /** Live-updates VRM fit overrides for the currently previewed character without rebuilding the scene. */
  updateVrmFit(characterVisualId: string, fit: VrmFitConfig): void {
    this.library.updateOverrideFit(characterVisualId, fit);
    this.invalidate();
  }

  dispose(): void {
    this.sleep();
    this.visible = false;
    this.observer.disconnect();
    this.listeners.abort();
    this.clear();
    // Built models and their materials still point at this renderer; a sortie builds its own.
    // A preview that arrived too late built nothing; releasing then would pull the models from under a sortie.
    if (this.seen.size > 0) releaseShared();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private listen(): void {
    const { canvas } = this;
    const { signal } = this.listeners;
    let from: { id: number; x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (from) return;
      from = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    }, { signal });
    canvas.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      this.turn(e.clientX - from.x, e.pointerType === 'touch' ? 0 : e.clientY - from.y);
      from.x = e.clientX;
      from.y = e.clientY;
    }, { signal });
    const end = (e: PointerEvent) => {
      if (from?.id === e.pointerId) from = null;
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) canvas.addEventListener(type, end, { signal });
    window.addEventListener('resize', () => this.invalidate(), { signal });
  }

  /** Vertical touch drags scroll the panel, so they never get here. */
  private turn(dx: number, dy: number): void {
    this.table.rotation.y += dx * DRAG_RAD_PER_PX;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * DRAG_RAD_PER_PX, PITCH.min, PITCH.max);
    this.hold = HOLD_SEC;
    this.invalidate();
  }

  private invalidate(): void {
    this.dirty = true;
    if (this.visible) this.wake();
  }

  private wake(): void {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.draw);
  }

  private sleep(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly draw = (now: number): void => {
    const dt = Math.min(0.1, Math.max(0, now - this.last) / 1000);
    this.last = now;
    this.frame = 0;
    if (this.wanted !== this.built || this.wantedCharacter !== this.builtCharacter) this.build();
    this.resize();
    if (this.witchView) {
      this.witchView.update(PREVIEW_FLYER, this.still ? 0 : dt);
      this.units.forEach((unit) => {
        const flame = unit.getObjectByName('exhaust');
        if (flame) flame.scale.y = IDLE_FLAME;
      });
    }
    if (!this.still) {
      this.hold = Math.max(0, this.hold - dt);
      if (this.hold === 0) this.table.rotation.y += dt * TURN_RAD_PER_SEC;
      if (!this.witchView) {
        this.units.forEach((unit, i) => {
          const vanes = unit.getObjectByName('vanes');
          if (vanes) vanes.rotation.y += dt * 4 * (i === 0 ? -1 : 1);
        });
      }
      this.dirty = true;
    }
    if (this.dirty) {
      this.dirty = false;
      this.aim();
      this.renderer.render(this.scene, this.camera);
    }
    if (!this.still) this.frame = requestAnimationFrame(this.draw);
  };

  private clear(): void {
    for (const unit of this.units) this.library.release(unit);
    this.units = [];
    if (this.characterNode) {
      this.library.release(this.characterNode);
      this.characterNode = null;
    }
    this.witchView = null;
    this.table.clear();
  }

  private build(): void {
    this.clear();
    const id = this.wanted!;
    const charId = this.wantedCharacter;
    this.built = id;
    this.builtCharacter = charId;
    const key = charId ? `${charId}+${id}` : id;
    if (!this.seen.has(key) && this.seen.size >= MODELS_KEPT) {
      releaseShared();
      this.seen.clear();
    }
    this.seen.add(key);

    if (charId) {
      const rigGroup = new THREE.Group();
      this.characterNode = this.library.node(charId);
      this.units = [this.library.node(id), this.library.node(id)];
      rigGroup.add(this.characterNode, ...this.units);
      this.table.add(rigGroup);
      this.witchView = new WitchView(this.characterNode, this.units, [], null, 'still', 0, 0.4);
      this.witchView.update(PREVIEW_FLYER, 0.016);
      this.units.forEach((unit) => {
        const flame = unit.getObjectByName('exhaust');
        if (flame) flame.scale.y = IDLE_FLAME;
      });
      this.reach = { radius: 1.05, height: 0.48 };
      return;
    }

    this.units = [this.library.node(id), this.library.node(id)];
    const box = new THREE.Box3();
    // The flame and the thrust ring do not count: they would push the hull off the middle.
    const hull = this.units[0]!.getObjectByName('hull') ?? this.units[0]!;
    box.setFromObject(hull);
    const size = box.getSize(new THREE.Vector3());
    const middle = box.getCenter(new THREE.Vector3());
    const apart = (size.x * (1 + GAP)) / 2;
    this.units.forEach((unit, i) => {
      const side = i === 0 ? -1 : 1;
      // Built nose up (+Y) with the back toward +Z: laid down, the nose points away and the fin up.
      const holder = new THREE.Group();
      holder.rotation.x = -Math.PI / 2;
      const flame = unit.getObjectByName('exhaust');
      if (flame) flame.scale.y = IDLE_FLAME;
      unit.position.set(side * apart - middle.x, -middle.y, -middle.z);
      holder.add(unit);
      this.table.add(holder);
    });
    this.reach = { radius: Math.hypot(apart + size.x / 2, size.y / 2), height: size.z / 2 };
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const ratio = Math.min(2, window.devicePixelRatio);
    const size = `${width}x${height}@${ratio}`;
    if (size === this.size || width === 0 || height === 0) return;
    this.size = size;
    this.dirty = true;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  /** Far enough back that the pair stays inside the frame at every angle of the table. */
  private aim(): void {
    const { radius, height } = this.reach;
    const up = radius * Math.sin(this.pitch) + height * Math.cos(this.pitch);
    const half = Math.tan(THREE.MathUtils.degToRad(FOV_DEG / 2));
    // The near edge of the table is closer to the camera than its middle.
    const distance = Math.max(up / half, radius / (half * this.camera.aspect)) + radius * Math.cos(this.pitch) * 0.4;
    this.camera.position.set(0, Math.sin(this.pitch) * distance, Math.cos(this.pitch) * distance);
    this.camera.lookAt(0, 0, 0);
  }
}
