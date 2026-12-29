/** Character side stories (03 §3.7): restrictions on every way into a sortie, and Shirley's run flown by a plain pilot. */
import { describe, expect, it } from 'vitest';
import { selectionFromQuery, sortieErrors } from '../../src/app/loadout';
import { createSimulation } from '../../src/app/simulation';
import { leadPoint } from '../../src/combat/lock';
import { EventBus } from '../../src/core/eventBus';
import { angleBetweenDeg, FORWARD, length, normalize, quatFromAxisAngle, quatLookAt, RIGHT, rotate, sub, UP, v3, type Vec3 } from '../../src/core/math';
import { emptyInput, type MissionData, type SaveData, type Selection } from '../../src/core/types';
import { rawData, saveSchema } from '../../src/data/bundled';
import { crossCheck } from '../../src/data/crossCheck';
import type { RawData } from '../../src/data/schemaCheck';
import { Hangar } from '../../src/hangar/hangar';
import { joinedIds } from '../../src/hangar/roster';
import { loadoutErrors, trainingOf } from '../../src/hangar/rules';
import { applySettlement, followingMission, missionUnlocked, nextMission } from '../../src/hangar/settlement';
import { flownLoadout, missionErrors, missionWingmen, restrictionLines, sortieLeader } from '../../src/hangar/sortieRules';
import { unlock } from '../../src/hangar/transactions';
import { newSave, repairSave } from '../../src/save/save';
import { registry } from './helpers';

const SHIRLEY = 'charlotte_yeager';
const LENT = 'p51d';
const ME262V1 = 'me262v1';
const JACKRABBIT = 'xj46_jackrabbit';
const [FIRST, SECOND, THIRD] = registry.sideMissions as [MissionData, MissionData, MissionData];
const joinsAt = registry.mission(registry.character(SHIRLEY).requiresMissionId!);

/** A save that has cleared the campaign up to the given order; joins follow from the clears. */
const clearedTo = (order: number): SaveData => {
  const save = newSave(registry, saveSchema, new Date(0));
  for (const m of registry.missions) if (m.order <= order && m.objective.type !== 'endless') save.missions[m.id] = { clearCount: 1, bestRank: 'B', bestTimeSec: 100 };
  return repairSave(registry, save).save;
};
const cleared = (save: SaveData, missionId: string) => applySettlement(save, {
  missionId, success: true, reason: 'cleared', timeSec: 100, rank: 'A', killRewards: { supplyPoints: 0, coreSalvage: 0 },
  gain: { supplyPoints: 100, coreSalvage: 1 }, ammoCost: 0, convoySurvivors: null,
});

/** A future "three crows" sortie out of characters that exist today: one of three leads, the other two always fly. */
const TRIO = ['sakamoto_mio', 'miyafuji_yoshika', 'lynette_bishop'];
const trio: MissionData = { ...FIRST, id: 'mission_side_trio', restrictions: { leaderIds: TRIO, wingmen: { max: 2, fixedIds: TRIO, poolIds: [] } } };

const withData = (edit: (d: { missions: { items: MissionData[] }; characters: { items: { requiresMissionId?: string }[] }; strikers: { items: { id: string; prerequisiteStrikerIds: string[] }[] } }) => void) => {
  const raw = structuredClone(rawData) as RawData;
  edit(raw as never);
  return crossCheck(raw).errors.map((e) => `${e.rule} ${e.message}`);
};

