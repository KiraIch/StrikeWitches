/** Waves, convoy, resupply zone, miasma, victory and settlement of one mission (04 §4.5, §4.6). */
import type { EventBus } from '../core/eventBus';
import { formationPoints } from '../core/formation';
import { add, FORWARD, length, normalize, quatLookAt, rotate, scale, sub, v3 } from '../core/math';
import type { DamagePort, EnemyPort } from '../core/ports';
import { createEventStates, createMissionEvents } from './events';
import { ratePerformance } from './score';
import type {
  Difficulty,
  ScoreState,
  ConvoyShip,
  Cost,
  MissionData,
  MissionEndReason,
  MissionResult,
  MissionState,
  Rank,
  RivalState,
  Tuning,
  WitchState,
} from '../core/types';

/** The resupply cylinder reaches this far above and below its centre. */
const ZONE_HALF_HEIGHT_M = 150;
/** Ships stop here, as a share of the arena radius. */
const CONVOY_STOP_RATIO = 0.9;
const EPS = 1e-9;

export { formationPoints };

export function createConvoy(mission: MissionData): ConvoyShip[] {
  const c = mission.convoy;
  if (!c) return [];
  const [x, y, z] = c.centerM;
  return formationPoints('line', c.count, v3(x, y, z), c.spacingM).map((position, i) => ({
    actorId: `ship_${i}`,
    kind: 'convoy',
    faction: 'ally',
    defId: c.visualId,
    position,
    orientation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: v3(0, 0, -c.speedMps),
    hp: c.hpEach,
    hpMax: c.hpEach,
    alive: true,
  }));
}

export function createRival(mission: MissionData): RivalState | null {
  const r = mission.objective.rival;
  const first = mission.objective.checkpoints?.[0];
  if (!r || !first) return null;
  const [sx, sy, sz] = mission.playerSpawnM;
  const [ox, oy, oz] = r.spawnOffsetM ?? [45, 0, 0];
  const position = v3(sx + ox, sy + oy, sz + oz);
  const toFirst = sub(v3(...first.centerM), position);
  const dir = length(toFirst) > EPS ? normalize(toFirst) : FORWARD;
  return {
    characterId: r.characterId,
    strikerId: r.strikerId,
    position,
    previous: position,
    orientation: quatLookAt(dir),
    velocity: scale(dir, r.cruiseSpeedMps),
    checkpointIndex: 0,
    phase: 'burst',
    phaseTimer: r.burstSec,
    finished: false,
  };
}

/** S, A, B within the limits, otherwise C; a lost ship caps the rank at A (04 §4.6). */
export function rankFor(timeSec: number, limits: MissionData['rankTimeSec'], lostShip: boolean): Rank {
  const rank: Rank = timeSec <= limits.s ? 'S' : timeSec <= limits.a ? 'A' : timeSec <= limits.b ? 'B' : 'C';
  return lostShip && rank === 'S' ? 'A' : rank;
}

/** supply_gain and salvage_gain of 04 §4.6. */
export function missionGain(tuning: Tuning, clearReward: Cost, kills: Cost, rank: Rank | null, supplyMul = 1): Cost {
  const e = tuning.economy;
  if (rank === null) return { supplyPoints: Math.floor(kills.supplyPoints * e.failKillRewardMul + EPS), coreSalvage: 0 };
  const mul = { S: e.rankMulS, A: e.rankMulA, B: e.rankMulB, C: e.rankMulC }[rank];
  return {
    supplyPoints: Math.floor((clearReward.supplyPoints + kills.supplyPoints) * mul * supplyMul + EPS),
    coreSalvage: clearReward.coreSalvage + kills.coreSalvage,
  };
}

/** A living flyer within the upright cylinder of a resupply zone or recon point. */
function insideCylinder(player: WitchState, zone: { centerM: [number, number, number]; radiusM: number }): boolean {
  const [x, y, z] = zone.centerM;
  return (
    player.hp > 0 &&
    Math.hypot(player.position.x - x, player.position.z - z) <= zone.radiusM &&
    Math.abs(player.position.y - y) <= ZONE_HALF_HEIGHT_M
  );
}

export interface MissionContext {
  mission: MissionData;
  tuning: Tuning;
  bus: EventBus;
  enemies: EnemyPort;
  damage: DamagePort;
  convoy: ConvoyShip[];
  rewardsOf(enemyId: string): Cost;
  ammoCost(): number;
  /** Performance rank (09 A5); without it the rank is the time tier alone. */
  score?: { state: ScoreState; player: Pick<WitchState, 'hp' | 'hpMax'> };
  difficulty?: Difficulty;
  /** Drops pickups for the flyer; absent in isolated tests. */
  supply?(count: number): void;
}

