/** Sky dome, moving sea, soft cloud cards, speed lines and lights. Looks only: the sea stays at Y = 0. */
import * as THREE from 'three';
import type { EnvironmentLook, QualityLook } from '../core/types';
import { createRng, nextRandom } from '../core/rng';

const SUN_DIR = new THREE.Vector3(0.45, 0.55, -0.7).normalize();
const SEA_SNAP_M = 64;
const CLOUDS_PER_PUFF = 6;

const NOISE = `
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}`;

const color = (hex: string) => ({ value: new THREE.Color(hex) });

export class EnvironmentView {
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly sea: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly lines = new THREE.Group();
  private readonly lineMaterial = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthTest: false });
  private time = 0;

  constructor(
    scene: THREE.Scene,
    look: EnvironmentLook,
    private readonly quality: QualityLook,
    reduceFlashes: boolean,
  ) {
    scene.background = new THREE.Color(look.horizon);
    scene.fog = new THREE.Fog(look.horizon, look.fogNear, look.fogFar);
    scene.add(new THREE.HemisphereLight(look.horizon, look.seaShallow, look.fill));
    const sun = new THREE.DirectionalLight(look.sun, look.sunPower);
    sun.position.copy(SUN_DIR);
    scene.add(sun);
    if (look.rim > 0) {
      const rim = new THREE.DirectionalLight('#7F96C8', look.rim);
      rim.position.set(-0.3, 0.2, 1);
      scene.add(rim);
    }
    const rng = createRng(7);

    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(9000, 24, 12),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { zenith: color(look.zenith), horizon: color(look.horizon), sunColor: color(look.sun), sunDir: { value: SUN_DIR } },
        vertexShader: `varying vec3 dir; void main(){ dir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform vec3 zenith, horizon, sunColor, sunDir; varying vec3 dir;
          void main(){
            vec3 d = normalize(dir);
            vec3 c = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
            float s = max(dot(d, sunDir), 0.0);
            c += sunColor * (smoothstep(0.9990, 0.9995, s) * 0.8 + pow(s, 24.0) * 0.18);
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    if (look.stars > 0 && quality.seaDetail) {
      const points: number[] = [];
      for (let i = 0; i < look.stars; i++) {
        const a = nextRandom(rng) * Math.PI * 2;
        const y = 0.12 + nextRandom(rng) * 0.85;
        const r = Math.sqrt(1 - y * y);
        points.push(Math.cos(a) * r * 8500, y * 8500, Math.sin(a) * r * 8500);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      this.sky.add(new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#dfe8ff', size: 2, sizeAttenuation: false, fog: false })));
    }
    scene.add(this.sky);

    this.sea = new THREE.Mesh(
      new THREE.PlaneGeometry(24000, 24000).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: {
          deep: color(look.seaDeep), shallow: color(look.seaShallow), horizon: color(look.horizon), sunColor: color(look.sun),
          sunDir: { value: SUN_DIR }, time: { value: 0 }, detail: { value: quality.seaDetail ? 1 : 0 },
          fogNear: { value: look.fogNear }, fogFar: { value: look.fogFar },
        },
        vertexShader: `varying vec3 world; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); world = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform vec3 deep, shallow, horizon, sunColor, sunDir; uniform float time, detail, fogNear, fogFar; varying vec3 world;
          ${NOISE}
          float wave(vec2 p){
            float h = noise(p * 0.021 + vec2(time * 0.19, time * 0.11));
            if (detail > 0.5) h += 0.5 * noise(p * 0.063 - vec2(time * 0.33, -time * 0.21));
            return h;
          }
          void main(){
            float dist = distance(cameraPosition, world);
            float calm = clamp(1.0 - dist / 5000.0, 0.0, 1.0);
            float h = wave(world.xz);
            vec3 n = normalize(vec3((h - wave(world.xz + vec2(3.0, 0.0))) * 2.2 * calm, 1.0, (h - wave(world.xz + vec2(0.0, 3.0))) * 2.2 * calm));
            vec3 view = normalize(cameraPosition - world);
            float fresnel = pow(1.0 - max(dot(view, n), 0.0), 3.0);
            vec3 c = mix(deep, shallow, clamp(h * 0.55 * calm + 0.15, 0.0, 1.0));
            c = mix(c, horizon, fresnel * 0.7);
            if (detail > 0.5) {
              c += sunColor * pow(max(dot(reflect(-sunDir, n), view), 0.0), 90.0) * 0.5;
              c = mix(c, vec3(0.8, 0.87, 0.9), smoothstep(0.78, 0.92, noise(world.xz * 0.09 + time * 0.2) * h) * 0.5 * calm);
            }
            c = mix(c, horizon, smoothstep(fogNear, fogFar, dist));
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    scene.add(this.sea);

    this.clouds = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 0.55),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { lit: color(look.cloudLit), shade: color(look.cloudShade), horizon: color(look.horizon), fogNear: { value: look.fogNear }, fogFar: { value: look.fogFar } },
        vertexShader: `varying vec2 card; varying float dist; varying float seed;
          void main(){
            card = uv;
            vec4 centre = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            seed = fract(instanceMatrix[3].x * 0.013);
            dist = length(centre.xyz);
            centre.xy += position.xy * length(instanceMatrix[0].xyz);
            gl_Position = projectionMatrix * centre;
          }`,
        fragmentShader: `uniform vec3 lit, shade, horizon; uniform float fogNear, fogFar; varying vec2 card; varying float dist; varying float seed;
          ${NOISE}
          void main(){
            vec2 p = (card - 0.5) * 2.0;
            float body = 1.0 - length(p) + (noise(card * 5.0 + seed * 40.0) - 0.5) * 0.7;
            float alpha = smoothstep(0.02, 0.55, body) * 0.7;
            // Nothing solid right in front of the sights.
            alpha *= smoothstep(120.0, 420.0, dist);
            if (alpha < 0.01) discard;
            vec3 c = mix(shade, lit, smoothstep(0.2, 0.75, card.y));
            c = mix(c, horizon, smoothstep(fogNear, fogFar, dist));
            gl_FragColor = vec4(c, alpha);
            #include <colorspace_fragment>
          }`,
      }),
      quality.clouds,
    );
    const dummy = new THREE.Object3D();
    const centre = new THREE.Vector3();
    for (let i = 0; i < quality.clouds; i++) {
      const k = i % CLOUDS_PER_PUFF;
      if (k === 0) centre.set((nextRandom(rng) - 0.5) * 9000, 700 + nextRandom(rng) * 1100, (nextRandom(rng) - 0.5) * 9000);
      dummy.position.set(centre.x + (k - 2.5) * 55 + (nextRandom(rng) - 0.5) * 60, centre.y + (nextRandom(rng) - 0.5) * 40, centre.z + (nextRandom(rng) - 0.5) * 120);
      dummy.scale.setScalar(130 + nextRandom(rng) * 130);
      dummy.updateMatrix();
      this.clouds.setMatrixAt(i, dummy.matrix);
    }
    this.clouds.frustumCulled = false;
    scene.add(this.clouds);

    // Wind streaks in camera space, only in the outer part of the view.
    const streaks: number[] = [];
    for (let i = 0; i < (reduceFlashes ? 0 : quality.speedLines); i++) {
      const a = nextRandom(rng) * Math.PI * 2;
      const r = 8 + nextRandom(rng) * 6;
      const x = Math.cos(a) * r * 1.4;
      const y = Math.sin(a) * r * 0.8;
      streaks.push(x, y, -16, x * 1.18, y * 1.18, -14);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(streaks, 3));
    const segments = new THREE.LineSegments(geometry, this.lineMaterial);
    segments.frustumCulled = false;
    this.lines.add(segments);
    scene.add(this.lines);
  }

  /** Auto degrade (step 1: half the clouds, step 2: flat sea). */
  setDegrade(stage: number): void {
    this.clouds.count = stage >= 1 ? Math.floor(this.quality.clouds / 2) : this.quality.clouds;
    if (stage >= 2) this.sea.material.uniforms.detail!.value = 0;
  }

  update(camera: THREE.Camera, dt: number, boosting: boolean): void {
    this.time += dt;
    this.sky.position.copy(camera.position);
    this.sea.position.set(Math.round(camera.position.x / SEA_SNAP_M) * SEA_SNAP_M, 0, Math.round(camera.position.z / SEA_SNAP_M) * SEA_SNAP_M);
    this.sea.material.uniforms.time!.value = this.time;
    this.lines.position.copy(camera.position);
    this.lines.quaternion.copy(camera.quaternion);
    this.lines.scale.setScalar(0.92 + ((this.time * 2.5) % 1) * 0.16);
    this.lineMaterial.opacity += ((boosting ? 0.35 : 0) - this.lineMaterial.opacity) * Math.min(1, dt * 8);
    this.lines.visible = this.lineMaterial.opacity > 0.02;
  }
}
