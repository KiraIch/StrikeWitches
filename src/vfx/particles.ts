/** One fixed buffer of points for every burst and trail: it never grows (01 §1.2). */
import * as THREE from 'three';
import { createRng, nextRandom } from '../core/rng';
import type { Settings } from '../core/types';

export const PARTICLE_CAPACITY: Record<Settings['quality'], number> = { low: 800, medium: 2000, high: 5000 };

export interface Burst {
  count: number;
  /** m/s, outward in every direction. */
  speed: number;
  life: number;
  color: string;
  /** Added to every particle's velocity. */
  drift?: { x: number; y: number; z: number };
}

/** Soft round sparks instead of squares; additive, so darker means fainter. */
function roundPoints(shader: { fragmentShader: string }): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    '#include <color_fragment>\n  diffuseColor.rgb *= smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));',
  );
}

export class Particles {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly position: Float32Array;
  private readonly color: Float32Array;
  private readonly velocity: Float32Array;
  private readonly life: Float32Array;
  private readonly span: Float32Array;
  private readonly base: Float32Array;
  private next = 0;
  /** Upper bound of the particles still alive. */
  private live = 0;
  private readonly rng = createRng(11);
  private readonly tint = new THREE.Color();

  constructor(readonly capacity: number, size = 1.4) {
    this.position = new Float32Array(capacity * 3);
    this.color = new Float32Array(capacity * 3);
    this.velocity = new Float32Array(capacity * 3);
    this.base = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.span = new Float32Array(capacity);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.color, 3));
    // Additive: a faded particle turns black, which adds nothing.
    const material = new THREE.PointsMaterial({ size, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    material.onBeforeCompile = roundPoints;
    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
  }

  get active(): number {
    return this.life.reduce((n, l) => n + (l > 0 ? 1 : 0), 0);
  }

  /** The oldest slot is taken over when the buffer is full. */
  emit(at: { x: number; y: number; z: number }, burst: Burst): void {
    this.tint.set(burst.color);
    this.live += burst.count;
    for (let n = 0; n < burst.count; n++) {
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      const y = 2 * nextRandom(this.rng) - 1;
      const a = 2 * Math.PI * nextRandom(this.rng);
      const r = Math.sqrt(1 - y * y);
      const speed = burst.speed * (0.4 + 0.6 * nextRandom(this.rng));
      const k = i * 3;
      this.velocity[k] = Math.cos(a) * r * speed + (burst.drift?.x ?? 0);
      this.velocity[k + 1] = y * speed + (burst.drift?.y ?? 0);
      this.velocity[k + 2] = Math.sin(a) * r * speed + (burst.drift?.z ?? 0);
      this.position[k] = at.x;
      this.position[k + 1] = at.y;
      this.position[k + 2] = at.z;
      this.base[k] = this.tint.r;
      this.base[k + 1] = this.tint.g;
      this.base[k + 2] = this.tint.b;
      this.life[i] = this.span[i] = burst.life;
    }
  }

  update(dt: number): void {
    // The frame after the last one fades still uploads, so no stale point is left behind.
    this.points.visible = this.live > 0;
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i]! <= 0) continue;
      this.life[i] = Math.max(0, this.life[i]! - dt);
      if (this.life[i]! > 0) live++;
      const fade = this.life[i]! / this.span[i]!;
      for (let k = i * 3; k < i * 3 + 3; k++) {
        this.position[k]! += this.velocity[k]! * dt;
        this.color[k] = this.base[k]! * fade;
      }
    }
    this.live = live;
    this.points.geometry.getAttribute('position').needsUpdate = true;
    this.points.geometry.getAttribute('color').needsUpdate = true;
  }
}
