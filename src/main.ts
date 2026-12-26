/** Composition root: the only file that wires every module together. */
import { GameModes } from './app/gameMode';
import {
  characterQuery,
  nextSecondaryQuery,
  selectableCharacters,
  selectionFromQuery,
  sortieErrors,
} from './app/loadout';
import { canvasClicked, DefeatRestart, pointerLockChanged, TapToStart, type PointerHost } from './app/pointerControl';
import { shieldRefused } from './app/shieldToggle';
import { ENEMY_RESPAWN_SEC, ENEMY_SPAWN } from './app/sandbox';
import { createSimulation } from './app/simulation';
import { FixedClock } from './core/clock';
import { EventBus } from './core/eventBus';
import { emptyInput, type InputSnapshot } from './core/types';
import { rawData, schemas } from './data/bundled';
import { createRegistry, validateData } from './data/registry';
import { formatIssue } from './data/schemaCheck';
import { raySphere } from './combat/projectiles';
import { boundingRadius } from './enemy/hitbox';
import { FORWARD, rotate } from './core/math';
import { InputDevices } from './input/devices';
import { SceneView } from './render/scene';
import { Hud } from './ui/hud/hud';
import { inRect } from './ui/hud/layout';

function showError(title: string, lines: string[]): void {
  const box = document.getElementById('error')!;
  box.textContent = [title, ...lines].join('\n');
  box.style.display = 'block';
}

