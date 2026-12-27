/**
 * Noise and colour output shared by the sky, sea, cloud and haze shaders. These fill the screen, so they
 * decide the frame time of a weak graphics chip: no sine, no power function and no texture in here.
 */
export const NOISE_GLSL = `
// Four corner values at once from plain arithmetic, repeating every 71 cells. p holds two opposite corners.
vec4 corners(vec4 p){
  p = p - floor(p * (1.0 / 71.0)) * 71.0 + vec4(26.0, 161.0, 26.0, 161.0);
  p *= p;
  return fract(p.xzxz * p.yyww * (1.0 / 951.135664));
}
float blend(vec4 c, vec2 f){
  f = f * f * (3.0 - 2.0 * f);
  vec2 row = mix(c.xy, c.zw, f.y);
  return mix(row.x, row.y, f.x);
}
// Smooth value noise of unit cells, 0 to 1.
float noise(vec2 p){ vec2 i = floor(p); return blend(corners(vec4(i, i + 1.0)), p - i); }
// The same with its slope along x and y, for the price of one.
vec3 noiseSlope(vec2 p){
  vec2 i = floor(p); vec2 f = p - i; vec2 u = f * f * (3.0 - 2.0 * f);
  vec4 c = corners(vec4(i, i + 1.0));
  vec2 a = c.yz - c.x; float k = c.x - c.y - c.z + c.w;
  return vec3(c.x + dot(a, u) + k * u.x * u.y, 6.0 * f * (1.0 - f) * (a + k * u.yx));
}
// Linear light to sRGB by square roots: within one step of 255 of the exact curve.
vec3 toScreen(vec3 c){
  vec3 a = sqrt(max(c, 0.0)); vec3 b = sqrt(a);
  return 0.585122381 * a + 0.783140355 * b - 0.368262736 * sqrt(b);
}`;
