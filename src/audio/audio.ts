/**
 * Sound effects and the music hook. Placeholders are synthesised with Web Audio (01 §1.7); a listed
 * source file replaces them, and a failed load keeps the tone.
 */
import type { EventBus } from '../core/eventBus';
import { WING_PREFIX } from '../core/ports';
import type { AssetData, Settings, WeaponKind } from '../core/types';
import { gunRecipe, RECIPES, renderVoices } from './synth';
import type { Registry } from '../data/registry';

const TONE_SEC = 0.08;
const TONE_GAIN = 0.3;
/** Same sound again no sooner than this, so automatic fire does not pile up. */
const REPEAT_GAP_SEC = 0.06;
const MAX_VOICES = 12;

export function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return hash;
}

export const toneFrequency = (id: string): number => 220 + (fnv1a(id) % 24) * 20;

export class GameAudio {
  private context: AudioContext | null = null;
  private sfxOut: GainNode | null = null;
  private bgmOut: GainNode | null = null;
  private volumes = { masterVolume: 0.8, bgmVolume: 0.7, sfxVolume: 0.8 };
  private readonly last = new Map<string, number>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private music: { id: string; node: AudioBufferSourceNode | null } | null = null;
  /** One load per id; a failed one stays listed, so it is not fetched again. */
  private readonly loads = new Map<string, Promise<void>>();
  /** Set by a development hot swap; replaces the bundled asset list. */
  private swapped: Map<string, AssetData> | null = null;
  private stamp = 0;
  private voices = 0;

  constructor(
    private readonly asset: (id: string) => AssetData | undefined,
    private readonly fallback: (assetId: string, reason: string) => void = () => {},
    private readonly create: () => AudioContext | null = () =>
      typeof AudioContext === 'undefined' ? null : new AudioContext(),
  ) {}

  /** Call from a user gesture: browsers start audio only then. */
  unlock(): void {
    try {
      if (!this.context) {
        const context = (this.context = this.create());
        if (!context) return;
        const sfx = context.createGain();
        const bgm = context.createGain();
        sfx.connect(context.destination);
        bgm.connect(context.destination);
        this.sfxOut = sfx;
        this.bgmOut = bgm;
        this.apply();
        // Music asked for before the first gesture starts now.
        if (this.music) this.playMusic(this.music.id, true);
      }
      const running = this.context;
      // iOS also reports 'interrupted' (call, app switch), which is missing from the DOM type.
      const state: string | undefined = running?.state;
      if (running && state !== 'running' && state !== 'closed') {
        void running.resume().catch((e: unknown) => console.warn('audio resume', e));
      }
    } catch (error) {
      console.warn('audio unavailable', error);
      this.context = null;
    }
  }

  setVolumes(settings: Pick<Settings, 'masterVolume' | 'bgmVolume' | 'sfxVolume'>): void {
    this.volumes = {
      masterVolume: settings.masterVolume,
      bgmVolume: settings.bgmVolume,
      sfxVolume: settings.sfxVolume,
    };
    this.apply();
  }

  /** Development hot swap (01 §1.7): drops every decoded sound and restarts the music. */
  update(assets: readonly AssetData[]): void {
    this.swapped = new Map(assets.map((a) => [a.id, a]));
    this.stamp += 1;
    this.buffers.clear();
    this.loads.clear();
    if (this.music) this.playMusic(this.music.id, true);
  }

  private source(id: string): AssetData['source'] | undefined {
    return (this.swapped ? this.swapped.get(id) : this.asset(id))?.source;
  }

  private apply(): void {
    if (this.sfxOut) this.sfxOut.gain.value = this.volumes.masterVolume * this.volumes.sfxVolume;
    if (this.bgmOut) this.bgmOut.gain.value = this.volumes.masterVolume * this.volumes.bgmVolume;
  }