describe('side story data', () => {
  it('Shirley: three sorties in a chain from her join, solo, on the lent prototype', () => {
    expect(registry.sideMissions).toHaveLength(3);
    expect([FIRST.prerequisiteMissionId, SECOND.prerequisiteMissionId, THIRD.prerequisiteMissionId]).toEqual([joinsAt.id, FIRST.id, SECOND.id]);
    for (const m of registry.sideMissions) {
      expect(m.sideStory).toBe(true);
      expect(m.restrictions).toEqual({ leaderIds: [SHIRLEY], wingmen: { max: 0 }, loanStrikerId: LENT });
    }
    expect(restrictionLines(registry, FIRST)).toEqual([
      `限定出擊：${registry.character(SHIRLEY).displayName}`,
      '單機出擊：沒有僚機',
      `任務借用機：${registry.striker(LENT).displayName}（不需解鎖，出擊後歸還）`,
    ]);
  });

  it('keeps the campaign, its chapters and endless mode apart from the side stories', () => {
    expect(registry.missions.some((m) => m.sideStory)).toBe(false);
    expect(registry.missions.filter((m) => m.objective.type !== 'endless')).toHaveLength(36);
    const chapters = new Set(registry.missions.map((m) => m.chapter));
    for (const m of registry.sideMissions) expect(chapters.has(m.chapter)).toBe(false);
    expect(registry.mission(FIRST.id)).toBe(FIRST);
  });

  it('lends the prototypes only: no tree, no research, no refit, never owned', () => {
    for (const id of [JACKRABBIT, ME262V1]) {
      const lent = registry.striker(id);
      expect(registry.strikers.some((s) => s.id === id)).toBe(false);
      expect(registry.loanStrikers).toContain(lent);
      expect(lent.loanOnly).toBe(true);
      const save = clearedTo(36);
      save.resources = { supplyPoints: 9_999_999, coreSalvage: 99_999 };
      expect(unlock(registry, save, 'striker', id)).toEqual({ ok: false, reason: 'not_found' });
      const loadout = { ...save.loadouts[SHIRLEY]!, strikerId: id };
      expect(loadoutErrors(registry, save, SHIRLEY, loadout)).toEqual(['E_NOT_UNLOCKED']);
      expect(loadoutErrors(registry, save, SHIRLEY, loadout, id)).toEqual([]);
      // A save that somehow holds it loses it on load.
      save.unlocked.strikerIds.push(id);
      expect(repairSave(registry, save).save.unlocked.strikerIds).not.toContain(id);
    }
    expect(registry.striker(ME262V1).requiredCharacterTag).toBeUndefined();
  });

  it('keeps XJ-46 and Me 262 V1 as distinct jet prototypes', () => {
    const jet = registry.striker(JACKRABBIT);
    const v1 = registry.striker(ME262V1);
    const me = registry.striker('me262');
    const e = jet.jetEngine!;
    const v = v1.jetEngine!;
    const m = me.jetEngine!;
    expect(jet.maxSpeedMps).toBeGreaterThan(me.maxSpeedMps);
    expect(e.spoolSec!).toBeGreaterThan(m.spoolSec!);
    expect(e.heatPerSec).toBeGreaterThan(m.heatPerSec);
    expect(e.overheatThreshold).toBeLessThan(m.overheatThreshold);
    expect(e.faultChancePerSec).toBeGreaterThan(m.faultChancePerSec);
    expect(e.faultDurationSec).toBeGreaterThan(m.faultDurationSec);
    expect(jet.lowSpeed!.turnMul).toBeLessThan(me.lowSpeed!.turnMul);
    expect(jet.lowSpeed!.ratio).toBeGreaterThan(me.lowSpeed!.ratio);
    expect(jet.boostMpPerSec).toBeGreaterThan(me.boostMpPerSec);
    expect(jet.reqMpMax).toBeGreaterThan(me.reqMpMax);
    const cast = registry.character(SHIRLEY).ability.durationSec;
    expect(e.superAccelHeatPerSec * cast).toBeLessThan(e.overheatThreshold * 1.1);
    expect(e.heatPerSec * 3).toBeGreaterThan(e.overheatThreshold);
    expect(e.superAccelBonusMul).toBeGreaterThan(m.superAccelBonusMul);
    // Me 262 V1 is slower and less reliable than production Me 262.
    expect(v1.nationality).toBe('karlsland');
    expect(v1.year).toBeLessThan(me.year);
    expect(v1.maxSpeedMps).toBeLessThan(me.maxSpeedMps);
    expect(v1.thrustN).toBeLessThan(me.thrustN);
    expect(v.heatPerSec).toBeGreaterThan(m.heatPerSec);
    expect(v.overheatThreshold).toBeLessThan(m.overheatThreshold);
    expect(v.faultChancePerSec).toBeGreaterThan(m.faultChancePerSec);
    expect(v.faultDurationSec).toBeGreaterThan(m.faultDurationSec);
    expect(v.spoolSec!).toBeGreaterThan(m.spoolSec!);
  });

  it('final mission is a speed duel against Barkhorn on Me 262 V1', () => {
    expect(THIRD.objective.type).toBe('race');
    expect(THIRD.objective.checkpoints?.length).toBeGreaterThanOrEqual(4);
    expect(THIRD.objective.rival?.characterId).toBe('gertrud_barkhorn');
    expect(THIRD.objective.rival?.strikerId).toBe(ME262V1);
    expect(THIRD.waves).toEqual([]);
  });
});

