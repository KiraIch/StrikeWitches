/** Composition root: the only file that wires every module together. */
import { GameModes } from './app/gameMode';
import { enterFullscreen } from './app/fullscreen';
import { missionFromQuery, QUERY_KEYS, selectionFromQuery, sortieErrors } from './app/loadout';
import { canvasClicked, DefeatRestart, pointerLockChanged, TapToStart, type PointerHost } from './app/pointerControl';
import { shieldRefused } from './app/shieldToggle';
import { ENEMY_RESPAWN_SEC, ENEMY_SPAWN } from './app/sandbox';
import { createSimulation } from './app/simulation';
import { FixedClock } from './core/clock';
import { EventBus } from './core/eventBus';
import { emptyInput, type InputSnapshot, type MissionResult, type Selection, type Settings } from './core/types';
import { rawData, saveSchema, schemas } from './data/bundled';
import { checkSchema } from './data/schemaCheck';
import { createRegistry, validateData, type Registry } from './data/registry';
import { formatIssue } from './data/schemaCheck';
import { raySphere } from './combat/projectiles';
import { boundingRadius } from './enemy/hitbox';
import { FORWARD, length, rotate } from './core/math';
import { debutHints } from './app/hints';
import { missionErrors, missionWingmen } from './hangar/sortieRules';
import { WING_PREFIX } from './core/ports';
import { Tutorial, tutorialText } from './app/tutorial';
import { HitStop, IncomingGate } from './ui/hud/feedback';
import { Hangar } from './hangar/hangar';
import { InputDevices } from './input/devices';
import { Saver, SaveStore, type StorageLike } from './save/save';
import { Hud } from './ui/hud/hud';
import { inRect } from './ui/hud/layout';
import { HangarScreen } from './ui/screens/hangarScreen';
import { LoadingScreen } from './ui/screens/loadingScreen';
import { TitleScreen } from './ui/screens/titleScreen';
import { FRAME_CAP_SEC } from './render/degrade';
import { bindSortieAudio, GameAudio } from './audio/audio';
import './ui/screens/hangar.css';

/** How long the result banner stays before the debrief. */
const RESULT_BANNER_MS = 2500;
/** The hangar track. */
const HANGAR_BGM = 'bgm.hangar';

/** Looks and sound shared by every screen. */
interface Media {
  audio: GameAudio;
  /** The 3D part once it has arrived; `loadStage` fetches it. */
  stage: Stage | null;
  loadStage(): Promise<Stage>;
}

interface Stage {
  SceneView: typeof import('./render/stage').SceneView;
  UnitPreview: typeof import('./render/stage').UnitPreview;
  library: InstanceType<typeof import('./render/stage').AssetLibrary>;
}

interface Campaign {
  missionId: string;
  /** Characters who have joined; two of them fly along. */
  joined: readonly string[];
  firstClear: boolean;
  /** Called once, the moment the result is known, so closing the page cannot lose it. */
  settle(result: MissionResult): void;
}

function createMedia(registry: Registry): Media {
  const report = (assetId: string, reason: string) => {
    if (import.meta.env.DEV) console.warn('asset:fallbackUsed', assetId, reason);
  };
  let assets = registry.assets;
  let pending: Promise<Stage> | null = null;
  const media: Media = {
    audio: new GameAudio(registry.asset, report),
    stage: null,
    loadStage: () =>
      (pending ??= import('./render/stage').then(
        ({ SceneView, UnitPreview, AssetLibrary, createRecipes }) => {
          media.stage = { SceneView, UnitPreview, library: new AssetLibrary(assets, report, undefined, undefined, createRecipes(registry.visuals)) };
          if (import.meta.env.DEV) Object.assign(window, { __assets: media.stage.library });
          return media.stage;
        },
        (error: unknown) => {
          // The next sortie tries again.
          pending = null;
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`3D 模組載入失敗，請重新整理頁面（${reason}）`, { cause: error });
        },
      )),
  };
  if (import.meta.env.DEV) {
    // data/assets.json and public/assets/ are watched: looks are swapped without a restart (01 §1.7).
    import.meta.hot?.on('sw:assets', (file: unknown) => {
      const problems = checkSchema('assets', file, schemas.assets);
      if (problems.length > 0) return problems.forEach((p) => console.warn(formatIssue(p)));
      assets = (file as { items: Registry['assets'][number][] }).items;
      media.stage?.library.update(assets);
      media.audio.update(assets);
    });
  }
  return media;
}

