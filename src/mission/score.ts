/** Chain, points and the performance rank of a sortie (09 A5). Times are world time. */
import type { EventBus } from '../core/eventBus';
import type { ScorePort } from '../core/ports';
import type { BonusObjective, MissionData, Performance, Rank, ScoreState, Tuning } from '../core/types';

const EPS = 1e-9;

export const createScoreState = (): ScoreState => ({
  chain: 0,
  chainTimer: 0,
  maxChain: 0,
  points: 0,
  damageTaken: 0,
  kills: 0,
  killedThreat: 0,
  spawnedThreat: 0,
  perfectEvades: 0,
  lossCooldown: 0,
});

export const chainMul = (tuning: Tuning, chain: number): number =>
  1 + Math.min(chain, tuning.score.chainMulCap) * tuning.score.chainMulStep;

export interface Score extends ScorePort {
  step(dt: number): void;
}

export function createScore(state: ScoreState, tuning: Tuning, bus: EventBus): Score {
  const k = tuning.score;
  const changed = (reason: 'gain' | 'hit_taken' | 'timeout') =>
    bus.emit('score:chainChanged', { chain: state.chain, mul: chainMul(tuning, state.chain), reason });
  const gain = (points: number) => {
    state.chain += 1;
    state.maxChain = Math.max(state.maxChain, state.chain);
    state.chainTimer = k.chainWindowSec;
    state.points += Math.round(points * chainMul(tuning, state.chain));
    changed('gain');
  };
  return {
    hit() {
      if (state.chain > 0) state.chainTimer = Math.max(state.chainTimer, k.hitKeepSec);
    },
    plateBroken: () => gain(k.platePoints),
    spawned(threat) {
      state.spawnedThreat += threat;
    },
    killed(threat) {
      state.kills += 1;
      state.killedThreat += threat;
      gain(threat * k.killPointsPerThreat);
    },
    assisted(threat) {
      state.kills += 1;
      state.killedThreat += threat;
    },
    perfectEvade() {
      state.perfectEvades += 1;
      gain(k.evadePoints);
    },
    damaged(amount) {
      state.damageTaken += amount;
      if (state.lossCooldown > EPS) return;
      state.lossCooldown = k.lossCooldownSec;
      if (state.chain === 0) return;
      state.chain = Math.floor(state.chain / 2);
      if (state.chain === 0) state.chainTimer = 0;
      changed('hit_taken');
    },
    step(dt) {
      state.lossCooldown = Math.max(0, state.lossCooldown - dt);
      if (state.chain === 0) return;
      state.chainTimer -= dt;
      if (state.chainTimer > EPS) return;
      state.chain = 0;
      state.chainTimer = 0;
      changed('timeout');
    },
  };
}

export interface Outcome {
  timeSec: number;
  hp: number;
  hpMax: number;
  lostShip: boolean;
}

export function bonusMet(bonus: BonusObjective, score: ScoreState, o: Outcome): boolean {
  switch (bonus.type) {
    case 'time_under':
      return o.timeSec <= bonus.value + EPS;
    case 'hp_above':
      return o.hpMax > 0 && o.hp / o.hpMax >= bonus.value - EPS;
    case 'chain_at_least':
      return score.maxChain >= bonus.value;
    case 'convoy_intact':
      return !o.lostShip;
    case 'perfect_evades':
      return score.perfectEvades >= bonus.value;
  }
}

export function gradeOf(tuning: Tuning, total: number, lostShip: boolean): Rank {
  const k = tuning.score;
  const rank: Rank = total >= k.gradeS - EPS ? 'S' : total >= k.gradeA - EPS ? 'A' : total >= k.gradeB - EPS ? 'B' : 'C';
  return lostShip && rank === 'S' ? 'A' : rank;
}

export function ratePerformance(
  tuning: Tuning,
  mission: MissionData,
  score: ScoreState,
  o: Outcome,
): { rank: Rank; performance: Performance } {
  const k = tuning.score;
  const { s, a, b } = mission.rankTimeSec;
  const time =
    mission.objective.type === 'survive'
      ? k.timeS * Math.min(1, score.killedThreat / Math.max(1, score.spawnedThreat))
      : o.timeSec <= s ? k.timeS : o.timeSec <= a ? k.timeA : o.timeSec <= b ? k.timeB : k.timeC;
  const chain =
    mission.objective.type === 'race'
      ? k.chainMax
      : k.chainMax * Math.min(1, score.maxChain / Math.max(1, mission.chainPar ?? 8));
  const survival = o.hpMax > 0 ? k.survivalMax * (1 - Math.min(1, score.damageTaken / o.hpMax)) : 0;
  const bonusResults = (mission.bonusObjectives ?? []).map((x) => bonusMet(x, score, o));
  const bonus = bonusResults.length > 0 ? (k.bonusMax * bonusResults.filter(Boolean).length) / bonusResults.length : k.bonusMax;
  const total = time + chain + survival + bonus;
  return {
    rank: gradeOf(tuning, total, o.lostShip),
    performance: { time, chain, survival, bonus, total, points: score.points, maxChain: score.maxChain, bonusResults },
  };
}