describe('side stories leave the campaign alone', () => {
  it('open after the join, one after another, and never become the campaign next', () => {
    const before = clearedTo(joinsAt.order - 1);
    expect(missionUnlocked(registry, before, FIRST.id)).toBe(false);
    let save = clearedTo(joinsAt.order);
    expect(missionUnlocked(registry, save, FIRST.id)).toBe(true);
    expect(missionUnlocked(registry, save, SECOND.id)).toBe(false);
    expect(followingMission(registry, save, joinsAt.id)).not.toBe(FIRST.id);
    const campaignNext = nextMission(registry, save);
    const joined = joinedIds(registry, save);
    const training = trainingOf(registry, save);
    save = cleared(save, FIRST.id);
    expect(followingMission(registry, save, FIRST.id)).toBe(SECOND.id);
    save = cleared(cleared(save, SECOND.id), THIRD.id);
    expect(followingMission(registry, save, THIRD.id)).toBeNull();
    expect(nextMission(registry, save)).toBe(campaignNext);
    expect(joinedIds(registry, save)).toEqual(joined);
    expect(trainingOf(registry, save)).toBe(training);
    expect(nextMission(registry, clearedTo(99))).toBe(registry.missions.at(-1)!.id);
  });

  it('records side clears in new and repaired saves', () => {
    const fresh = newSave(registry, saveSchema, new Date(0));
    for (const m of registry.sideMissions) expect(fresh.missions[m.id]).toEqual({ clearCount: 0, bestRank: null, bestTimeSec: null });
  });
});

describe('the hangar sortie check', () => {
  it('calls in the allowed leader with her own loadout and the lent unit, and changes nothing in the save', () => {
    const save = clearedTo(joinsAt.order);
    expect(save.activeCharacterId).not.toBe(SHIRLEY);
    const before = structuredClone(save);
    const hangar = new Hangar(registry, save, new EventBus(), () => {});
    const check = hangar.sortie(FIRST.id);
    expect(check.errors).toEqual([]);
    expect(check.characterId).toBe(SHIRLEY);
    expect(check.selection!.characterId).toBe(SHIRLEY);
    expect(check.selection!.loadout.strikerId).toBe(LENT);
    expect(check.selection!.loadout.mainWeaponId).toBe(save.loadouts[SHIRLEY]!.mainWeaponId);
    // The lent P-51D is not owned in a fresh save for this check; use a save without it unlocked.
    const freshSave = newSave(registry, saveSchema, new Date(0));
    freshSave.resources = { supplyPoints: 0, coreSalvage: 0 };
    expect(check.selection!.levels!.striker).toEqual({});
    expect(check.panel!.stats.maxSpeedMps).toBeGreaterThan(0);
    // A campaign mission is untouched by the side story.
    expect(hangar.sortie(registry.missions[0]!.id).characterId).toBe(before.activeCharacterId);
    // Settling the side story pays, but the squad, its loadouts and the unlocks stay as they were.
    const added = hangar.settle({
      missionId: FIRST.id, success: true, reason: 'cleared', timeSec: 100, rank: 'A', killRewards: { supplyPoints: 0, coreSalvage: 0 },
      gain: { supplyPoints: 100, coreSalvage: 1 }, ammoCost: 0, convoySurvivors: null,
    });
    expect(added).toEqual([]);
    expect(hangar.save.activeCharacterId).toBe(before.activeCharacterId);
    expect(hangar.save.loadouts).toEqual(before.loadouts);
    expect(hangar.save.unlocked).toEqual(before.unlocked);
    expect(hangar.save.upgradeLevels).toEqual(before.upgradeLevels);
  });

  it('keeps the active character when she is allowed, and refuses when no allowed leader has joined', () => {
    const save = clearedTo(joinsAt.order);
    save.activeCharacterId = SHIRLEY;
    expect(new Hangar(registry, save, new EventBus(), () => {}).sortie(SECOND.id).characterId).toBe(SHIRLEY);
    const early = clearedTo(joinsAt.order - 1);
    const check = new Hangar(registry, early, new EventBus(), () => {}).sortie(FIRST.id);
    expect(check.errors[0]).toBe('E_LEADER_RESTRICTED');
    expect(check.selection).toBeNull();
  });

  it('reports a wrong leader or unit, and a list of allowed units only admits those', () => {
    expect(missionErrors(FIRST, 'karibuchi_hikari', 'p51h')).toEqual(['E_LEADER_RESTRICTED', 'E_STRIKER_RESTRICTED']);
    expect(missionErrors(FIRST, SHIRLEY, LENT)).toEqual([]);
    const listed: MissionData = { ...FIRST, restrictions: { strikerIds: ['p51d', 'p51h'] } };
    expect(missionErrors(listed, 'karibuchi_hikari', 'p51h')).toEqual([]);
    expect(missionErrors(listed, 'karibuchi_hikari', 'f2f')).toEqual(['E_STRIKER_RESTRICTED']);
    expect(flownLoadout(listed, { strikerId: 'f2f' })).toEqual({ strikerId: 'f2f' });
    expect(sortieLeader(FIRST, [SHIRLEY], 'karibuchi_hikari')).toBe(SHIRLEY);
    expect(sortieLeader(FIRST, [], 'karibuchi_hikari')).toBeNull();
    expect(sortieLeader(registry.missions[0]!, [], 'karibuchi_hikari')).toBe('karibuchi_hikari');
  });
});

