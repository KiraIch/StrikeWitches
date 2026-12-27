/** What downed enemies leave behind, and the pay for a long chain (11 §2) [設計假設]. */
import type { EventBus } from '../core/eventBus';
import { add, clamp, FORWARD, length, normalize, rotate, scale, sub, type Vec3 } from '../core/math';
import { Pool } from '../core/pool';
import type { DamagePort, MagicPort } from '../core/ports';
import type { EnemyData, EnemyState, Pickup, ScoreState, Tuning, WitchState } from '../core/types';

export const MAX_PICKUPS = 24;
const DROPS = { small: 0, medium: 1, large: 2, fortress: 3 } as const;
/** They sink slowly and float above the sea. */
const SINK_MPS = 4;
const FLOAT_M = 40;
/** A supply drop comes down this far ahead, just out of reach. */
const SUPPLY_AHEAD_M = 220;

export const createPickupPool = (): Pool<Pickup> =>
  new Pool<Pickup>(MAX_PICKUPS, () => ({ active: false, order: 0, kind: 'hp', position: { x: 0, y: 0, z: 0 }, lifeSec: 0 }));

export interface Rewards {
  drop(enemy: EnemyState, data: EnemyData): void;
  /** A parachuted crate or two, a short flight ahead. */
  supply(count: number): void;
  step(dt: number): void;
}

export interface RewardContext {
  player: WitchState;
  arenaRadiusM: number;
  mpMax: number;
  pool: Pool<Pickup>;
  tuning: Tuning;
  bus: EventBus;
  damage: DamagePort;
  magic: MagicPort;
  score: ScoreState | null;
}

export function createRewards({ player, arenaRadiusM, mpMax, pool, tuning, bus, damage, magic, score }: RewardContext): Rewards {
  const k = tuning.pickup;
  const c = tuning.chainReward;
  let smallKills = 0;
  /** The longest part of the running chain that has been paid. */
  let paid = 0;

  /** Only where the flyer can go is a pickup within reach. */
  function reachable({ x, y, z }: Vec3): Vec3 {
    const k = Math.min(1, arenaRadiusM / Math.max(Math.hypot(x, z), 1e-6));
    return { x: x * k, y: clamp(y, tuning.arena.minAltitudeM, tuning.arena.maxAltitudeM), z: z * k };
  }

  function scatter(count: number, at: Vec3): void {
    for (let i = 0; i < count; i++) {
      const item = pool.acquire();
      // Whatever the flyer has less of comes first, then the two take turns.
      const first = player.hp / player.hpMax <= player.mp / mpMax ? 'hp' : 'mp';
      item.kind = i % 2 === 0 ? first : first === 'hp' ? 'mp' : 'hp';
      item.position = reachable(add(at, { x: (i - (count - 1) / 2) * 14, y: 0, z: 0 }));
      item.lifeSec = k.lifeSec;
    }
  }

  return {
    drop(enemy, data) {
      if (enemy.summoned && !enemy.optional) return;
      let count: number = enemy.optional ? DROPS.large : DROPS[data.sizeClass];
      if (data.sizeClass === 'small' && !enemy.optional && ++smallKills % k.smallKillsPerDrop === 0) count = 1;
      scatter(count, enemy.position);
    },

    supply: (count) => scatter(count, add(player.position, scale(rotate(player.orientation, FORWARD), SUPPLY_AHEAD_M))),

    step(dt) {
      for (const item of pool.items) {
        if (!item.active) continue;
        item.lifeSec -= dt;
        if (item.lifeSec <= 0) {
          pool.release(item);
          continue;
        }
        const to = sub(player.position, item.position);
        const away = length(to);
        if (player.hp > 0 && away <= k.magnetM) {
          if (away <= Math.max(k.collectM, k.magnetMps * dt)) {
            pool.release(item);
            const amount = k[item.kind];
            if (item.kind === 'hp') damage.heal(player.actorId, amount);
            else magic.grant(player.actorId, amount);
            bus.emit('pickup:collected', { kind: item.kind, amount });
            continue;
          }
          item.position = add(item.position, scale(normalize(to), k.magnetMps * dt));
        } else item.position.y = Math.max(Math.min(FLOAT_M, item.position.y), item.position.y - SINK_MPS * dt);
      }

      const chain = score?.chain ?? 0;
      if (chain < paid) paid = chain === 0 ? 0 : paid;
      while (chain >= paid + c.every) {
        paid += c.every;
        const big = paid % c.bigEvery === 0;
        magic.grant(player.actorId, c.mp);
        if (big) {
          damage.heal(player.actorId, c.hp);
          // A running effect has no cooldown yet; the cut waits for its end.
          if (player.abilityActiveTimer > 0) player.abilityCooldownCutSec += c.cooldownCutSec;
          else player.abilityCooldown = Math.max(0, player.abilityCooldown - c.cooldownCutSec);
        }
        bus.emit('score:chainReward', { chain: paid, mp: c.mp, hp: big ? c.hp : 0 });
      }
    },
  };
}