function showError(title: string, lines: string[]): void {
  document.getElementById('loading')!.hidden = true;
  const box = document.getElementById('error')!;
  box.textContent = [title, ...lines].join('\n');
  box.style.display = 'block';
}

function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch (error) {
    console.warn('storage refused', error);
    return null;
  }
}

function boot(): void {
  const { errors, warnings } = validateData(rawData, schemas);
  warnings.forEach((w) => console.warn(formatIssue(w)));
  // BOOT stops on data errors; no default values (01 §1.5).
  if (errors.length > 0) return showError('資料驗證失敗', errors.map(formatIssue));

  const registry = createRegistry(rawData);
  const media = createMedia(registry);
  const loading = new LoadingScreen(document.getElementById('loading')!);
  const query = new URLSearchParams(window.location.search);
  const enemyWanted = query.get('enemy');

  // Development only: URL parameters start a sortie directly, without touching the save.
  if (import.meta.env.DEV && QUERY_KEYS.some((key) => query.has(key))) {
    const selection = selectionFromQuery(registry, window.location.search);
    const missionId = missionFromQuery(window.location.search);
    const problems = sortieErrors(registry, selection, missionId);
    if (problems.length > 0) return showError('這套配裝無法出擊', problems);
    for (const key of QUERY_KEYS) query.delete(key);
    // ?mission= flies the mission without a save: everyone counts as joined and nothing is paid out.
    const campaign: Campaign | null = missionId
      ? { missionId, joined: registry.characters.map((c) => c.id), firstClear: true, settle: () => {} }
      : null;
    media
      .loadStage()
      .then((stage) => {
        loading.hide();
        startSortie(registry, media, stage, selection, null, enemyWanted, campaign, () => {
          window.location.search = query.toString();
        });
      })
      .catch((error: unknown) =>
        showError('啟動失敗', [error instanceof Error ? error.message : String(error)]),
      );
    return;
  }

  const bus = new EventBus();
  const modes = new GameModes(bus);
  const store = new SaveStore(browserStorage(), registry, saveSchema);
  const loaded = store.load();
  const saver = new Saver(store, {
    get: () => hangar.save,
    written: (save) => {
      hangar.save = save;
      bus.emit('save:written', { revision: save.revision });
      queueMicrotask(() => bus.flush());
    },
    failed: (reason) => {
      bus.emit('save:failed', { reason });
      queueMicrotask(() => bus.flush());
    },
  });
  const hangar: Hangar = new Hangar(registry, loaded.save, bus, (immediate) => saver.request(immediate));
  const screen: HangarScreen = new HangarScreen(document.getElementById('hangar')!, registry, hangar, {
    retrySave: () => saver.flush(),
    settingsChanged: (settings) => media.audio.setVolumes(settings),
    unitView: (canvas) =>
      media.loadStage().then(({ UnitPreview, library }) =>
        UnitPreview.open(canvas, library, window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      ),
    setVrmOverride: (characterVisualId, source) => {
      void media.loadStage().then(({ library }) => library.setOverride(characterVisualId, source));
    },
    updateVrmFit: (characterVisualId, fit) => {
      media.stage?.library.updateOverrideFit(characterVisualId, fit);
    },
    sortie: (selection, missionId) => {
      enterFullscreen();
      saver.flush();
      screen.hide();
      modes.go('BRIEFING');
      let result: MissionResult | null = null;
      let joined: string[] = [];
      const back = () => {
        modes.go(result ? 'DEBRIEF' : 'HANGAR');
        media.audio.playMusic(HANGAR_BGM);
        screen.show();
        if (result) screen.debrief(result, joined);
      };
      const campaign: Campaign = {
        missionId,
        joined: hangar.save.unlocked.characterIds,
        firstClear: (hangar.save.missions[missionId]?.clearCount ?? 0) === 0,
        settle: (done) => {
          result = done;
          joined = hangar.settle(done);
        },
      };
      const failed = (error: unknown) => {
        console.error(error);
        back();
        screen.sortieFailed(error instanceof Error ? error.message : String(error));
      };
      const launch = (stage: Stage) => {
        try {
          media.audio.playMusic(registry.mission(missionId).bgmId);
          startSortie(registry, media, stage, selection, hangar.save.settings, enemyWanted, campaign, back);
        } catch (error) {
          failed(error);
        }
      };
      // Fetched since the title, so this normally starts at once.
      if (media.stage) return launch(media.stage);
      let waiting = true;
      loading.show('正在載入 3D 模組…', () => {
        waiting = false;
        back();
      });
      // After giving up, a late arrival only serves the next sortie.
      const settled = (next: () => void) => {
        if (!waiting) return;
        loading.hide();
        next();
      };
      media.loadStage().then((stage) => settled(() => launch(stage)), (error: unknown) => settled(() => failed(error)));
    },
  });
  bus.on('save:failed', (e) => screen.saveFailed(e.reason));
  bus.on('save:written', () => screen.saveWritten());
  window.addEventListener('pagehide', () => saver.flush());
  media.audio.setVolumes(hangar.save.settings);
  bus.on('hangar:transactionCompleted', () => media.audio.play('ui.confirm'));
  bus.on('hangar:transactionRejected', () => media.audio.play('ui.cancel'));
  // Browsers only allow sound after a gesture; any of these will do. iOS counts only the end of a touch,
  // and interrupted audio comes back on the next one.
  for (const type of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(type, () => media.audio.unlock(), { capture: true });
  modes.go('TITLE');
  const title = new TitleScreen(document.getElementById('title')!, () => {
    enterFullscreen();
    media.audio.unlock();
    media.audio.playMusic(HANGAR_BGM);
    modes.go('HANGAR');
    screen.show();
    screen.loadNotice(loaded);
  });
  loading.hide();
  title.show();
  // The 3D part follows while the title is up. A failure is reported when a sortie needs it.
  media.loadStage().catch((error: unknown) => console.warn('3D part not loaded yet', error));
  // A fresh, repaired, recovered or replaced save is stored right away.
  if (loaded.writable && (loaded.status === 'corrupt' || loaded.status === 'recovered' || loaded.repairs.length > 0)) saver.request(true);

  // Resource grants and mission clears exist in development builds only (05 §5.7).
  if (import.meta.env.DEV) {
    Object.assign(window, {
      __dev: {
        grant(supplyPoints: number, coreSalvage: number) {
          hangar.save.resources.supplyPoints += supplyPoints;
          hangar.save.resources.coreSalvage += coreSalvage;
          saver.request(true);
          screen.render();
        },
        clearMission(id: string) {
          hangar.save.missions[id] = { clearCount: 1, bestRank: 'B', bestTimeSec: 0 };
          saver.request(true);
          screen.render();
        },
      },
    });
  }
}

/** One sortie from a selection; leaving it tears everything down and calls `onExit`. */
function startSortie(
  registry: Registry,
  media: Media,
  stage: Stage,
  selection: Selection,
  settings: Settings | null,
  wanted: string | null,
  campaign: Campaign | null,
  onExit: () => void,
): void {
  const listeners = new AbortController();
  const cleanups: (() => void)[] = [];
  const teardown = () => {
    listeners.abort();
    cleanups.forEach((cleanup) => cleanup());
    for (const id of ['world', 'hud']) document.getElementById(id)!.style.visibility = 'hidden';
    document.getElementById('rotate')!.style.display = '';
  };
  try {
    runSortie(registry, media, stage, selection, settings, wanted, campaign, listeners.signal, cleanups, () => {
      teardown();
      onExit();
    });
  } catch (error) {
    // A half-built sortie must not keep listening or cover the hangar.
    teardown();
    throw error;
  }
}

function runSortie(
  registry: Registry,
  media: Media,
  stage: Stage,
  selection: Selection,
  settings: Settings | null,
  wanted: string | null,
  campaign: Campaign | null,
  signal: AbortSignal,
  cleanups: (() => void)[],
  exit: () => void,
): void {
  const worldCanvas = document.getElementById('world') as HTMLCanvasElement;
  const hudCanvas = document.getElementById('hud') as HTMLCanvasElement;
  const bus = new EventBus();
  const modes = new GameModes(bus);
  const devices = new InputDevices(registry.tuning, bus, hudCanvas, signal);
  if (settings) {
    devices.sensitivity = settings.mouseSensitivity;
    devices.invertY = settings.invertY;
    devices.holdToShield = settings.holdToShield;
    devices.holdToAim = settings.holdToAim;
  }
  // ?enemy=<id> picks the test scene enemy, ?enemy=none keeps the practice targets.
  // An unknown id falls back to the default enemy.
  const enemy =
    wanted === 'none'
      ? undefined
      : (registry.enemies.find((e) => e.id === wanted) ?? registry.enemies.find((e) => e.core)!);
  const mission = campaign ? registry.mission(campaign.missionId) : null;
  // The last guard of every way in (briefing, again, next, development URL): a restriction is never bypassed.
  const broken = mission ? missionErrors(mission, selection.characterId, selection.loadout.strikerId) : [];
  if (broken.length > 0) throw new Error(`不符合「${mission!.displayName}」的出擊限定（${broken.join('、')}）`);
  const simulation = createSimulation(
    registry,
    selection,
    bus,
    mission
      ? {
          mission,
          difficulty: settings?.difficulty,
          wingmen: missionWingmen(registry, mission, campaign!.joined, selection.characterId, registry.tuning.wingman.count, settings?.wingmen ?? true),
        }
      : { spawns: enemy ? [{ enemyId: enemy.id, position: ENEMY_SPAWN }] : [], respawnSec: ENEMY_RESPAWN_SEC },
  );
  const { world } = simulation;
  const secondaryId = selection.loadout.secondaryWeaponId;
  const ultimate = world.player.ultimate && secondaryId ? registry.weapon(secondaryId).ultimate! : null;
  devices.ultimate = ultimate !== null;
  devices.hidden = secondaryId ? [] : ['secondary'];
  const character = registry.character(selection.characterId);
  const touchDevice = window.matchMedia('(pointer: coarse)').matches;
  // Phones are capped at medium: the particle and pixel budgets are for a laptop (01 §1.2).
  const chosen = settings?.quality ?? 'medium';
  const quality = touchDevice && chosen === 'high' ? 'medium' : chosen;
  const view = new stage.SceneView(worldCanvas, registry, selection.loadout, character.visualId, world, {
    mission,
    quality,
    reduceFlashes: settings?.reduceFlashes ?? false,
    library: stage.library,
  });
  cleanups.push(() => view.dispose());
  if (import.meta.env.DEV) Object.assign(window, { __view: view, __world: world });
  const hud = new Hud(hudCanvas, registry);
  hud.mission = mission;
  hud.jetEngine = registry.striker(selection.loadout.strikerId).jetEngine;
  bindSortieAudio(media.audio, bus, registry);
  const nowSec = () => performance.now() / 1000;
  const hitStop = new HitStop(!(settings?.reduceFlashes ?? false));
  const incoming = new IncomingGate();
  hud.project = (p) => view.screenPoint(p);
  hud.hpMul = (mission?.enemyHpMul ?? 1) * registry.tuning.difficulty[mission ? (settings?.difficulty ?? 'normal') : 'normal'].hpMul;
  // Hints only on a first clear attempt, and only when the player keeps them on.
  const steps = mission && campaign?.firstClear && (settings?.showTips ?? true) ? (mission.tutorial ?? []) : [];
  const tutorial = new Tutorial(steps);
  const hints = mission && (settings?.showTips ?? true) ? debutHints(registry, mission) : new Map<string, string>();
  bus.on('enemy:spawned', (e) => {
    const line = hints.get(e.enemyId);
    if (!line) return;
    hints.delete(e.enemyId);
    hud.hint(line);
  });
  bus.on('pickup:collected', (e) => hud.gain(`回收 ${e.kind === 'hp' ? 'HP' : 'MP'} ＋${e.amount}`));
  bus.on('score:chainReward', (e) => hud.gain(`連擊 ${e.chain} 獎勵：MP ＋${e.mp}${e.hp > 0 ? `、HP ＋${e.hp}、固有魔法冷卻縮短` : ''}`));
  bus.on('mission:bounty', (e) =>
    hud.notify(e.state === 'active' ? `次要目標：${registry.enemy(e.enemyId).displayName}出現` : e.state === 'won' ? '次要目標達成：額外補給' : '次要目標已脫離'),
  );
  bus.on('enemy:tactic', (e) => {
    if (e.kind === 'launch') hud.notify(`${registry.enemy(e.enemyId).displayName}：艙門開啟`);
    else if (e.kind === 'launch_stopped') hud.notify('艙門破壞：出擊中止');
    else if (e.kind === 'mirror') hud.notify(`${registry.enemy(e.enemyId).displayName}：鏡面展開，停火`);
    else if (e.kind === 'mend') hud.notify(`${registry.enemy(e.enemyId).displayName}：開始修補友機`);
    else if (e.kind === 'mended') hud.notify('敵機外殼修補完成');
    else if (e.kind === 'mend_stopped') hud.notify('修補中斷：織補體僵直');
    else if (e.kind === 'command_broken') hud.notify('指揮中斷：小型機墜落，其餘停火');
  });
  bus.on('mission:event', (e) => {
    if (e.state === 'won') hud.notify('節點擊破：敵群停火，外殼龜裂');
    else if (e.state === 'missed') hud.notify('節點已脫離');
    else hud.notify(mission!.events!.find((x) => x.id === e.eventId)!.callout);
  });
  bus.on('combat:blast', (e) => view.showBlast(e.position, e.radiusM));
  // Numbers, hit marks and hit stops answer the player's own rounds only.
  let ownHit = true;
  const own = (sourceId: string) => (ownHit = !sourceId.startsWith(WING_PREFIX));
  bus.on('enemy:plateHit', (e) => {
    if (!own(e.sourceId)) return;
    hud.feedback.hit(e.actorId, e.plateId, e.kind, e.damage, e.position, nowSec());
    tutorial.complete('fired_hit');
  });
  bus.on('enemy:coreHit', (e) => {
    if (!own(e.sourceId)) return;
    hud.feedback.hit(e.actorId, 'core', 'core', e.damage, e.position, nowSec());
    tutorial.complete('fired_hit');
    tutorial.complete('core_hit');
  });
  const stop = (kind: 'plate' | 'kill' | 'boss') => {
    if (!world.mission?.result) hitStop.trigger(kind, nowSec());
  };
  bus.on('enemy:plateStateChanged', (e) => {
    if (e.to !== 'BROKEN' || !ownHit) return;
    stop('plate');
    tutorial.complete('plate_broken');
  });
  bus.on('enemy:destroyed', (e) => {
    const wing = world.wingmen.find((x) => x.actorId === e.sourceId);
    if (wing) hud.gain(`${registry.character(wing.characterId).displayName} 擊破 ${registry.enemy(e.enemyId).displayName}`);
    // What crumbles or falls with its parent is nobody's kill.
    if (e.sourceId !== 'player') return;
    hud.feedback.killed(registry.enemy(e.enemyId).displayName, nowSec());
    if (e.sizeClass !== 'small') stop(e.sizeClass === 'fortress' ? 'boss' : 'kill');
  });
  bus.on('enemy:phaseChanged', (e) => {
    hud.notify(registry.enemy(e.enemyId).phases![e.index]!.label);
    stop('boss');
  });
  bus.on('combat:actorDamaged', (e) => {
    if (e.targetId === world.player.actorId && e.toSource) hud.feedback.damagedFrom(view.bearing(e.toSource), nowSec());
  });
  bus.on('combat:perfectEvade', () => hud.notify('完美閃避'));
  bus.on('enemy:attackPhaseChanged', (e) => {
    if (e.phase !== 'CHARGE') return;
    const attack = world.enemies.find((x) => x.actorId === e.actorId)?.attack;
    if (attack?.targetId === world.player.actorId && incoming.allow(e.attackInstanceId, world.simTime)) media.audio.play('sfx.ui.incoming');
  });
  bus.on('flight:stateChanged', (e) => {
    if (e.to === 'EVADE') tutorial.complete('evaded');
  });
  bus.on('magic:shieldBlocked', () => tutorial.complete('shield_blocked'));
  bus.on('mission:resupplied', () => tutorial.complete('resupplied'));
  bus.on('weapon:fired', (e) => view.showMuzzle(e.muzzle, { x: e.direction.x * 40, y: e.direction.y * 40, z: e.direction.z * 40 }));
  bus.on('magic:shieldBlocked', (e) => view.showShieldHit(e.position));
  bus.on('magic:shieldBroken', (e) => view.showShieldBreak(e.position));
  bus.on('mission:waveSpawned', (e) => {
    if (!mission) return;
    const index = mission.waves.findIndex((w) => w.id === e.waveId);
    hud.notify(mission.waves[index]?.callout ?? `敵群出現（第 ${world.mission!.nextWave} 波）`);
  });
  bus.on('mission:resupplied', (e) => hud.notify(`補給完成（剩 ${e.usesLeft} 次）`));
  const clock = new FixedClock(registry.tuning.sim.fixedHz, registry.tuning.sim.maxSubsteps);
  const dt = clock.stepSec;
  bus.on('ability:rejected', (e) => hud.rejected(e.reason));
  bus.on('ability:activated', () => view.showCast());
  bus.on('weapon:ammoFallback', () => hud.notify('MP 不足：改用普通彈'));
  bus.on('ultimate:charging', () => hud.notify(`${ultimate!.displayName}：蓄力`));
  bus.on('ultimate:released', (e) => view.showUltimate(e.origin, e.direction, e.rangeM, e.arcDeg));
  bus.on('melee:swung', (e) => {
    const melee = registry.weapon(e.weaponId).melee!;
    view.showSwing(e.origin, e.direction, melee.rangeM, melee.arcDeg);
  });
  bus.on('melee:boltsCleared', (e) => hud.notify(`清除光彈 ×${e.count}`));

  const { loadout } = selection;
  const label = [
    character.displayName,
    registry.striker(loadout.strikerId).displayName,
    `${registry.weapon(loadout.mainWeaponId).displayName}${loadout.dualWield ? '（雙持）' : ''}`,
    loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId).displayName : null,
  ]
    .filter(Boolean)
    .join(' / ');

  const over = () => !!world.mission?.result;
  const pause = () => {
    // The pause screen would cover the result banner.
    if (over()) return;
    modes.go('PAUSED');
    devices.clear();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  const resume = () => {
    devices.clear();
    clock.reset();
    modes.go('SORTIE');
  };
  const pointer: PointerHost = {
    mode: () => modes.current,
    over,
    locked: () => document.pointerLockElement === hudCanvas,
    requestLock: () => {
      // A refused lock leaves the game paused; the player can click again.
      void Promise.resolve(hudCanvas.requestPointerLock()).catch((error: unknown) => {
        console.warn('pointer lock refused', error);
      });
    },
    pause,
    resume,
  };
  let frameId = 0;
  cleanups.push(() => {
    cancelAnimationFrame(frameId);
    if (document.pointerLockElement) document.exitPointerLock();
    hudCanvas.getContext('2d')!.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
  });
  const leave = () => {
    modes.go('HANGAR');
    exit();
  };
  worldCanvas.style.visibility = hudCanvas.style.visibility = '';
  const onBack = (x: number, y: number) => modes.current === 'PAUSED' && !!hud.pause && inRect(hud.pause.back, x, y);
  window.addEventListener('keydown', (e) => {
    if (!e.repeat && modes.current === 'PAUSED' && e.code === 'KeyH') leave();
  }, { signal });

  // The test scene has no mission flow: a fresh click or tap after defeat returns to the hangar.
  const restart = new DefeatRestart();
  // A mission ends itself; the tap-to-leave after a defeat is for the test scene only.
  const defeated = () => !campaign && world.player.hp <= 0;
  let settledAt: number | null = null;
  hudCanvas.addEventListener('click', (e) => {
    // The back button must not lock the pointer and start the sortie.
    if (onBack(e.clientX, e.clientY)) return lastPointer === 'mouse' ? leave() : undefined;
    if (!defeated() && devices.device !== 'touch') canvasClicked(pointer);
  }, { signal });
  const tap = new TapToStart();
  const isLandscape = () => window.innerWidth >= window.innerHeight;
  // Touch uses the back button only when the same finger starts and ends on it.
  let backFinger: number | null = null;
  let lastPointer = 'mouse';
  hudCanvas.addEventListener('pointerdown', (e) => {
    lastPointer = e.pointerType;
    if (e.pointerType !== 'mouse' && onBack(e.clientX, e.clientY)) {
      backFinger = e.pointerId;
      return;
    }
    restart.update(defeated(), performance.now());
    restart.down(e.pointerId, performance.now());
    if (e.pointerType !== 'mouse') tap.down(e.pointerId, modes.current);
  }, { signal });
  hudCanvas.addEventListener('pointerup', (e) => {
    if (backFinger === e.pointerId) {
      backFinger = null;
      if (onBack(e.clientX, e.clientY)) leave();
      return;
    }
    if (restart.up(e.pointerId)) return leave();
    if (defeated()) return;
    if (tap.up(e.pointerId, modes.current, isLandscape())) {
      enterFullscreen();
      resume();
    }
  }, { signal });
  hudCanvas.addEventListener('pointercancel', (e) => {
    tap.cancel(e.pointerId);
    restart.cancel(e.pointerId);
  }, { signal });
  window.addEventListener('orientationchange', pause, { signal });
  // Block browser scroll and zoom gestures over the game surface.
  hudCanvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false, signal });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { signal });

  const rotateNotice = document.getElementById('rotate')!;
  const safeProbe = document.getElementById('safe-area')!;
  const readInsets = () => {
    const style = getComputedStyle(safeProbe);
    const px = (value: string) => parseFloat(value) || 0;
    devices.insets = {
      top: px(style.paddingTop),
      right: px(style.paddingRight),
      bottom: px(style.paddingBottom),
      left: px(style.paddingLeft),
    };
  };
  readInsets();
  window.addEventListener('resize', readInsets, { signal });
  document.addEventListener('pointerlockchange', () => pointerLockChanged(pointer), { signal });
  window.addEventListener('blur', pause, { signal });
  document.addEventListener('visibilitychange', () => document.hidden && pause(), { signal });

  /** Gamepad and touch only: slow the look input while the crosshair is on a target (02 appendix A). */
  const aimSlowdown = (input: InputSnapshot) => {
    if (devices.device === 'kbm') return input;
    const touch = devices.device === 'touch';
    const radiusMul = touch ? registry.tuning.touch.aimAssistRadiusMul : 1;
    const direction = rotate(world.look.orientation, FORWARD);
    const aimable = [
      ...world.targets,
      ...world.enemies.map((e) => ({ position: e.position, radiusM: boundingRadius(registry.enemy(e.defId)) })),
    ];
    const onTarget = aimable.some(
      (t) => raySphere(world.player.position, direction, t.position, t.radiusM * radiusMul) !== null,
    );
    if (onTarget) {
      const mul = touch ? registry.tuning.touch.aimSlowdown : registry.tuning.camera.stickAimSlowdown;
      input.lookDelta.x *= mul;
      input.lookDelta.y *= mul;
    }
    return input;
  };

  modes.go('PAUSED');
  let last = performance.now();
  const frame = (now: number) => {
    const frameSec = Math.min((now - last) / 1000, FRAME_CAP_SEC);
    last = now;
    restart.update(defeated(), performance.now());
    const touch = devices.device === 'touch';
    const portrait = touch && !isLandscape();
    rotateNotice.style.display = portrait ? 'flex' : 'none';
    if (portrait && modes.current === 'SORTIE') pause();
    const maxRatio = touch ? registry.tuning.touch.maxPixelRatio : 2;
    view.setMaxPixelRatio(maxRatio);
    if (modes.current === 'SORTIE') {
      const p = world.player;
      tutorial.update(frameSec, {
        coreEnemy: world.enemies.some((e) => e.core),
        coreExposed: world.enemies.some((e) => e.core?.state === 'EXPOSED'),
        lowAmmo: p.weapons.main.hands.every((gun) => gun.rounds === 0),
      });
      if (p.lockTargetId) tutorial.complete('locked');
      clock.advance(frameSec * hitStop.mul(nowSec()), () => {
        if (modes.current !== 'SORTIE') return;
        const input = aimSlowdown(devices.sample(dt));
        if (input.pausePressed && defeated() && devices.device === 'gamepad') {
          if (restart.ready(performance.now())) leave();
        } else if (input.pausePressed) pause();
        else {
          if (length(input.move) > 0) tutorial.complete('moved');
          simulation.step(input);
          if (shieldRefused(world.player, input, registry.tuning)) devices.releaseShieldToggle();
        }
      });
    } else {
      const input = devices.sample(dt);
      if (devices.device === 'gamepad') {
        if (input.abilityPressed) return leave();
        if (input.pausePressed) {
          if (!defeated()) resume();
          else if (restart.ready(performance.now())) return leave();
        }
      }
    }
    // The fixed step above may have left the sortie.
    if (signal.aborted) return;
    const result = world.mission?.result;
    if (result && settledAt === null) {
      settledAt = now;
      campaign!.settle(result);
      if (document.pointerLockElement) document.exitPointerLock();
    }
    if (settledAt !== null && now - settledAt >= RESULT_BANNER_MS) return leave();
    view.render(world, modes.current === 'SORTIE' ? clock.alpha : 1, frameSec);
    const overlay = touch
      ? { layout: devices.layout(), controls: devices.touch, insets: devices.insets }
      : null;
    const markers = { lock: view.lock, lead: view.lead, cores: view.coreMarks, contacts: view.contacts, zone: view.zone, recon: view.recon, checkpoint: view.checkpoint, rival: view.rival };
    hud.tip = tutorial.current ? tutorialText(tutorial.current, devices.device) : '';
    hud.draw(world, modes.current, view.nose, label, devices.device, maxRatio, overlay, view.threats, markers);
    frameId = requestAnimationFrame(frame);
  };
  frameId = requestAnimationFrame(frame);

  // Development handle for inspecting the running simulation.
  if (import.meta.env.DEV) {
    Object.assign(window, { __sim: { simulation, modes, emptyInput, view } });
  }
}

try {
  boot();
} catch (error) {
  console.error(error);
  showError('啟動失敗', [error instanceof Error ? error.message : String(error)]);
}