describe('companions under restrictions', () => {
  const joined = registry.characters.map((c) => c.id);

  it('a solo sortie flies alone; without a rule the usual pair flies', () => {
    expect(missionWingmen(registry, FIRST, joined, SHIRLEY, 2, true)).toEqual([]);
    const plain = registry.missions[5]!;
    expect(missionWingmen(registry, plain, joined, SHIRLEY, 2, true)).toHaveLength(2);
    expect(missionWingmen(registry, plain, joined, SHIRLEY, 2, false)).toEqual([]);
  });

  it('three crows: whichever of three leads, the other two are the only companions', () => {
    for (const leader of TRIO) {
      const others = TRIO.filter((id) => id !== leader);
      expect(missionWingmen(registry, trio, joined, leader, 2, true)).toEqual(others);
      // Fixed companions need not have joined and ignore the companion setting.
      expect(missionWingmen(registry, trio, [leader], leader, 2, false)).toEqual(others);
      expect(sortieLeader(trio, joined, leader)).toBe(leader);
    }
    expect(sortieLeader(trio, joined, SHIRLEY)).toBe(TRIO[0]);
    expect(missionErrors(trio, SHIRLEY, 'f2f')).toEqual(['E_LEADER_RESTRICTED']);
    // A pool fills the rest from those who joined.
    const pooled: MissionData = { ...trio, restrictions: { wingmen: { max: 2, fixedIds: ['sakamoto_mio'], poolIds: ['lynette_bishop'] } } };
    expect(missionWingmen(registry, pooled, joined, SHIRLEY, 2, true)).toEqual(['sakamoto_mio', 'lynette_bishop']);
    expect(missionWingmen(registry, pooled, joined, SHIRLEY, 2, false)).toEqual(['sakamoto_mio']);
  });
});