function boot(): void {
  const { errors, warnings } = validateData(rawData, schemas);
  warnings.forEach((w) => console.warn(formatIssue(w)));
  // BOOT stops on data errors; no default values (01 §1.5).
  if (errors.length > 0) return showError('資料驗證失敗', errors.map(formatIssue));

  const registry = createRegistry(rawData);
  const selection = selectionFromQuery(registry, window.location.search);
  const problems = sortieErrors(registry, selection);
  if (problems.length > 0) return showError('這套配裝無法出擊', problems);

  const worldCanvas = document.getElementById('world') as HTMLCanvasElement;
  const hudCanvas = document.getElementById('hud') as HTMLCanvasElement;
  const bus = new EventBus();
  const modes = new GameModes(bus);
  const devices = new InputDevices(registry.tuning, bus, hudCanvas);
  // ?enemy=<id> picks the test scene enemy, ?enemy=none keeps the practice targets.
  const wanted = new URLSearchParams(window.location.search).get('enemy');
  const enemy =
    wanted === 'none' ? undefined : registry.enemy(wanted ?? registry.enemies.find((e) => e.core)!.id);
  const simulation = createSimulation(registry, selection, bus, {
    spawns: enemy ? [{ enemyId: enemy.id, position: ENEMY_SPAWN }] : [],
    respawnSec: ENEMY_RESPAWN_SEC,
  });
  const { world } = simulation;
  const character = registry.character(selection.characterId);
  const view = new SceneView(worldCanvas, registry, selection.loadout, character.visualId, world);
  const hud = new Hud(hudCanvas, registry);
  const clock = new FixedClock(registry.tuning.sim.fixedHz, registry.tuning.sim.maxSubsteps);
  const dt = clock.stepSec;
  bus.on('ability:rejected', (e) => hud.rejected(e.reason));
  bus.on('ability:activated', () => view.showCast());
  bus.on('weapon:ammoFallback', () => hud.notify('MP 不足：改用普通彈'));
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

  const pause = () => {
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
  // Switching character or secondary reloads with new URL parameters (the hangar arrives in Phase 4).
  const roster = selectableCharacters(registry);
  const switchCharacter = (index: number) => {
    const next = roster[((index % roster.length) + roster.length) % roster.length];
    if (next && next.id !== selection.characterId) window.location.search = characterQuery(window.location.search, next.id);
  };
  const switchSecondary = () => {
    window.location.search = nextSecondaryQuery(registry, selection, window.location.search);
  };
  const secondaryName = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId).displayName : '無';
  const menu = {
    characters: roster.map((c) => ({ label: c.displayName, current: c.id === selection.characterId })),
    secondaryLabel: `副武器：${secondaryName}（點擊切換）`,
  };
  const currentIndex = () => roster.findIndex((c) => c.id === selection.characterId);
  /** The pause chip under a point, as its action. */
  const chipAt = (x: number, y: number): (() => void) | null => {
    if (modes.current !== 'PAUSED' || !hud.pause) return null;
    const at = hud.pause.characters.findIndex((r) => inRect(r, x, y));
    if (at >= 0) return () => switchCharacter(at);
    return inRect(hud.pause.secondary, x, y) ? switchSecondary : null;
  };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || modes.current !== 'PAUSED') return;
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (!digit) return;
    if (Number(digit) <= roster.length) switchCharacter(Number(digit) - 1);
    else if (Number(digit) === roster.length + 1) switchSecondary();
  });

  // The test scene has no mission flow: a fresh click or tap after defeat starts over.
  const restart = new DefeatRestart();
  const defeated = () => world.player.hp <= 0;
  hudCanvas.addEventListener('click', (e) => {
    const chip = chipAt(e.clientX, e.clientY);
    // A click on a chip picks it; it must not lock the pointer and start the sortie.
    if (chip) return lastPointer === 'mouse' ? chip() : undefined;
    if (!defeated() && devices.device !== 'touch') canvasClicked(pointer);
  });
  const tap = new TapToStart();
  const isLandscape = () => window.innerWidth >= window.innerHeight;
  // Touch picks a chip only when the same finger starts and ends on it.
  let chipFinger: number | null = null;
  let lastPointer = 'mouse';
  hudCanvas.addEventListener('pointerdown', (e) => {
    lastPointer = e.pointerType;
    if (e.pointerType !== 'mouse' && chipAt(e.clientX, e.clientY)) {
      chipFinger = e.pointerId;
      return;
    }
    restart.update(defeated(), performance.now());
    restart.down(e.pointerId, performance.now());
    if (e.pointerType !== 'mouse') tap.down(e.pointerId, modes.current);
  });
  hudCanvas.addEventListener('pointerup', (e) => {
    if (chipFinger === e.pointerId) {
      chipFinger = null;
      return chipAt(e.clientX, e.clientY)?.();
    }
    if (restart.up(e.pointerId)) return window.location.reload();
    if (defeated()) return;
    if (tap.up(e.pointerId, modes.current, isLandscape())) resume();
  });
  hudCanvas.addEventListener('pointercancel', (e) => {
    tap.cancel(e.pointerId);
    restart.cancel(e.pointerId);
  });
  window.addEventListener('orientationchange', pause);
  // Block browser scroll and zoom gestures over the game surface.
  hudCanvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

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
  window.addEventListener('resize', readInsets);
  document.addEventListener('pointerlockchange', () => pointerLockChanged(pointer));
  window.addEventListener('blur', pause);
  document.addEventListener('visibilitychange', () => document.hidden && pause());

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
    const frameSec = Math.min((now - last) / 1000, 0.25);
    last = now;
    restart.update(defeated(), performance.now());
    const touch = devices.device === 'touch';
    const portrait = touch && !isLandscape();
    rotateNotice.style.display = portrait ? 'flex' : 'none';
    if (portrait && modes.current === 'SORTIE') pause();
    const maxRatio = touch ? registry.tuning.touch.maxPixelRatio : 2;
    view.setMaxPixelRatio(maxRatio);
    if (modes.current === 'SORTIE') {
      clock.advance(frameSec, () => {
        if (modes.current !== 'SORTIE') return;
        const input = aimSlowdown(devices.sample(dt));
        if (input.pausePressed && defeated() && devices.device === 'gamepad') {
          if (restart.ready(performance.now())) window.location.reload();
        } else if (input.pausePressed) pause();
        else {
          simulation.step(input);
          if (shieldRefused(world.player, input, registry.tuning)) devices.touch.shieldOn = false;
        }
      });
    } else {
      const input = devices.sample(dt);
      if (devices.device === 'gamepad') {
        if (input.ammoCycle !== 0) switchCharacter(currentIndex() + input.ammoCycle);
        else if (input.abilityPressed) switchSecondary();
        else if (input.pausePressed) {
          if (!defeated()) resume();
          else if (restart.ready(performance.now())) window.location.reload();
        }
      }
    }
    view.render(world, modes.current === 'SORTIE' ? clock.alpha : 1, frameSec);
    const overlay = touch
      ? { layout: devices.layout(), controls: devices.touch, insets: devices.insets }
      : null;
    const markers = { lock: view.lock, lead: view.lead, cores: view.coreMarks };
    hud.draw(world, modes.current, view.nose, label, devices.device, maxRatio, overlay, view.threats, markers, menu);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Development handle for inspecting the running simulation.
  if (import.meta.env.DEV) {
    Object.assign(window, { __sim: { simulation, modes, emptyInput } });
  }
}

try {
  boot();
} catch (error) {
  console.error(error);
  showError('啟動失敗', [error instanceof Error ? error.message : String(error)]);
}
