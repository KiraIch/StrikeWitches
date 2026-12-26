export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const DEG = Math.PI / 180;

export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, s: number): Vec3 => v3(a.x * s, a.y * s, a.z * s);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 =>
  v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const length = (a: Vec3): number => Math.sqrt(dot(a, a));
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l > 1e-12 ? scale(a, 1 / l) : v3();
};
export const clampLength = (a: Vec3, max: number): Vec3 => {
  const l = length(a);
  return l > max && l > 0 ? scale(a, max / l) : a;
};
export const angleBetweenDeg = (a: Vec3, b: Vec3): number =>
  Math.acos(clamp(dot(normalize(a), normalize(b)), -1, 1)) / DEG;

/** 01 §1.2: right-handed, Y up, body forward is -Z, right is +X. */
export const FORWARD: Vec3 = { x: 0, y: 0, z: -1 };
export const RIGHT: Vec3 = { x: 1, y: 0, z: 0 };
export const UP: Vec3 = { x: 0, y: 1, z: 0 };

export const quatIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export const quatFromAxisAngle = (axis: Vec3, deg: number): Quat => {
  const half = (deg * DEG) / 2;
  const s = Math.sin(half);
  const n = normalize(axis);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(half) };
};

export const quatMul = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export const quatNormalize = (q: Quat): Quat => {
  const l = Math.hypot(q.x, q.y, q.z, q.w);
  return l > 1e-12 ? { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l } : quatIdentity();
};

export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const u = v3(q.x, q.y, q.z);
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q.w)), cross(u, t));
};

/** Rotate `from` toward `to` by at most `maxDeg` (slerp). */
export const rotateTowards = (from: Quat, to: Quat, maxDeg: number): Quat => {
  let d = from.x * to.x + from.y * to.y + from.z * to.z + from.w * to.w;
  let t = to;
  if (d < 0) {
    d = -d;
    t = { x: -to.x, y: -to.y, z: -to.z, w: -to.w };
  }
  const angle = (2 * Math.acos(clamp(d, -1, 1))) / DEG;
  if (angle <= maxDeg || angle < 1e-6) return quatNormalize(t);
  const k = maxDeg / angle;
  const half = Math.acos(clamp(d, -1, 1));
  const s = Math.sin(half);
  const a = Math.sin((1 - k) * half) / s;
  const b = Math.sin(k * half) / s;
  return quatNormalize({
    x: from.x * a + t.x * b,
    y: from.y * a + t.y * b,
    z: from.z * a + t.z * b,
    w: from.w * a + t.w * b,
  });
};

/** Orientation whose forward (-Z) points along `d`, without roll. */
export const quatLookAt = (d: Vec3): Quat => {
  const n = normalize(d);
  const yaw = Math.atan2(-n.x, -n.z) / DEG;
  const pitch = Math.asin(clamp(n.y, -1, 1)) / DEG;
  return quatMul(quatFromAxisAngle(UP, yaw), quatFromAxisAngle(RIGHT, pitch));
};

export const conjugate = (q: Quat): Quat => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });

/** Turns the unit vector `from` toward the unit vector `to` by at most `maxDeg`. */
export const turnTowards = (from: Vec3, to: Vec3, maxDeg: number): Vec3 => {
  const angle = angleBetweenDeg(from, to);
  if (angle <= maxDeg || angle < 1e-6) return normalize(to);
  let axis = cross(from, to);
  if (length(axis) < 1e-9) axis = cross(from, Math.abs(from.y) < 0.9 ? UP : RIGHT);
  return normalize(rotate(quatFromAxisAngle(axis, maxDeg), from));
};