describe('V-19', () => {
  it('accepts the three crows and rejects broken restrictions and leaks into the campaign', () => {
    const v19 = (edit: Parameters<typeof withData>[0]) => withData(edit).filter((e) => e.startsWith('V-19') || e.startsWith('V-03'));
    expect(v19((d) => d.missions.items.push({ ...trio }))).toEqual([]);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { leaderIds: TRIO, wingmen: { max: 1, fixedIds: TRIO } } }))).toEqual(['V-19 fewer than the fixed companions']);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { leaderIds: ['nobody'] } }))).toEqual(['V-03 unknown character nobody']);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { leaderIds: ['charlotte_yeager'], loanStrikerId: JACKRABBIT, strikerIds: ['p51d'] } }))).toEqual(['V-19 a lent unit already fixes the striker']);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { loanStrikerId: JACKRABBIT } }))).toEqual([`V-19 ${JACKRABBIT} needs named leaders who can fly it`]);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { strikerIds: [JACKRABBIT] } }))).toEqual([`V-19 ${JACKRABBIT} is only lent; use loanStrikerId`]);
    expect(v19((d) => d.missions.items.push({ ...trio, restrictions: { leaderIds: ['sakamoto_mio'], loanStrikerId: JACKRABBIT } }))).toEqual([`V-19 sakamoto_mio cannot fly ${JACKRABBIT}`]);
    expect(v19((d) => (d.characters.items.find((c) => c.requiresMissionId)!.requiresMissionId = FIRST.id))).toEqual(['V-19 a side story cannot open a join']);
    expect(v19((d) => (d.missions.items.find((m) => m.id === 'mission_27')!.prerequisiteMissionId = FIRST.id))).toEqual(['V-19 the campaign cannot wait for a side story']);
    expect(v19((d) => (d.missions.items.find((m) => m.id === FIRST.id)!.prerequisiteMissionId = null))).toEqual(['V-19 a side story opens after a mission']);
    expect(v19((d) => d.strikers.items.find((s) => s.id === 'p51h')!.prerequisiteStrikerIds.push(JACKRABBIT))).toContain(`V-19 ${JACKRABBIT} is only lent`);
  });

  it('validates race objective checkpoints and rival references', () => {
    const check = (edit: Parameters<typeof withData>[0]) => withData(edit).filter((e) => e.startsWith('V-13') || e.startsWith('V-03'));
    expect(check((d) => {
      const m = d.missions.items.find((x) => x.id === THIRD.id)!;
      m.objective.rival!.characterId = 'nobody';
    })).toContain('V-03 unknown character nobody');
    expect(check((d) => {
      const m = d.missions.items.find((x) => x.id === THIRD.id)!;
      m.objective.rival!.strikerId = 'no_such_unit';
    })).toContain('V-03 unknown striker no_such_unit');
    expect(check((d) => {
      const m = d.missions.items.find((x) => x.id === THIRD.id)!;
      m.objective.checkpoints![0]!.centerM = [4900, 900, 0];
    })).toContain('V-13 outside the arena');
    expect(check((d) => {
      const m = d.missions.items.find((x) => x.id === THIRD.id)!;
      delete m.objective.rival;
    })).toContain('V-13 only for race');
    expect(check((d) => {
      const m = d.missions.items.find((x) => x.id === THIRD.id)!;
      delete m.objective.checkpoints;
    })).toContain('V-13 only for race');
  });
});

describe('development URL', () => {
  it('?mission= flies the allowed leader on the lent unit and reports a broken restriction', () => {
    const query = `?mission=${FIRST.id}`;
    const selection = selectionFromQuery(registry, query);
    expect([selection.characterId, selection.loadout.strikerId]).toEqual([SHIRLEY, LENT]);
    expect(sortieErrors(registry, selection, FIRST.id)).toEqual([]);
    const other = selectionFromQuery(registry, `${query}&character=karibuchi_hikari`);
    expect(sortieErrors(registry, other, FIRST.id)).toContain('E_LEADER_RESTRICTED');
    const wrongUnit = selectionFromQuery(registry, `${query}&striker=p51h`);
    expect(sortieErrors(registry, wrongUnit, FIRST.id)).toContain('E_STRIKER_RESTRICTED');
    // Outside a mission the prototype is unknown to the loadout rules.
    expect(sortieErrors(registry, selectionFromQuery(registry, `?character=${SHIRLEY}&striker=${JACKRABBIT}`))).toContain('E_NOT_UNLOCKED');
  });
});

/**
 * A deliberately plain pilot on normal difficulty: tracking with a fixed aim error (the 2.3° of docs/04), no shield,
 * no evasion and no secondary. Super acceleration on long chases, Boost only while the engine is cool.
 */
