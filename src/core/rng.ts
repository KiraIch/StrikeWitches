/** mulberry32 with the state kept in plain data so WorldState stays comparable. */
export interface RngState {
  s: number;
}

export const createRng = (seed: number): RngState => ({ s: seed >>> 0 });

export const nextRandom = (rng: RngState): number => {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