  play(id: string, { rate = 1, gain: level = 1, kind }: { rate?: number; gain?: number; kind?: WeaponKind } = {}): void {
    const context = this.context;
    if (!context || !this.sfxOut) return;
    const now = context.currentTime;
    if (now - (this.last.get(id) ?? -1) < REPEAT_GAP_SEC || this.voices >= MAX_VOICES) return;
    this.last.set(id, now);
    const buffer = this.buffers.get(id);
    if (!buffer && this.source(id)) void this.load(id);
    const detune = ((fnv1a(id) % 17) - 8) / 100;
    const recipe = buffer ? undefined : kind ? gunRecipe(kind, detune) : RECIPES[id];
    if (recipe && 'createBiquadFilter' in context) {
      const nodes = renderVoices(context, this.sfxOut, recipe, rate, TONE_GAIN * level);
      this.voices += 1;
      nodes[nodes.length - 1]!.onended = () => {
        this.voices -= 1;
      };
      return;
    }
    const gain = context.createGain();
    gain.connect(this.sfxOut);
    let node: AudioScheduledSourceNode;
    if (buffer) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      if (source.playbackRate) source.playbackRate.value = rate;
      node = source;
    } else {
      const oscillator = context.createOscillator();
      oscillator.type = 'triangle';
      oscillator.frequency.value = toneFrequency(id) * rate;
      gain.gain.setValueAtTime(TONE_GAIN * level, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + TONE_SEC);
      node = oscillator;
    }
    node.connect(gain);
    this.voices += 1;
    node.onended = () => {
      this.voices -= 1;
      gain.disconnect();
    };
    node.start(now);
    if (!buffer) node.stop(now + TONE_SEC);
  }

  /** Loops a track. The placeholder is silence, so without a source file nothing sounds. */
  playMusic(id: string | null, restart = false): void {
    if (!restart && id === (this.music?.id ?? null)) return;
    this.music?.node?.stop();
    this.music = id === null ? null : { id, node: null };
    if (id !== null && this.context && this.source(id)) void this.load(id).then(() => this.startMusic(id));
  }

  private startMusic(id: string): void {
    const buffer = this.buffers.get(id);
    if (!this.context || !this.bgmOut || !buffer || this.music?.id !== id || this.music.node) return;
    const node = this.context.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    node.connect(this.bgmOut);
    node.start();
    this.music.node = node;
  }

  private load(id: string): Promise<void> {
    const source = this.source(id);
    const context = this.context;
    if (!source || !context) return Promise.resolve();
    let pending = this.loads.get(id);
    if (!pending) {
      pending = this.fetchSound(context, id, `assets/${source.url}${this.stamp ? `?v=${this.stamp}` : ''}`, this.stamp);
      this.loads.set(id, pending);
    }
    return pending;
  }

  private async fetchSound(context: AudioContext, id: string, url: string, stamp: number): Promise<void> {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      // A load overtaken by a hot swap is thrown away.
      if (stamp === this.stamp) this.buffers.set(id, buffer);
    } catch (error) {
      console.warn('sound load failed, keeping the placeholder', id, error);
      if (stamp === this.stamp) this.fallback(id, error instanceof Error ? error.message : String(error));
    }
  }
}

/** Turns that a sound would announce as a threat although they are none. */
const QUIET_TACTICS: ReadonlySet<string> = new Set(['launch_stopped', 'core_shift', 'mended', 'mend_stopped']);

/** Sortie events to sound ids. Weapon and attack sounds come from their data. */
export function bindSortieAudio(audio: GameAudio, bus: EventBus, registry: Registry): void {
  bus.on('weapon:fired', (e) => audio.play(registry.weapon(e.weaponId).sfxId, { kind: registry.weapon(e.weaponId).kind }));
  // A companion's hits stay silent, so the sound always answers the player's own trigger.
  const own = (sourceId: string) => !sourceId.startsWith(WING_PREFIX);
  bus.on('enemy:plateHit', (e) => own(e.sourceId) && audio.play('sfx.hit.plate', { rate: e.kind === 'pierce' ? 1.25 : e.kind === 'glance' ? 0.7 : 1 }));
  bus.on('enemy:coreHit', (e) => own(e.sourceId) && audio.play('sfx.hit.core'));
  bus.on('combat:perfectEvade', () => audio.play('sfx.ui.perfect'));
  bus.on('enemy:phaseChanged', () => audio.play('sfx.ui.phase'));
  bus.on('score:chainChanged', (e) => {
    if (e.reason === 'gain' && e.chain % 5 === 0) audio.play('sfx.ui.chain', { rate: 2 ** (e.chain / 5 / 12) });
  });
  bus.on('ultimate:released', (e) => audio.play(registry.weapon(e.weaponId).sfxId));
  bus.on('melee:swung', (e) => audio.play(registry.weapon(e.weaponId).sfxId));
  bus.on('enemy:attackPhaseChanged', (e) => {
    if (e.phase === 'CHARGE' || e.phase === 'ACTIVE') audio.play(registry.enemyAttack(e.attackId).sfxId);
  });
  bus.on('magic:shieldRaised', () => audio.play('sfx.fx.shield_raise'));
  bus.on('magic:shieldBlocked', () => audio.play('sfx.fx.shield_hit'));
  bus.on('magic:shieldBroken', () => audio.play('sfx.fx.shield_break'));
  bus.on('magic:exhausted', () => audio.play('sfx.fx.exhausted'));
  bus.on('weapon:overheated', () => audio.play('sfx.fx.overheat'));
  bus.on('enemy:plateStateChanged', (e) => {
    if (e.to === 'BROKEN') audio.play('sfx.fx.plate_break');
  });
  bus.on('enemy:destroyed', (e) => audio.play(e.sizeClass === 'small' ? 'sfx.fx.kill_small' : 'sfx.fx.kill_large'));
  bus.on('mission:resupplied', () => audio.play('ui.confirm'));
  bus.on('pickup:collected', (e) => audio.play('ui.confirm', { rate: e.kind === 'hp' ? 1.2 : 1.4 }));
  bus.on('combat:blast', () => audio.play('sfx.fx.kill_large', { rate: 0.8 }));
  bus.on('enemy:tactic', (e) => (e.kind === 'command_broken' ? audio.play('sfx.ui.phase') : !QUIET_TACTICS.has(e.kind) && audio.play('sfx.ui.incoming', { rate: e.kind === 'fuse' || e.kind === 'mirror' ? 1.3 : 0.8 })));
  bus.on('mission:event', (e) => audio.play(e.state === 'missed' ? 'ui.cancel' : 'sfx.ui.phase'));
  bus.on('mission:bounty', (e) => audio.play(e.state === 'missed' ? 'ui.cancel' : 'sfx.ui.phase'));
}