function flyWithBot(
  mission: MissionData,
  selection: Selection,
  seed: number,
  aimErrorDeg = 2.3,
  raceStyle: 'active' | 'cruise' | 'boost' = 'active',
) {
  const s = createSimulation(registry, selection, new EventBus(), { mission, seed });
  const { world } = s;
  const p = world.player;
  const gun = registry.weapon(selection.loadout.mainWeaponId).ranged!;
  let jitter = seed * 7919;
  const noise = () => {
    jitter = (jitter * 16807) % 2147483647;
    return (jitter / 2147483647 - 0.5) * 2;
  };
  const limit = mission.rankTimeSec.b * 2;
  while (!world.mission!.result && world.mission!.timeSec < limit) {
    const state = world.mission!;
    const input = emptyInput();
    if (mission.objective.type === 'race') {
      const gate = mission.objective.checkpoints?.[state.raceIndex ?? 0];
      if (gate) {
        const dir = normalize(sub(v3(...gate.centerM), p.position));
        world.look.orientation = quatLookAt(dir);
        input.move = { x: 0, y: 0, z: -1 };
        if (raceStyle === 'active') {
          input.abilityPressed = true;
          if (p.mp > 45) input.boost = true;
        } else if (raceStyle === 'boost') {
          input.boost = true;
        }
      }
      s.step(input);
      continue;
    }
    const ammo = p.weapons.main.reserveMags + p.weapons.main.hands.reduce((n, h) => n + h.rounds, 0) / gun.magSize;
    const recon = mission.objective.reconPoints?.[state.reconIndex];
    const distance = (x: Vec3) => length(sub(x, p.position));
    const targets = [...s.enemies.targets()].sort((a, b) => distance(a.position) - distance(b.position));
    const wanted = targets.filter((t) => world.enemies.find((e) => e.actorId === t.actorId)?.defId === mission.objective.targetEnemyId);
    const target = recon ? targets.find((t) => distance(t.position) < 450) : (wanted[0] ?? targets[0]);
    let goal: Vec3 | null = null;
    let aim: Vec3 | null = null;
    if (ammo < 0.3 && state.usesLeft > 0) goal = v3(...mission.resupplyZone.centerM);
    else if (target) {
      const point = s.enemies.aimPoint(target.actorId, p.position) ?? target.position;
      aim = leadPoint(p.position, point, target.velocity, gun.muzzleVelocityMps) ?? point;
    } else if (recon) goal = v3(...recon.centerM);
    const to = aim ?? goal;
    if (to) {
      const dist = distance(to);
      const err = aim ? (aimErrorDeg * Math.PI) / 180 : 0;
      const dir = rotate(quatFromAxisAngle(UP, noise() * err), rotate(quatFromAxisAngle(RIGHT, noise() * err), normalize(sub(to, p.position))));
      world.look.orientation = quatLookAt(dir);
      if (dist > (aim ? 220 : 40)) input.move = { x: 0, y: 0, z: -1 };
      else input.brake = true;
      if (dist > 1100 && p.jetFaultSec <= 0) input.abilityPressed = true;
      else if (dist > 650 && p.mp > 35 && p.jetFaultSec <= 0) input.boost = true;
      const onTarget = aim && angleBetweenDeg(rotate(world.look.orientation, FORWARD), normalize(sub(aim, p.position))) < 4;
      if (onTarget && dist < gun.effectiveRangeM * 1.3) input.firePrimary = true;
      if (p.weapons.main.hands.every((h) => h.rounds === 0)) input.reloadPressed = true;
    }
    s.step(input);
  }
  return { result: world.mission!.result, timeSec: world.mission!.timeSec, hp: p.hp / p.hpMax, rivalGate: world.mission!.rival?.checkpointIndex ?? 0 };
}

describe("Shirley's side story can be cleared on the lent P-51D alone", () => {
  const save = clearedTo(joinsAt.order);
  it.each([FIRST.id, SECOND.id, THIRD.id] as const)('%s: a plain pilot clears it in time, three seeds', (id) => {
    const mission = registry.mission(id);
    const check = new Hangar(registry, structuredClone(save), new EventBus(), () => {}).sortie(id);
    expect(check.errors).toEqual([]);
    const runs = [1, 2, 3].map((seed) => flyWithBot(mission, check.selection!, seed));
    for (const run of runs) {
      expect(run.result?.success, `${id} ${JSON.stringify(run)}`).toBe(true);
      expect(run.timeSec).toBeLessThanOrEqual(mission.rankTimeSec.b * 1.5);
    }
  }, 120_000);

  it('speed duel: cruise-only and boost-only lose to Barkhorn on Me 262 V1', () => {
    const check = new Hangar(registry, structuredClone(save), new EventBus(), () => {}).sortie(THIRD.id);
    const cruise = flyWithBot(THIRD, check.selection!, 1, 0, 'cruise');
    expect(cruise.result?.success).toBe(false);
    expect(cruise.result?.reason).toBe('rival_won');
    const boostOnly = flyWithBot(THIRD, check.selection!, 1, 0, 'boost');
    expect(boostOnly.result?.success).toBe(false);
    expect(boostOnly.result?.reason).toBe('rival_won');
  }, 60_000);
});
