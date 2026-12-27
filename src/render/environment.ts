/** Sky dome, moving sea, soft cloud cards, speed lines and lights. Looks only: the sea stays at Y = 0. */
import * as THREE from 'three';
import type { EnvironmentLook, QualityLook, TheaterLook } from '../core/types';
import { createRng, nextRandom } from '../core/rng';
import { landmarks, nestCloud } from './landmarks';
import { NOISE_GLSL } from './shaderNoise';

const SUN_DIR = new THREE.Vector3(0.45, 0.55, -0.7).normalize();
const SEA_SNAP_M = 64;
const CLOUDS_PER_PUFF = 6;
/** Share of the sky sphere that is drawn, from the zenith: to 18 degrees below the horizon. */
const SKY_SHARE = 0.6;

const color = (hex: string) => ({ value: new THREE.Color(hex) });

export class EnvironmentView {
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly sea: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly clouds: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly lines = new THREE.Group();
  private readonly lineMaterial = new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthTest: false });
  private nest: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private time = 0;

  constructor(
    scene: THREE.Scene,
    look: EnvironmentLook,
    private readonly quality: QualityLook,
    reduceFlashes: boolean,
    theater?: TheaterLook,
    missionId = '',
    arenaRadiusM = 3500,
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
      // Only down to where the sea begins at any height; below that the background has the same colour.
      new THREE.SphereGeometry(9000, 24, 8, 0, Math.PI * 2, 0, Math.PI * SKY_SHARE),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          zenith: color(look.zenith), horizon: color(look.horizon), sunColor: color(look.sun), sunDir: { value: SUN_DIR },
          veil: color(look.cloudLit), veilPower: { value: quality.seaDetail ? (look.stars > 0 ? 0.14 : 0.34) : 0 },
        },
        // On the far plane and drawn last, so only pixels nothing else covers are shaded.
        vertexShader: `varying vec3 dir; void main(){ dir = normalize(position); gl_Position = (projectionMatrix * modelViewMatrix * vec4(position, 1.0)).xyww; }`,
        fragmentShader: `uniform vec3 zenith, horizon, sunColor, sunDir, veil; uniform float veilPower; varying vec3 dir;
          ${NOISE_GLSL}
          void main(){
            vec3 d = normalize(dir);
            vec3 c = mix(horizon, zenith, pow(clamp(d.y, 0.0, 1.0), 0.6));
            // High, thin streaks of ice cloud, stretched along the wind.
            if (veilPower > 0.0 && d.y > 0.02) {
              vec2 p = d.xz / (d.y + 0.16);
              float streak = noise(p * vec2(1.3, 4.2)) * 0.6 + noise(p * vec2(3.1, 11.0) + 7.0) * 0.4;
              c = mix(c, veil, smoothstep(0.5, 0.95, streak) * smoothstep(0.02, 0.3, d.y) * veilPower);
            }
            // A warm haze gathers on the horizon under the sun. Whole powers are multiplied out: pow() is slow here.
            float low = 1.0 - min(abs(d.y), 1.0);
            low *= low * low;
            float toSun = max(dot(d.xz, sunDir.xz) * inversesqrt(max(dot(d.xz, d.xz) * dot(sunDir.xz, sunDir.xz), 1e-6)), 0.0);
            toSun *= toSun * toSun;
            c += sunColor * toSun * toSun * low * low * low * 0.12;
            float s = max(dot(d, sunDir), 0.0);
            float s8 = s * s; s8 *= s8; s8 *= s8;
            c += sunColor * (smoothstep(0.9990, 0.9995, s) * 0.8 + s8 * s8 * s8 * 0.18);
            gl_FragColor = vec4(toScreen(c), 1.0);
          }`,
      }),
    );
    this.sky.renderOrder = 10;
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
          cover: { value: theater?.landCover ?? 0 }, patchwork: { value: theater?.patchwork ?? 0 },
          lowland: color(theater?.lowland ?? '#000000'), upland: color(theater?.upland ?? '#000000'), light: { value: Math.min(1, 0.3 + look.sunPower * 0.32) },
        },
        vertexShader: `varying vec3 world; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); world = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform vec3 deep, shallow, horizon, sunColor, sunDir, lowland, upland; uniform float time, detail, fogNear, fogFar, cover, patchwork, light; varying vec3 world;
          ${NOISE_GLSL}
          // Height of the swell and its slope along x and z.
          vec3 wave(vec2 p){
            vec3 h = noiseSlope(p * 0.021 + vec2(time * 0.19, time * 0.11)) * vec3(1.0, 0.021, 0.021);
            if (detail > 0.5) h += noiseSlope(p * 0.063 - vec2(time * 0.33, -time * 0.21)) * vec3(0.5, 0.0315, 0.0315);
            return h;
          }
          // Flat ground painted with hills, fields and a pale shore; it has no height.
          vec3 ground(vec2 p, float shore, float dist, float bend){
            vec3 hills = noiseSlope(p * 0.0016);
            float relief = hills.x;
            float slope = dot(hills.yz, vec2(-0.05, 0.08));
            vec3 c = mix(lowland, upland, smoothstep(0.35, 0.8, relief));
            if (detail > 0.5 && dist < 5200.0) {
              vec2 bent = vec2(p.x * 0.83 - p.y * 0.55, p.x * 0.55 + p.y * 0.83) * 0.0062 + bend * 1.6;
              vec2 cell = floor(bent * vec2(1.0, 1.7));
              vec2 edge = abs(fract(bent * vec2(1.0, 1.7)) - 0.5);
              float near = 1.0 - dist / 5200.0;
              c *= 1.0 + (corners(cell.xyxy).x - 0.5) * patchwork * 0.7 * near;
              c = mix(c, lowland * 0.45, smoothstep(0.455, 0.49, max(edge.x, edge.y)) * patchwork * 0.8 * near);
              c *= 0.88 + 0.24 * noise(p * 0.035) * near;
            }
            c *= 1.0 + slope * 3.2;
            return mix(vec3(0.76, 0.7, 0.55), c, smoothstep(0.0, 0.02, shore)) * light;
          }
          vec3 water(float dist){
            float calm = clamp(1.0 - dist / 5000.0, 0.0, 1.0);
            float h = 0.0;
            vec3 n = vec3(0.0, 1.0, 0.0);
            if (calm > 0.0) {
              vec3 swell = wave(world.xz);
              h = swell.x;
              n = normalize(vec3(swell.y * -6.6 * calm, 1.0, swell.z * -6.6 * calm));
            }
            vec3 view = normalize(cameraPosition - world);
            float fresnel = 1.0 - max(dot(view, n), 0.0);
            fresnel *= fresnel * fresnel;
            vec3 c = mix(deep, shallow, clamp(h * 0.55 * calm + 0.15, 0.0, 1.0));
            c = mix(c, horizon, fresnel * 0.7);
            if (detail > 0.5) {
              // The 96th power, multiplied out.
              float glint = max(dot(reflect(-sunDir, n), view), 0.0);
              glint *= glint; glint *= glint; glint *= glint; glint *= glint; glint *= glint;
              c += sunColor * glint * glint * glint * 0.5;
              // Short crests close by only: far away they would break into specks.
              float close = clamp(1.0 - dist / 1500.0, 0.0, 1.0);
              vec2 along = vec2(world.x * 0.8 + world.z * 0.6, world.z * 0.8 - world.x * 0.6) * vec2(0.035, 0.12);
              if (close > 0.0) c = mix(c, vec3(0.8, 0.87, 0.9), smoothstep(0.72, 1.05, noise(along + time * 0.25) * h) * 0.38 * close * close);
            }
            return c;
          }
          void main(){
            float dist = distance(cameraPosition, world);
            vec3 c = horizon;
            // Work is skipped where it cannot show: in full fog, under land, and for waves too far to see.
            if (dist < fogFar) {
              float shore = -1.0;
              float bend = 0.0;
              if (cover > 0.0) {
                bend = noise(world.xz * 0.0011);
                float shape = noise(world.xz * 0.00035 + 135.05) * 0.66 + bend * 0.24 + noise(world.xz * 0.0052) * 0.1;
                shore = shape - mix(0.86, 0.1, cover);
              }
              if (shore < 0.003) c = water(dist);
              if (cover > 0.0) {
                // Shallows glow just off the beach.
                c = mix(c, shallow * 1.15, smoothstep(-0.05, 0.0, shore) * 0.6);
                if (shore > -0.003) c = mix(c, ground(world.xz, shore, dist, bend), smoothstep(-0.003, 0.003, shore));
              }
              // Drifting cloud shadows tie the ground to the sky.
              if (detail > 0.5) c *= 1.0 - 0.22 * smoothstep(0.55, 0.8, noise(world.xz * 0.0009 + time * 0.006));
              c = mix(c, horizon, smoothstep(fogNear, fogFar, dist));
            }
            gl_FragColor = vec4(toScreen(c), 1.0);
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
          ${NOISE_GLSL}
          void main(){
            vec2 p = (card - 0.5) * 2.0;
            float body = 1.0 - length(p) + (noise(card * 5.0 + seed * 40.0) - 0.5) * 0.7;
            float alpha = smoothstep(0.02, 0.55, body) * 0.7;
            // Nothing solid right in front of the sights.
            alpha *= smoothstep(120.0, 420.0, dist);
            if (alpha < 0.01) discard;
            vec3 c = mix(shade, lit, smoothstep(0.2, 0.75, card.y));
            c = mix(c, horizon, smoothstep(fogNear, fogFar, dist));
            gl_FragColor = vec4(toScreen(c), alpha);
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

    if (theater) {
      const ring = landmarks(theater, arenaRadiusM, quality.seaDetail ? 1 : 0.5);
      if (ring) scene.add(ring);
      if (theater.nest.includes(missionId)) {
        this.nest = nestCloud(look, arenaRadiusM);
        scene.add(this.nest);
      }
    }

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

  /** Auto degrade (step 1: half the clouds, step 2: flat sea and a clear sky). */
  setDegrade(stage: number): void {
    this.clouds.count = stage >= 1 ? Math.floor(this.quality.clouds / 2) : this.quality.clouds;
    if (stage < 2) return;
    this.sea.material.uniforms.detail!.value = 0;
    this.sky.material.uniforms.veilPower!.value = 0;
  }

  update(camera: THREE.Camera, dt: number, boosting: boolean): void {
    this.time += dt;
    this.sky.position.copy(camera.position);
    this.sea.position.set(Math.round(camera.position.x / SEA_SNAP_M) * SEA_SNAP_M, 0, Math.round(camera.position.z / SEA_SNAP_M) * SEA_SNAP_M);
    this.sea.material.uniforms.time!.value = this.time;
    if (this.nest) this.nest.material.uniforms.time!.value = this.time;
    this.lines.position.copy(camera.position);
    this.lines.quaternion.copy(camera.quaternion);
    this.lines.scale.setScalar(0.92 + ((this.time * 2.5) % 1) * 0.16);
    this.lineMaterial.opacity += ((boosting ? 0.35 : 0) - this.lineMaterial.opacity) * Math.min(1, dt * 8);
    this.lines.visible = this.lineMaterial.opacity > 0.02;
  }
}
