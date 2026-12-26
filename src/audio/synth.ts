/** Procedural sound recipes; a source file listed in the assets still replaces them. */
import type { WeaponKind } from '../core/types';

export interface Voice {
  wave: OscillatorType | 'noise';
  /** Start and end frequency in Hz; for noise the filter frequency. */
  from: number;
  to?: number;
  sec: number;
  filter?: BiquadFilterType;
  cutoff?: number;
  /** Start delay in seconds. */
  at?: number;
}

const tone = (wave: OscillatorType, from: number, sec: number, extra: Partial<Voice> = {}): Voice => ({ wave, from, sec, ...extra });
const noise = (filter: BiquadFilterType, from: number, sec: number): Voice => ({ wave: 'noise', filter, from, sec });

export const RECIPES: Record<string, Voice[]> = {
  'sfx.hit.plate': [noise('bandpass', 1800, 0.035)],
  'sfx.hit.core': [tone('sine', 880, 0.07, { to: 1320 })],
  'sfx.fx.kill_small': [tone('triangle', 520, 0.18, { to: 180 }), noise('highpass', 2500, 0.18)],
  'sfx.fx.kill_large': [tone('sine', 110, 0.7, { to: 38 }), noise('lowpass', 400, 0.7)],
  'sfx.ui.incoming': [tone('square', 660, 0.05), tone('square', 660, 0.05, { at: 0.09 })],
  'sfx.ui.perfect': [660, 990, 1320].map((f, i) => tone('sine', f, 0.045, { at: i * 0.045 })),
  'sfx.ui.chain': [tone('sine', 440, 0.09)],
  'sfx.ui.phase': [tone('sawtooth', 70, 0.6, { to: 140, filter: 'lowpass', cutoff: 600 })],
};

const GUNS: Record<WeaponKind, [number, number]> = {
  machine_gun: [2200, 0.06],
  autocannon: [1100, 0.11],
  anti_tank_rifle: [700, 0.22],
  rocket_launcher: [500, 0.3],
  melee_magic: [3200, 0.16],
};

/** `detune` is within ±0.08, so weapons of one kind stay apart. */
export const gunRecipe = (kind: WeaponKind, detune: number): Voice[] => {
  const [hz, sec] = GUNS[kind];
  return [noise('bandpass', hz * (1 + detune), sec)];
};

/** Schedules the voices into `out` and returns the nodes, the longest last. */
export function renderVoices(context: AudioContext, out: AudioNode, voices: readonly Voice[], rate: number, level: number): AudioScheduledSourceNode[] {
  const now = context.currentTime;
  return [...voices]
    .sort((a, b) => (a.at ?? 0) + a.sec - ((b.at ?? 0) + b.sec))
    .map((v) => {
      const start = now + (v.at ?? 0);
      const end = start + v.sec;
      const gain = context.createGain();
      gain.gain.setValueAtTime(level, start);
      gain.gain.exponentialRampToValueAtTime(0.001, end);
      gain.connect(out);
      let input: AudioNode = gain;
      if (v.filter) {
        const filter = context.createBiquadFilter();
        filter.type = v.filter;
        filter.frequency.value = (v.wave === 'noise' ? v.from : v.cutoff!) * rate;
        filter.connect(gain);
        input = filter;
      }
      let node: AudioScheduledSourceNode;
      if (v.wave === 'noise') {
        const source = context.createBufferSource();
        const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * v.sec), context.sampleRate);
        const samples = buffer.getChannelData(0);
        // Cosmetic only, never part of the simulation.
        let x = 1;
        for (let i = 0; i < samples.length; i++) {
          x = (x * 16807) % 2147483647;
          samples[i] = (x / 2147483647) * 2 - 1;
        }
        source.buffer = buffer;
        node = source;
      } else {
        const oscillator = context.createOscillator();
        oscillator.type = v.wave;
        oscillator.frequency.setValueAtTime(v.from * rate, start);
        if (v.to) oscillator.frequency.exponentialRampToValueAtTime(v.to * rate, end);
        node = oscillator;
      }
      node.connect(input);
      node.start(start);
      node.stop(end);
      return node;
    });
}