export interface Mission {
  state: MissionState;
  /** Step 2 of 01 §1.5: convoy movement and due waves. */
  stepSpawns(dt: number): void;
  /** Step 9: rewards, miasma, resupply, objective and time limit. */
  stepObjective(player: WitchState, dt: number): void;
  /** Ends the mission at once (development builds and tests). */
  finish(success: boolean): void;
}

export function createMission(ctx: MissionContext): Mission {
  const { mission, bus, enemies } = ctx;
  const state: MissionState = {
    missionId: mission.id,
    timeSec: 0,
    nextWave: 0,
    clearedSec: -1,
    waveActorIds: [],
    killRewards: { supplyPoints: 0, coreSalvage: 0 },
    dwellSec: 0,
    usesLeft: mission.resupplyZone.uses,
    reconIndex: 0,
    reconSec: 0,
    huntKills: 0,
    ...(mission.objective.type === 'race' ? { raceIndex: 0, rival: createRival(mission) } : {}),
    ...(mission.bounty ? { bounty: { state: 'waiting' as const, actorId: null, timeLeft: mission.bounty.windowSec } } : {}),
    result: null,
  };
  const eventStates = createEventStates(mission);
  if (eventStates) state.events = eventStates;
  const events = createMissionEvents({ mission, state, tuning: ctx.tuning, bus, enemies, supply: (n) => ctx.supply?.(n) });
  /** One resupply per visit: the player has to leave before the zone works again [設計假設]. */
  let served = false;
  let started = false;
  const [sx, sy, sz] = mission.playerSpawnM;
  const spawnPoint = v3(sx, sy, sz);
  const survivors = () => ctx.convoy.filter((s) => s.alive).length;

  function spawnWave(): void {
    const wave = mission.waves[state.nextWave]!;
    state.waveActorIds = wave.spawns.flatMap((spawn) => {
      const [x, y, z] = spawn.centerM;
      return formationPoints(spawn.formation, spawn.count, v3(x, y, z), spawn.spacingM).map((at) =>
        enemies.spawn(spawn.enemyId, at, sub(spawnPoint, at)),
      );
    });
    state.nextWave += 1;
    state.clearedSec = -1;
    bus.emit('mission:waveSpawned', { missionId: mission.id, waveId: wave.id });
  }

  function spawnEndlessWave(): void {
    const templateIdx = state.nextWave % mission.waves.length;
    const wave = mission.waves[templateIdx]!;
    const waveNum = state.nextWave + 1;
    const extraCount = Math.floor(waveNum / 3);
    const spawned = wave.spawns.flatMap((spawn) => {
      const [x, y, z] = spawn.centerM;
      const count = Math.min(12, spawn.count + extraCount);
      return formationPoints(spawn.formation, count, v3(x, y, z), spawn.spacingM).map((at) =>
        enemies.spawn(spawn.enemyId, at, sub(spawnPoint, at)),
      );
    });
    if (waveNum % 3 === 0) {
      const heavyTemplate = mission.waves[mission.waves.length - 1]!.spawns[0]!;
      const [hx, hy, hz] = heavyTemplate.centerM;
      spawned.push(enemies.spawn(heavyTemplate.enemyId, v3(hx, hy, hz), sub(spawnPoint, v3(hx, hy, hz))));
      state.usesLeft = Math.min(9, state.usesLeft + 1);
    }
    state.waveActorIds = spawned;
    state.nextWave += 1;
    state.clearedSec = -1;
    bus.emit('mission:waveSpawned', { missionId: mission.id, waveId: `endless_wave_${waveNum}` });
  }

  /** The side target comes with one wave, stays for a while and leaves without a penalty [設計假設]. */
  function bountyStep(dt: number): void {
    const { bounty } = mission;
    const at = state.bounty;
    if (!bounty || !at) return;
    if (at.state === 'waiting' && state.nextWave > bounty.afterWave) {
      const point = v3(...bounty.centerM);
      at.actorId = enemies.spawnOptional(bounty.enemyId, point, sub(spawnPoint, point));
      at.state = 'active';
    } else if (at.state === 'active') {
      at.timeLeft = Math.max(0, at.timeLeft - dt);
      if (at.timeLeft > 0) return;
      enemies.withdraw(at.actorId!);
      at.state = 'missed';
    } else return;
    bus.emit('mission:bounty', { state: at.state, enemyId: bounty.enemyId });
  }

  function end(success: boolean, reason: MissionEndReason): void {
    if (state.result) return;
    const isEndless = mission.objective.type === 'endless';
    const lost = ctx.convoy.some((s) => !s.alive);
    const rated = ctx.score
      ? ratePerformance(ctx.tuning, mission, ctx.score.state, { timeSec: state.timeSec, hp: ctx.score.player.hp, hpMax: ctx.score.player.hpMax, lostShip: lost })
      : null;
    const rank = !success ? null : rated ? rated.rank : rankFor(state.timeSec, mission.rankTimeSec, lost);
    const supplyMul = ctx.tuning.difficulty[ctx.difficulty ?? 'normal'].supplyMul;
    const gain = isEndless
      ? {
          supplyPoints: Math.floor(state.killRewards.supplyPoints * supplyMul + EPS),
          coreSalvage: state.killRewards.coreSalvage,
        }
      : missionGain(ctx.tuning, mission.clearReward, state.killRewards, rank, supplyMul);
    state.result = {
      missionId: mission.id,
      success,
      reason,
      timeSec: state.timeSec,
      rank,
      killRewards: { ...state.killRewards },
      gain,
      ...(rated ? { performance: rated.performance } : {}),
      difficulty: ctx.difficulty ?? 'normal',
      ammoCost: ctx.ammoCost(),
      convoySurvivors: mission.convoy ? survivors() : null,
      ...(isEndless ? { endlessWave: state.nextWave, endlessScore: ctx.score?.state.points ?? 0 } : {}),
    } satisfies MissionResult;
    bus.emit('mission:ended', state.result);
  }

  function resupplyStep(player: WitchState, dt: number): void {
    const zone = mission.resupplyZone;
    if (!insideCylinder(player, zone)) {
      served = false;
      state.dwellSec = 0;
      return;
    }
    if (served || state.usesLeft <= 0) return;
    state.dwellSec += dt;
    if (state.dwellSec < zone.dwellSec - EPS) return;
    state.dwellSec = 0;
    state.usesLeft -= 1;
    served = true;
    bus.emit('mission:resupplied', { actorId: player.actorId, usesLeft: state.usesLeft });
  }

  /** Scans the current point while the flyer stays inside it; leaving starts that stay over. */
  function reconStep(player: WitchState, dt: number): void {
    const point = mission.objective.reconPoints?.[state.reconIndex];
    if (!point) return;
    if (!insideCylinder(player, point)) {
      state.reconSec = 0;
      return;
    }
    state.reconSec += dt;
    if (state.reconSec < mission.objective.reconDwellSec! - EPS) return;
    state.reconSec = 0;
    state.reconIndex += 1;
  }

  /** Fly-through checkpoint race against a rival with prototype jet burst/fault cycles. */
  function raceStep(player: WitchState, dt: number): void {
    const checkpoints = mission.objective.checkpoints;
    const rivalData = mission.objective.rival;
    if (!checkpoints || !rivalData) return;
    const playerGate = checkpoints[state.raceIndex ?? 0];
    if (playerGate && player.hp > 0) {
      const dist = length(sub(player.position, v3(...playerGate.centerM)));
      if (dist <= playerGate.radiusM) state.raceIndex = (state.raceIndex ?? 0) + 1;
    }
    const rival = state.rival;
    if (!rival || rival.finished) return;
    rival.previous = rival.position;
    if (rivalData.faultSec > 0) {
      rival.phaseTimer -= dt;
      if (rival.phaseTimer <= EPS) {
        if (rival.phase === 'burst') {
          rival.phase = 'fault';
          rival.phaseTimer = rivalData.faultSec;
        } else {
          rival.phase = 'burst';
          rival.phaseTimer = rivalData.burstSec;
        }
      }
    }
    const speed =
      rivalData.faultSec <= 0
        ? rivalData.cruiseSpeedMps
        : rival.phase === 'burst'
          ? rivalData.boostSpeedMps
          : rivalData.faultSpeedMps;
    const gate = checkpoints[rival.checkpointIndex];
    if (!gate) {
      rival.finished = true;
      return;
    }
    const toGate = sub(v3(...gate.centerM), rival.position);
    const dist = length(toGate);
    const step = speed * dt;
    const dir = dist > EPS ? normalize(toGate) : FORWARD;
    rival.position = add(rival.position, scale(dir, step));
    rival.velocity = scale(dir, speed);
    rival.orientation = quatLookAt(dir);
    if (dist <= Math.max(rivalData.gateRadiusM, step)) {
      rival.checkpointIndex += 1;
      if (rival.checkpointIndex >= checkpoints.length) rival.finished = true;
    }
  }

  return {
    state,
    stepSpawns(dt) {
      if (state.result) return;
      if (!started) {
        started = true;
        bus.emit('mission:started', { missionId: mission.id });
      }
      state.timeSec += dt;
      const stop = mission.arenaRadiusM * CONVOY_STOP_RATIO;
      for (const ship of ctx.convoy) {
        if (!ship.alive) continue;
        const next = add(ship.position, v3(0, 0, ship.velocity.z * dt));
        if (length(v3(next.x, 0, next.z)) > stop && Math.abs(next.z) > Math.abs(ship.position.z)) continue;
        ship.position = next;
      }
      bountyStep(dt);
      events.step(dt);
      const wave = mission.waves[state.nextWave];
      if (!wave) {
        if (mission.objective.type === 'endless') {
          if (enemies.countAlive(state.waveActorIds) > 0) return;
          state.clearedSec = state.clearedSec < 0 ? 0 : state.clearedSec + dt;
          if (state.clearedSec >= 3 - EPS) spawnEndlessWave();
        }
        return;
      }
      if (wave.trigger === 'previous_wave_cleared') {
        if (enemies.countAlive(state.waveActorIds) > (wave.remainingAtMost ?? 0)) return;
        state.clearedSec = state.clearedSec < 0 ? 0 : state.clearedSec + dt;
        if (state.clearedSec >= wave.delaySec - EPS) spawnWave();
      } else if (state.timeSec >= wave.delaySec - EPS) spawnWave();
    },

    stepObjective(player, dt) {
      if (state.result) return;
      const { type, targetEnemyId } = mission.objective;
      let coreTaken = false;
      for (const kill of enemies.takeDestroyed()) {
        if (state.bounty?.state === 'active' && kill.actorId === state.bounty.actorId) {
          const { reward, enemyId } = mission.bounty!;
          state.bounty.state = 'won';
          state.killRewards.supplyPoints += reward.supplyPoints;
          state.killRewards.coreSalvage += reward.coreSalvage;
          bus.emit('mission:bounty', { state: 'won', enemyId });
        }
        events.destroyed(kill.actorId);
        if (kill.summoned) continue;
        const reward = ctx.rewardsOf(kill.enemyId);
        state.killRewards.supplyPoints += reward.supplyPoints;
        state.killRewards.coreSalvage += reward.coreSalvage;
        if (type === 'destroy_core' && kill.enemyId === targetEnemyId) coreTaken = true;
        if (type === 'hunt' && kill.enemyId === targetEnemyId) state.huntKills += 1;
      }
      // Miasma surrounds the flyer, so a raised shield takes it whichever way she faces [設計假設].
      for (const zone of mission.miasmaZones) {
        const [x, y, z] = zone.centerM;
        if (length(sub(player.position, v3(x, y, z))) > zone.radiusM) continue;
        ctx.damage.applyToActor(player.actorId, zone.damagePerSec * dt, {
          sourceId: 'miasma',
          ambient: true,
          toSource: rotate(player.orientation, FORWARD),
        });
      }
      resupplyStep(player, dt);
      if (type === 'recon') reconStep(player, dt);
      if (type === 'race') raceStep(player, dt);

      if (type === 'endless') {
        if (state.nextWave > 0 && state.nextWave % 3 === 0 && enemies.countAlive(state.waveActorIds) === 0 && state.clearedSec === 0) {
          ctx.damage.heal(player.actorId, 20);
        }
        if (player.hp <= 0) end(false, 'defeated');
        return;
      }
      const cleared = state.nextWave === mission.waves.length && enemies.aliveCount() === 0;
      const minShips = mission.convoy?.minSurvivors ?? 0;
      // Victory wins a tie within one step.
      const won =
        type === 'destroy_core'
          ? coreTaken
          : type === 'survive'
            ? player.hp > 0 && state.timeSec >= mission.objective.surviveSec! - EPS
            : type === 'recon'
              ? player.hp > 0 && state.reconIndex >= mission.objective.reconPoints!.length
              : type === 'race'
                ? player.hp > 0 && (state.raceIndex ?? 0) >= mission.objective.checkpoints!.length
                : type === 'hunt'
                  ? state.huntKills >= mission.objective.targetCount!
                  : cleared && survivors() >= minShips;
      if (won) return end(true, 'cleared');
      if (player.hp <= 0) end(false, 'defeated');
      else if (type === 'race' && state.rival?.finished) end(false, 'rival_won');
      else if (survivors() < minShips) end(false, 'convoy_lost');
      else if (mission.timeLimitSec !== undefined && state.timeSec > mission.timeLimitSec + EPS) end(false, 'time_limit');
    },

    finish: (success) => end(success, success ? 'cleared' : 'defeated'),
  };
}
