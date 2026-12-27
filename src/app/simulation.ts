/** WorldState and the fixed step, in the order of 01 §1.5 (modules of later phases are absent). */
import { createAbilities } from '../ability/ability';
import { dashGuardMul, stepDash } from '../stats/dash';
import { stepLock } from '../combat/lock';
import { stepMelee } from '../combat/melee';
import { stepUltimate } from '../combat/ultimate';
import { createDamagePort } from '../combat/damage';
import { createConvoy, createMission, type Mission } from '../mission/mission';
import { createScore, createScoreState } from '../mission/score';
import { createProjectilePool, stepProjectiles, type ProjectilePool, type Target } from '../combat/projectiles';
import {
  ammoCost,
  createTrigger,
  createWeaponState,
  resupply,
  stepWeapons,
  type CombatContext,
  type Trigger,
  type WeaponSetup,
} from '../combat/weapons';
import type { EventBus } from '../core/eventBus';
import type { Pool } from '../core/pool';
import { quatIdentity, v3, type Quat, type Vec3 } from '../core/math';
import type { DamagePort,  EnemyPort, MagicPort, ModifierPort } from '../core/ports';
import { createRng, type RngState } from '../core/rng';
import {
  emptyInput,
  type Blast,
  type Pickup,
  type Wingman,
  type AmmoType,
  type Difficulty,
  type ScoreState,
  type EnemyBolt,
  type EnemyState,
  type ConvoyShip,
  type InputSnapshot,
  type MissionData,
  type MissionState,
  type RadarData,
  type Selection,
  type Slot,
  type WitchState,
} from '../core/types';
import type { Registry } from '../data/registry';
import { stepEnemyAi } from '../enemy/ai';
import { resolveEnemyHits } from '../enemy/attacks';
import { createBlastPool, stepTactics } from '../enemy/tactics';
import { createWingmen, stepWingmen } from '../combat/wingmen';
import { createPickupPool, createRewards } from '../mission/pickups';
import { createBoltPool, createEnemyPort, spawnEnemy, updateEnemyParts, type EnemyContext } from '../enemy/enemies';
import { beginEvade, stepFlight } from '../flight/flight';
import { updateLook, type LookState } from '../flight/look';
import { createMagic } from '../magic/magic';
import { deriveLoadout } from '../hangar/rules';
import { upgradeMods } from '../stats/formulas';
import { ARENA_RADIUS_M, createTargets, RANDOM_SEED, SPAWN_POSITION } from './sandbox';

export interface WorldState {
  tick: number;
  simTime: number;
  rng: RngState;
  player: WitchState;
  look: LookState;
  /** Previous step, for render interpolation. */
  previous: { position: Vec3; orientation: Quat; look: Quat };
  targets: Target[];
  projectiles: ProjectilePool;
  enemies: EnemyState[];
  bolts: Pool<EnemyBolt>;
  /** Marked spots about to go off. */
  blasts: Pool<Blast>;
  pickups: Pool<Pickup>;
  wingmen: Wingman[];
  triggers: Record<Slot, Trigger>;
  /** Time scale of this step, for effects drawn outside the simulation. */
  timeScale: number;
  convoy: ConvoyShip[];
  /** null in the test scene. */
  mission: MissionState | null;
  /** null in the test scene. */
  score: ScoreState | null;
}

export interface Spawn {
  enemyId: string;
  position: Vec3;
}

export interface SimulationOptions {
  /** Replaces the magic module, for tests that isolate flight or weapons. */
  magic?: MagicPort;
  /** Test scene enemies. With enemies present the practice targets are removed. */
  spawns?: readonly Spawn[];
  /** Test scene: seconds until the spawns return after all are destroyed. */
  respawnSec?: number;
  seed?: number;
  /** A campaign sortie: waves, objective and arena come from the mission. */
  mission?: MissionData;
  /** Fixed for the whole sortie; missions only. */
  difficulty?: Difficulty;
  /** Character ids of the companions, at most three; none by default. */
  wingmen?: readonly string[];
}

export interface Simulation {
  world: WorldState;
  /** Does nothing once the mission has ended. */
  step(input: InputSnapshot): void;
  /** Ends the mission at once (development builds and tests). */
  finish(success: boolean): void;
  /** For tests that need to damage enemies without aiming. */
  enemies: EnemyPort;
  /** The path enemy attacks take to the caster; exposed for tests. */
  damage: DamagePort;
}

const passiveSense = (radar: RadarData, searchMul = 1) => ({ rangeM: radar.senseRangeM * searchMul, count: radar.senseCount, leadSec: 0 });

export function createSimulation(
  registry: Registry,
  selection: Selection,
  bus: EventBus,
  { magic: magicOverride, spawns = [], respawnSec, seed = RANDOM_SEED, mission: missionData, difficulty = 'normal', wingmen = [] }: SimulationOptions = {},
): Simulation {
  const { tuning } = registry;
  const { loadout } = selection;
  const character = registry.character(selection.characterId);
  const striker = registry.striker(loadout.strikerId);
  const main = registry.weapon(loadout.mainWeaponId);
  const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;
  const derived = deriveLoadout(registry, selection);
  let boosted: typeof derived | null = null;
  const boostedDerived = (bonus: number) =>
    (boosted ??= deriveLoadout(
      {
        ...registry,
        character: (id: string) => {
          const c = registry.character(id);
          return { ...c, strengthOffset: Math.min(1, c.strengthOffset + bonus) };
        },
        striker: (id: string) => registry.striker(id),
        weapon: (id: string) => registry.weapon(id),
      },
      selection,
    ));
  const levels = selection.levels ?? { striker: {}, main: {}, secondary: {} };
  const { ammo } = selection;

  const setup = (weapon: typeof main | null, weaponLevels: Record<string, number>, allowed?: readonly AmmoType[]): WeaponSetup | null => {
    if (!weapon) return null;
    // Locked ammunition is not offered to the weapon at all.
    const data =
      weapon.ranged && allowed
        ? { ...weapon, ranged: { ...weapon.ranged, ammoTypes: weapon.ranged.ammoTypes.filter((a) => allowed.includes(a)) } }
        : weapon;
    return { data, mods: upgradeMods(registry.upgrades, weaponLevels, 'weapon', weapon.kind) };
  };
  const setups = {
    main: setup(main, levels.main, ammo?.mainAllowed),
    secondary: setup(secondary, levels.secondary, ammo?.secondaryAllowed),
  };

  const player: WitchState = {
    actorId: 'player',
    kind: 'witch',
    faction: 'ally',
    defId: character.id,
    position: missionData ? v3(...missionData.playerSpawnM) : { ...SPAWN_POSITION },
    orientation: quatIdentity(),
    velocity: v3(),
    hp: character.hpMax,
    hpMax: character.hpMax,
    flightState: 'CRUISE',
    flightTimer: 0,
    evadeCooldown: 0,
    mp: character.mpMax,
    regenDelay: 0,
    exhausted: false,
    shieldState: 'DOWN',
    shieldTimer: 0,
    shieldLock: 0,
    abilityActiveTimer: 0,
    abilityCooldown: 0,
    abilityCooldownCutSec: 0,
    dash: null,
    recoilPitchDeg: 0,
    recoilYawDeg: 0,
    lockTargetId: null,
    chillSec: 0,
    chillMul: 1,
    lunge: null,
    evadeRewarded: false,
    ultimate:
      selection.ultimate && secondary?.ultimate
        ? { usesLeft: secondary.ultimate.usesPerSortie, chargeSec: 0, cooldownSec: 0 }
        : null,
    sense: striker.radar ? passiveSense(striker.radar, derived.searchMul) : null,
    baseSense: striker.radar ? passiveSense(striker.radar, derived.searchMul) : null,
    sniperMode: false,
    jetHeat: 0,
    jetFaultSec: 0,
    aimAssistActive: false,
    weapons: {
      main: createWeaponState(setups.main!, loadout.dualWield, ammo?.main),
      secondary: setups.secondary ? createWeaponState(setups.secondary, false, ammo?.secondary ?? 'ball') : null,
    },
    derived,
  };

  const world: WorldState = {
    tick: 0,
    simTime: 0,
    rng: createRng(seed),
    player,
    look: { orientation: quatIdentity(), idleSec: 0 },
    previous: { position: player.position, orientation: player.orientation, look: quatIdentity() },
    targets: missionData || spawns.length > 0 ? [] : createTargets(),
    convoy: missionData ? createConvoy(missionData) : [],
    mission: null,
    score: missionData ? createScoreState() : null,
    projectiles: createProjectilePool(),
    enemies: [],
    bolts: createBoltPool(),
    blasts: createBlastPool(),
    pickups: createPickupPool(),
    wingmen: createWingmen(wingmen, player),
    triggers: { main: createTrigger(), secondary: createTrigger() },
    timeScale: 1,
  };

  // Ability modifiers feed magic, so magic reads them through a forwarder.
  let abilities: ReturnType<typeof createAbilities> | null = null;
  const modifiers: ModifierPort = {
    shieldStrengthMul: () => abilities?.modifiers.shieldStrengthMul() ?? 1,
    spreadMul: () => abilities?.modifiers.spreadMul() ?? 1,
    apMul: () => abilities?.modifiers.apMul() ?? 1,
    worldTimeScale: () => abilities?.modifiers.worldTimeScale() ?? 1,
    weaponTimeScale: () => abilities?.modifiers.weaponTimeScale() ?? 1,
    fireRateMul: () => abilities?.modifiers.fireRateMul() ?? 1,
    strengthBonus: () => abilities?.modifiers.strengthBonus() ?? 0,
    speedMul: () => abilities?.modifiers.speedMul() ?? 1,
    accelMul: () => abilities?.modifiers.accelMul() ?? 1,
    damageTakenMul: () => abilities?.modifiers.damageTakenMul() ?? 1,
    aimAssistMul: () => abilities?.modifiers.aimAssistMul() ?? 1,
  };
  const ownMagic = createMagic(player, character, tuning, bus, modifiers);
  const magic = magicOverride ?? ownMagic;
  const score = world.score ? createScore(world.score, tuning, bus) : undefined;
  const level = tuning.difficulty[missionData ? difficulty : 'normal'];
  const rawDamage = createDamagePort(player, magic, tuning, bus, world.convoy, character.shieldCoverM, score);
  const damage: DamagePort = {
    ...rawDamage,
    slow(targetId, thrustMul, sec) {
      // A fully dodged attack leaves no after-effect either.
      if (targetId !== player.actorId || modifiers.damageTakenMul() > 0) rawDamage.slow(targetId, thrustMul, sec);
    },
    applyToActor(targetId, amount, source) {
      // Foresight dodges attacks aimed at the caster; the sea cannot be foreseen away.
      const mul = targetId === player.actorId && source.sourceId !== 'sea' ? modifiers.damageTakenMul() : 1;
      const guard = targetId === player.actorId && !source.ambient ? dashGuardMul(player, source.toSource) : 1;
      if (mul * guard > 0) rawDamage.applyToActor(targetId, amount * mul * guard, source);
    },
  };
  const arenaRadiusM = missionData?.arenaRadiusM ?? ARENA_RADIUS_M;
  const rewards = createRewards({ player, arenaRadiusM, mpMax: character.mpMax, pool: world.pickups, tuning, bus, damage, magic, score: world.score });
  const enemyContext: EnemyContext = {
    tuning,
    bus,
    rng: world.rng,
    enemyData: registry.enemy,
    attackData: registry.enemyAttack,
    list: world.enemies,
    bolts: world.bolts,
    hpMul: (missionData?.enemyHpMul ?? 1) * level.hpMul,
    damageMul: (missionData?.enemyDamageMul ?? 1) * level.damageMul,
    shipDamageMul: missionData?.enemyDamageMul ?? 1,
    speedMul: missionData?.enemySpeedMul ?? 1,
    fireRateMul: missionData?.enemyFireRateMul ?? 1,
    boltSpeedMul: missionData?.enemyBoltSpeedMul ?? 1,
    telegraphMul: level.telegraphMul,
    attackTokens: tuning.ai.attackTokenCount + level.attackTokens - tuning.difficulty.normal.attackTokens,
    score,
    ids: { actor: 0, attack: 0 },
    convoy: world.convoy,
    destroyed: [],
    blasts: world.blasts,
    detonations: [],
    onKill: (enemy, data) => rewards.drop(enemy, data),
  };
  const enemyPort = createEnemyPort(enemyContext);
  const spawnAll = () => {
    for (const s of spawns) {
      spawnEnemy(enemyContext, s.enemyId, s.position, { x: -s.position.x || 0, y: 0, z: -s.position.z || 1 });
    }
  };
  spawnAll();
  let respawnTimer = 0;

  abilities = createAbilities({ character, mainWeapon: main, magic, damage, enemies: enemyPort, bus, tuning, convoy: world.convoy });

  const combat: CombatContext = {
    enemies: enemyPort,
    magic,
    modifiers,
    ammo: registry.ammo,
    tuning,
    bus,
    rng: world.rng,
    projectiles: world.projectiles,
    targets: world.targets,
    setups,
    triggers: world.triggers,
    gripLimitKg: character.gripLimitKg,
    strengthOffset: character.strengthOffset,
  };
  const guns = new Map(wingmen.map((id) => [id, registry.weapon(registry.character(id).defaultLoadout.mainWeaponId).ranged!]));
  const wing = {
    tuning, enemies: enemyPort, projectiles: world.projectiles, registry,
    rng: createRng(seed ^ 0x5a17),
    gun: (id: string) => guns.get(id)!,
  };
  const lockRangeMul = (striker.radar?.lockRangeMul ?? 1) * (derived.searchMul ?? 1);
  const boostMpPerSec = striker.boostMpPerSec * upgradeMods(registry.upgrades, levels.striker, 'striker').mul('boostMpPerSec');
  const flight = {
    speedMul: modifiers.speedMul,
    accelMul: modifiers.accelMul,
    jetEngine: striker.jetEngine,
    lowSpeed: striker.lowSpeed,
    rng: world.rng,
    tuning,
    magic,
    damage,
    bus,
    boostMpPerSec,
    arenaRadiusM,
  };
  let mission: Mission | null = null;
  if (missionData) {
    mission = createMission({
      mission: missionData,
      tuning,
      bus,
      enemies: enemyPort,
      damage,
      convoy: world.convoy,
      rewardsOf: (id) => registry.enemy(id).rewards,
      ammoCost: () => ammoCost(player, setups, registry.tuning.combat.infiniteReserve),
      score: { state: world.score!, player },
      difficulty,
      supply: (count) => rewards.supply(count),
    });
    world.mission = mission.state;
    // The only event that changes the simulation (01 §1.6); it takes effect on the next step.
    bus.on('mission:resupplied', () => resupply(player, setups));
  }
  const dt = 1 / tuning.sim.fixedHz;

  return {
    world,
    enemies: enemyPort,
    damage,
    finish(success) {
      mission?.finish(success);
      bus.flush();
    },
    step(input) {
      if (mission?.state.result) return;
      world.previous = { position: player.position, orientation: player.orientation, look: world.look.orientation };
      world.tick += 1;
      world.simTime = world.tick * dt;
      bus.simTime = world.simTime;
      const canSniper =
        player.exhausted === false &&
        player.hp > 0 &&
        input.aim &&
        (player.flightState === 'CRUISE' || player.flightState === 'BRAKE') &&
        main.tags.includes('precision');
      player.sniperMode = canSniper;
      const lookDelta = canSniper ? { x: input.lookDelta.x * 0.35, y: input.lookDelta.y * 0.35 } : input.lookDelta;
      updateLook(world.look, lookDelta, dt);
      // Without control, every action counts as released (01 §1.5).
      // The ability press stays, so a cast without control is refused out loud and costs nothing.
      const acting =
        player.exhausted || player.hp <= 0
          ? { ...emptyInput(), lookDelta, abilityPressed: input.abilityPressed }
          : { ...input, lookDelta };
      if (canSniper && player.lockTargetId === null) {
        const targets = enemyPort.targets();
        const view = { x: 0, y: 0, z: -1 };
        const q = world.look.orientation;
        const vx = 2 * (q.x * q.z + q.w * q.y) * view.z;
        const vy = 2 * (q.y * q.z - q.w * q.x) * view.z;
        const vz = (1 - 2 * (q.x * q.x + q.y * q.y)) * view.z;
        let bestId: string | null = null;
        let bestCos = Math.cos((20 * Math.PI) / 180);
        for (const tgt of targets) {
          const dx = tgt.position.x - player.position.x;
          const dy = tgt.position.y - player.position.y;
          const dz = tgt.position.z - player.position.z;
          const dist = Math.hypot(dx, dy, dz);
          if (dist < 1e-6 || dist > tuning.camera.lockRangeM * lockRangeMul) continue;
          const cos = (dx * vx + dy * vy + dz * vz) / dist;
          if (cos > bestCos) {
            bestCos = cos;
            bestId = tgt.actorId;
          }
        }
        if (bestId) player.lockTargetId = bestId;
      }
      // Bullet time (02 §2.8): the world and the weapons run slower; view, MP and abilities do not.
      world.timeScale = modifiers.worldTimeScale();
      const worldDt = dt * world.timeScale;
      const weaponDt = dt * modifiers.weaponTimeScale();
      mission?.stepSpawns(worldDt);
      stepEnemyAi(enemyContext, player, worldDt);
      // Strength magic (02 §2.8) changes recoil, weight penalty and handling while it runs.
      const strengthBonus = modifiers.strengthBonus();
      player.derived = strengthBonus > 0 ? boostedDerived(strengthBonus) : derived;
      combat.strengthOffset = Math.min(1, character.strengthOffset + strengthBonus);
      beginEvade(player, world.look.orientation, acting, flight, worldDt);
      abilities!.update(player, acting, dt, world.look.orientation);
      stepDash(player, { enemies: enemyPort, tuning }, worldDt);
      if (!magicOverride) ownMagic.update(acting, dt);
      stepFlight(player, world.look.orientation, acting, flight, dt, worldDt);
      stepLock(player, world.look.orientation, acting, enemyPort, tuning, lockRangeMul);
      stepWeapons(player, world.look.orientation, acting, combat, weaponDt);
      const charging = !!secondary?.ultimate && stepUltimate(player, world.look.orientation, acting, { bus, enemies: enemyPort, weapon: secondary }, weaponDt);
      if (secondary?.melee && !charging && !player.dash) stepMelee(player, acting, { tuning, bus, magic, enemies: enemyPort, weapon: secondary }, weaponDt);
      stepWingmen(world.wingmen, player, wing, worldDt);
      stepProjectiles(world.projectiles, world.targets, tuning, bus, player.actorId, world.simTime, worldDt, enemyPort);
      resolveEnemyHits(enemyContext, player, damage, character.shieldHalfAngleDeg, worldDt);
      stepTactics(enemyContext, player, enemyPort, damage, worldDt);
      updateEnemyParts(enemyContext, worldDt);
      abilities!.sync(player);
      score?.step(worldDt);
      rewards.step(worldDt);
      mission?.stepObjective(player, worldDt);
      for (let i = world.enemies.length - 1; i >= 0; i--) if (!world.enemies[i]!.alive) world.enemies.splice(i, 1);
      if (respawnSec !== undefined && spawns.length > 0 && world.enemies.length === 0) {
        respawnTimer += worldDt;
        if (respawnTimer >= respawnSec) {
          respawnTimer = 0;
          spawnAll();
        }
      }
      // Outside a mission nobody collects the kill list.
      if (!mission) enemyContext.destroyed.length = 0;
      bus.flush();
    },
  };
}
