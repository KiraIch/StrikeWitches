/** Canvas 2D HUD: speed, ammunition, heat, state and the pause overlay. */
import { senseContacts } from '../../stats/contacts';
import type { WorldState } from '../../app/simulation';
import { length, sub } from '../../core/math';
import type { AmmoType, GameMode, Slot } from '../../core/types';
import { coreDataOf, coreVisible, isMarked } from '../../enemy/hitbox';
import { chainMul } from '../../mission/score';
import type { Vec3 } from '../../core/math';
import { DIRECTION_SEC, Feedback, KILL_SEC, MARKER_SEC, NUMBER_MAX, NUMBER_MAX_TOUCH, NUMBER_RISE_PX, NUMBER_SEC } from './feedback';
import type { Registry } from '../../data/registry';
import type { Insets, TouchButton, TouchControls, TouchLayout } from '../../input/touch';
import type { Marker, ScreenThreat } from '../../render/scene';
import { clock, END_TEXT } from '../screens/labels';
import type { MissionData } from '../../core/types';
import { desktopPanels, enemyLineY, FIRST_BASELINE_PX, missionLineY, pauseLayout, ROW_PX, touchHud, touchPanels, type PauseLayout } from './layout';
import { COLOR, corners, icon, panel, segmentBar, shieldCells, slantBar, fontFor } from './theme';

const HELP = [
  'WASD 移動  Space / C 升降  滑鼠 視角  左 Shift Boost  X 急停  F 閃避',
  '左鍵 / J 主武器  右鍵 瞄準  Q 副武器/近戰  R 換彈  E 護盾  Esc 暫停',
  'V 固有魔法  T 鎖定/切換目標  1 / 2 / 3 彈種',
  '手把：左右搖桿  A / L3 升降  LB Boost  十字下 急停  B 閃避  RT / LT 射擊/瞄準',
  'Y 副武器  X 換彈  RB 護盾  十字上 固有魔法  R3 鎖定  十字左右 彈種  Start 繼續',
  '返回整備庫：點下方按鈕、鍵盤 H，或暫停中手把十字上',
];

const TOUCH_HELP = [
  '左側拖曳：移動    右側拖曳：視角（射擊鈕上拖曳亦可）',
  '瞄準與護盾鈕為切換，其餘按鈕按住生效',
  '點下方按鈕可返回整備庫',
];

const BUTTON_LABELS: Record<TouchButton, string> = {
  fire: '射擊',
  aim: '瞄準',
  boost: 'Boost',
  evade: '閃避',
  brake: '急停',
  reload: '換彈',
  secondary: '副武器',
  up: '升',
  down: '降',
  shield: '護盾',
  pause: '暫停',
  ability: '魔法',
  ultimate: '真斬',
  ammo: '彈種',
  lock: '鎖定',
};

const REJECT_TEXT = { mp: 'MP 不足', cooldown: '冷卻中', state: '目前無法施放', weapon: '武器不符' };
const NOTICE_SEC = 1.5;

export interface Markers {
  zone?: Marker | null;
  recon?: Marker | null;
  lock: Marker | null;
  lead: Marker | null;
  cores: readonly Marker[];
  contacts?: readonly (Marker & { distanceM: number })[];
}

export interface TouchOverlay {
  layout: TouchLayout;
  controls: TouchControls;
  insets: Insets;
}

export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private notice = { text: '', until: 0 };
  readonly feedback = new Feedback();
  /** Mission HP multiplier times difficulty, for the durability bar. */
  hpMul = 1;
  /** World point to screen, supplied by the renderer. */
  project: (p: Vec3) => Marker = () => ({ x: 0, y: 0, visible: false });
  /** Tutorial line on screen, or ''. */
  tip = '';
  /** Mission sorties word the pause screen differently and show a result banner. */
  mission: MissionData | null = null;
  /** Areas of the pause chips as last drawn, for hit testing. */
  pause: PauseLayout | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly registry: Registry,
  ) {
    this.ctx = canvas.getContext('2d')!;
  }

  notify(text: string): void {
    this.notice = { text, until: performance.now() + NOTICE_SEC * 1000 };
  }

  rejected(reason: keyof typeof REJECT_TEXT): void {
    this.notify(REJECT_TEXT[reason]);
  }

  private text(
    value: string,
    x: number,
    y: number,
    size = 16,
    color: string = COLOR.text,
    align: CanvasTextAlign = 'left',
    maxWidth?: number,
  ): void {
    const c = this.ctx;
    c.font = fontFor(value, size);
    c.textAlign = align;
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(10,20,29,0.7)';
    c.strokeText(value, x, y, maxWidth);
    c.fillStyle = color;
    c.fillText(value, x, y, maxWidth);
  }

  draw(
    world: WorldState,
    mode: GameMode,
    nose: Marker,
    loadoutLabel: string,
    device: string,
    maxPixelRatio: number,
    touch: TouchOverlay | null,
    threats: readonly ScreenThreat[],
    markers: Markers,
  ): void {
    const c = this.ctx;
    const ratio = Math.min(window.devicePixelRatio, maxPixelRatio);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) {
      this.canvas.width = Math.floor(w * ratio);
      this.canvas.height = Math.floor(h * ratio);
    }
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, h);

    this.pause = null;
    // The pause panel replaces the HUD, so text never overlaps on small windows.
    if (mode === 'PAUSED') return this.drawPause(world, w, h, !!touch);
    this.drawPanels(world, w, h, touch);
    c.strokeStyle = COLOR.text;
    c.lineWidth = 1.5;
    c.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      c.moveTo(w / 2 + dx * 6, h / 2 + dy * 6);
      c.lineTo(w / 2 + dx * 14, h / 2 + dy * 14);
    }
    c.stroke();
    if (nose.visible) {
      c.strokeStyle = COLOR.ally;
      c.beginPath();
      c.arc(nose.x, nose.y, 9, 0, Math.PI * 2);
      c.stroke();
    }

    this.drawVitals(world, w, h, touch, device);
    this.drawEnemies(world, w, h, threats, touch);
    this.drawMarkers(world, markers);
    this.drawFeedback(world, w, h, !!touch, markers.lock);
    this.drawMission(world, w, h, touch, markers.zone ?? null, markers.recon ?? null);
    this.drawSniperScope(world, w, h);
    this.drawJetGauge(world, w, h, !!touch);
    if (performance.now() < this.notice.until) this.text(this.notice.text, w / 2, h / 2 + 78, 16, COLOR.warn, 'center', w - 24);

    if (touch) {
      this.drawTouchReadouts(world, loadoutLabel, w, touch.insets);
      if (mode === 'SORTIE') this.drawTouchControls(touch, world);
    } else {
      this.drawDesktopReadouts(world, loadoutLabel, device, w, h);
    }
  }

  /** Boards go down first, so no text or marker is ever covered by one. */
  private drawPanels(world: WorldState, w: number, h: number, touch: TouchOverlay | null): void {
    const c = this.ctx;
    const p = world.player;
    if (touch) {
      const rows = (['main', 'secondary'] as Slot[]).reduce((n, slot) => n + 1 + (p.weapons[slot]?.hands.length ?? -1), 0);
      const areas = touchPanels(w, touch.insets, rows);
      panel(c, areas.info);
      panel(c, areas.vitals);
      panel(c, areas.weapons, COLOR.panel, COLOR.warn);
      if (world.mission && this.mission) panel(c, areas.supply, COLOR.panel, COLOR.ok);
      return;
    }
    const secondary = p.weapons.secondary;
    const hands = p.weapons.main.hands.length + (secondary?.hands.length ?? 0);
    const melee = !!secondary && !this.registry.weapon(secondary.weaponId).ranged;
    const areas = desktopPanels(w, h, hands, melee, !!(world.mission && this.mission));
    panel(c, areas.info);
    panel(c, areas.vitals);
    panel(c, areas.weapons, COLOR.panel, COLOR.warn);
  }

  /** Objective, waves, resupply, convoy and the result banner. */
  private drawMission(world: WorldState, w: number, h: number, touch: TouchOverlay | null, zone: Marker | null, recon: Marker | null): void {
    const state = world.mission;
    const mission = this.mission;
    if (!state || !mission) return;
    const p = world.player;
    const x = touch ? touch.insets.left + 12 : 24;
    const y = missionLineY(!!touch, touch?.insets ?? { top: 0, right: 0, bottom: 0, left: 0 });
    // Kept to the left of the pause button.
    const width = touch ? w / 2 - x - 32 : w / 2 - x;
    const alive = world.enemies.length;
    const ships = mission.convoy ? `  船 ${world.convoy.filter((s) => s.alive).length}/${mission.convoy.count}` : '';
    const { objective } = mission;
    const point = objective.reconPoints?.[state.reconIndex];
    let goal = '';
    if (objective.surviveSec) goal = `  撐過 ${clock(Math.max(0, objective.surviveSec - state.timeSec))}`;
    else if (objective.targetCount) goal = `  目標 ${Math.min(state.huntKills, objective.targetCount)}/${objective.targetCount}`;
    else if (point) {
      const [px, py, pz] = point.centerM;
      const away = Math.round(Math.hypot(p.position.x - px, p.position.y - py, p.position.z - pz));
      const scan = state.reconSec > 0 ? `掃描 ${state.reconSec.toFixed(1)}/${objective.reconDwellSec} s` : `${away} m`;
      goal = `  偵察 ${state.reconIndex + 1}/${objective.reconPoints!.length} ${scan}`;
    }
    const line =
      mission.objective.type === 'endless'
        ? `無限模式  第 ${Math.max(1, state.nextWave)} 波  分數 ${world.score?.points ?? 0}  敵 ${alive}`
        : `${clock(state.timeSec)}/${clock(mission.timeLimitSec)}  波 ${state.nextWave}/${mission.waves.length}  敵 ${alive}${ships}${goal}`;
    this.text(line, x, y, 12, COLOR.text, 'left', width);
    const [zx, zy, zz] = mission.resupplyZone.centerM;
    const range = Math.round(Math.hypot(p.position.x - zx, p.position.y - zy, p.position.z - zz));
    const supply =
      state.dwellSec > 0
        ? `補給中 ${state.dwellSec.toFixed(1)}/${mission.resupplyZone.dwellSec} s`
        : state.usesLeft > 0 ? `補給區 ${range} m（剩 ${state.usesLeft}）` : '補給已用盡';
    // The touch readouts fill the next rows, so the supply line sits below the vitals there.
    this.text(supply, x, touch ? y + 148 : y + 20, 12, COLOR.ok, 'left', touch ? 150 : width);
    if (zone?.visible && state.usesLeft > 0) {
      corners(this.ctx, zone.x, zone.y - 4, 16, COLOR.ok);
      this.text('補給', zone.x, zone.y, 12, COLOR.ok, 'center');
    }
    if (recon?.visible && point) {
      corners(this.ctx, recon.x, recon.y - 4, 16, COLOR.text);
      this.text('偵察', recon.x, recon.y, 12, COLOR.text, 'center');
    }
    if (p.chillSec > 0) this.text(`結霜：推力 ${Math.round(p.chillMul * 100)}%`, w / 2, h / 2 + 96, 14, '#bfe8ff', 'center', w - 24);
    const result = state.result;
    if (result) {
      this.text(
        result.success ? `任務成功 · 評價 ${result.rank}` : `任務失敗：${END_TEXT[result.reason]}`,
        w / 2, h / 2 - 40, 24, result.success ? COLOR.ok : COLOR.danger, 'center', w - 24,
      );
    }
  }

  private drawPause(world: WorldState, w: number, h: number, touch: boolean): void {
    const c = this.ctx;
    const help = touch ? TOUCH_HELP : HELP;
    const layout = pauseLayout(w, h, help.length);
    this.pause = layout;
    c.fillStyle = 'rgba(10,20,29,0.6)';
    c.fillRect(0, 0, w, h);
    const boardW = Math.min(720, w - 16);
    const boardY = Math.max(4, layout.titleY - 28);
    panel(c, { x: (w - boardW) / 2, y: boardY, w: boardW, h: Math.min(h - 4, layout.back.y + layout.back.h + 10) - boardY });
    const defeated = world.player.hp <= 0;
    const title = defeated && !this.mission
      ? '撤退 — 點擊返回整備庫'
      : touch
        ? '暫停 — 點擊畫面開始'
        : '暫停 — 點擊畫面或按手把 Start 開始';
    this.text(title, w / 2, layout.titleY, touch ? 20 : 22, COLOR.text, 'center', w - 24);
    help.forEach((line, i) => this.text(line, w / 2, layout.lineY[i]!, 13, COLOR.text, 'center', w - 24));
    const r = layout.back;
    panel(c, r, COLOR.raised);
    this.text(this.mission ? '放棄任務，返回整備庫' : '返回整備庫', r.x + r.w / 2, r.y + r.h / 2 + 5, 14, COLOR.text, 'center', r.w - 12);
  }

  private drawMarkers(world: WorldState, { lock, lead, cores, contacts }: Markers): void {
    const c = this.ctx;
    const diamond = (x: number, y: number, r: number, color: string) => {
      c.strokeStyle = color;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(x, y - r);
      c.lineTo(x + r, y);
      c.lineTo(x, y + r);
      c.lineTo(x - r, y);
      c.closePath();
      c.stroke();
    };
    for (const contact of contacts ?? []) {
      if (!contact.visible) continue;
      diamond(contact.x, contact.y, 7, COLOR.ally);
      this.text(`${Math.round(contact.distanceM)} m`, contact.x, contact.y + 18, 11, COLOR.ally, 'center');
    }
    for (const core of cores) {
      if (!core.visible) continue;
      diamond(core.x, core.y, 10, COLOR.danger);
      this.text('核心', core.x, core.y - 14, 11, COLOR.danger, 'center');
    }
    const enemy = world.enemies.find((e) => e.actorId === world.player.lockTargetId);
    if (enemy && lock?.visible) {
      corners(c, lock.x, lock.y, 16, COLOR.focus);
      const d = Math.round(length(sub(enemy.position, world.player.position)));
      const state = enemy.attack ? '攻擊中' : { APPROACH: '接近', ENGAGE: '交戰', REPOSITION: '轉移' }[enemy.aiState];
      this.text(`${d} m ${state}`, lock.x, lock.y + 30, 11, COLOR.focus, 'center');
    }
    if (lead?.visible) {
      c.strokeStyle = COLOR.focus;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(lead.x, lead.y, 6, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private drawSniperScope(world: WorldState, w: number, h: number): void {
    const p = world.player;
    if (!p.sniperMode) return;
    const c = this.ctx;
    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.min(w, h) * 0.4;
    c.save();
    // Circular optical scope vignette
    c.fillStyle = 'rgba(4, 10, 16, 0.72)';
    c.beginPath();
    c.rect(0, 0, w, h);
    c.arc(cx, cy, radius, 0, Math.PI * 2, true);
    c.fill();
    // Outer lens ring
    c.strokeStyle = p.abilityActiveTimer > 0 ? '#72e6d8' : 'rgba(210, 235, 250, 0.75)';
    c.lineWidth = p.abilityActiveTimer > 0 ? 3 : 2;
    c.beginPath();
    c.arc(cx, cy, radius, 0, Math.PI * 2);
    c.stroke();
    // Ballistic stabilization ring when Bullet Time / ability runs
    if (p.abilityActiveTimer > 0) {
      c.strokeStyle = 'rgba(114, 230, 216, 0.65)';
      c.lineWidth = 1.5;
      c.setLineDash([8, 6]);
      c.beginPath();
      c.arc(cx, cy, radius * 0.72, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
    }
    // Mil-dot crosshairs
    c.strokeStyle = 'rgba(220, 245, 255, 0.65)';
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(cx - radius, cy);
    c.lineTo(cx + radius, cy);
    c.moveTo(cx, cy - radius);
    c.lineTo(cx, cy + radius);
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const d = i * (radius * 0.14);
      c.moveTo(cx + d, cy - 5);
      c.lineTo(cx + d, cy + 5);
      c.moveTo(cx - 5, cy + d);
      c.lineTo(cx + 5, cy + d);
    }
    c.stroke();
    c.restore();
    // Zoom & rangefinder labels
    const target = world.enemies.find((e) => e.actorId === p.lockTargetId);
    const dist = target ? `${Math.round(length(sub(target.position, p.position)))} m` : '--- m';
    this.text('狙擊 3.2×', cx - radius + 12, cy - radius + 24, 12, COLOR.ally);
    this.text(`測距 ${dist}`, cx + radius - 12, cy - radius + 24, 12, p.aimAssistActive ? COLOR.ok : COLOR.text, 'right');
    if (p.abilityActiveTimer > 0) {
      this.text(`彈道安定 ${p.abilityActiveTimer.toFixed(1)} s`, cx, cy + radius - 18, 13, '#72e6d8', 'center');
    }
  }

  private drawJetGauge(world: WorldState, w: number, h: number, touch: boolean): void {
    const p = world.player;
    if (p.jetHeat <= 0 && p.jetFaultSec <= 0) return;
    const c = this.ctx;
    const gw = 160;
    const gx = w / 2 - gw / 2;
    const gy = touch ? 104 : h - 42;
    c.fillStyle = 'rgba(10, 20, 29, 0.72)';
    c.fillRect(gx - 4, gy - 16, gw + 8, 28);
    const ratio = Math.min(1, Math.max(0, p.jetHeat / 100));
    const color = p.jetFaultSec > 0 ? COLOR.danger : p.jetHeat >= 75 ? COLOR.warn : COLOR.ally;
    c.fillStyle = color;
    c.fillRect(gx, gy, gw * ratio, 7);
    const label =
      p.jetFaultSec > 0
        ? `✖ 引擎故障 降速 ${p.jetFaultSec.toFixed(1)}s`
        : p.jetHeat >= 75
          ? `⚠ 過熱危險 ${Math.round(p.jetHeat)}%`
          : `引擎溫度 ${Math.round(p.jetHeat)}%`;
    this.text(label, w / 2, gy - 4, 11, color, 'center');
  }

  /** Name, then what stops a cast right now or how long it still runs. */
  private abilityText(world: WorldState): string {
    const p = world.player;
    const { ability } = this.registry.character(p.defId);
    if (p.abilityActiveTimer > 0) {
      const sense = p.sense;
      const found = sense ? `・偵測 ${senseContacts(world.enemies, p.position, sense).length}` : '';
      return `${ability.displayName} 生效 ${p.abilityActiveTimer.toFixed(1)} s${found}`;
    }
    if (p.abilityCooldown > 0) return `${ability.displayName} 冷卻 ${p.abilityCooldown.toFixed(1)} s`;
    return `${ability.displayName} 可用`;
  }

  /** HP, MP, shield and exhaustion. State is always written out, not only coloured. */
  private drawVitals(world: WorldState, w: number, h: number, touch: TouchOverlay | null, device: string): void {
    const p = world.player;
    const mpMax = this.registry.character(p.defId).mpMax;
    const x = touch ? touch.insets.left + 12 : 24;
    const y = touch ? touch.insets.top + 94 : h - 140;
    const width = touch ? 100 : 200;
    const c = this.ctx;
    segmentBar(c, x, y, width, p.hp / p.hpMax, COLOR.danger);
    this.text(`HP ${Math.ceil(p.hp)}`, x + width + 8, y + 9, 12);
    slantBar(c, x, y + 16, width, p.mp / mpMax, p.exhausted ? COLOR.warn : COLOR.ally);
    this.text(`MP ${Math.floor(p.mp)}`, x + width + 8, y + 25, 12);
    const cells = p.shieldLock > 0 ? 0 : { DOWN: 0, DEPLOYING: 3, UP: 6 }[p.shieldState];
    shieldCells(c, x, y + 26, cells, p.shieldLock > 0 ? COLOR.warn : COLOR.ally);
    const shield =
      p.shieldLock > 0
        ? `護盾鎖定 ${p.shieldLock.toFixed(1)} s`
        : { DOWN: '護盾收起', DEPLOYING: '護盾展開中', UP: '護盾展開' }[p.shieldState];
    const load = { SAFE: '安全', WARNING: '警告', OVERLOAD: '過載' }[p.derived.loadState];
    this.text(`${shield}   魔力負載 ${load}`, x, y + 43, 12, p.derived.loadState === 'SAFE' ? COLOR.text : COLOR.warn, 'left', touch ? 156 : 360);
    const restart = device === 'gamepad' ? '按 Start 重新開始' : '點擊重新開始';
    if (p.hp <= 0 && !this.mission) this.text(`撤退 — ${restart}`, w / 2, h / 2 + 50, 22, COLOR.danger, 'center', w - 24);
    else if (p.exhausted) this.text('魔力枯竭：失速中', w / 2, h / 2 + 50, 20, COLOR.warn, 'center', w - 24);
  }

  /** Enemy status line and arrows toward attacks that are off screen. */
  private drawEnemies(
    world: WorldState,
    w: number,
    h: number,
    threats: readonly ScreenThreat[],
    touch: TouchOverlay | null,
  ): void {
    const c = this.ctx;
    const p = world.player;
    const lineY = enemyLineY(!!touch, touch?.insets ?? { top: 0, right: 0, bottom: 0, left: 0 });
    world.enemies.filter((e) => !e.disguised).slice(0, touch ? 2 : 3).forEach((e, i) => {
      const data = this.registry.enemy(e.defId);
      const distance = Math.round(Math.hypot(e.position.x - p.position.x, e.position.y - p.position.y, e.position.z - p.position.z));
      const core = !e.core
        ? '無核心'
        : coreVisible(data, e, world.simTime)
          ? `${isMarked(e, world.simTime) ? '核心標記' : '核心露出'} ${Math.ceil(e.core.hp)}`
          : '核心隱藏';
      const broken = e.plates.filter((plate) => plate.state === 'BROKEN').length;
      this.text(`${data.displayName}  ${distance} m  ${core}  破損 ${broken}/${e.plates.length}`, w / 2, lineY + i * 18, 12, COLOR.danger, 'center', w * 0.5);
    });
    const glyph = { beam: '●', bolt: '▲', rocket: '◆', cone: '▽' };
    for (const threat of threats) {
      if (threat.onScreen) {
        if (threat.phase === 'ACTIVE') continue;
        this.text(glyph[threat.kind], threat.x, threat.y - 22, 14, COLOR.danger, 'center');
        if (threat.phase === 'CHARGE') this.ring(threat.x, threat.y, 10 + threat.etaSec * 30);
        continue;
      }
      const angle = Math.atan2(threat.y, threat.x);
      const radius = Math.min(w, h) * 0.32;
      c.save();
      c.translate(w / 2 + Math.cos(angle) * radius, h / 2 + Math.sin(angle) * radius);
      c.rotate(angle);
      c.fillStyle = COLOR.danger;
      c.beginPath();
      c.moveTo(14, 0);
      c.lineTo(-8, -9);
      c.lineTo(-8, 9);
      c.closePath();
      c.fill();
      c.restore();
      const gx = w / 2 + Math.cos(angle) * (radius - 24);
      const gy = h / 2 + Math.sin(angle) * (radius - 24);
      this.text(glyph[threat.kind], gx, gy + 5, 14, COLOR.danger, 'center');
      if (threat.phase === 'CHARGE') this.ring(gx, gy, 10 + threat.etaSec * 30);
    }
  }

  private ring(x: number, y: number, r: number): void {
    const c = this.ctx;
    c.strokeStyle = COLOR.danger;
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.stroke();
  }

  /** Hit and kill markers, damage numbers and directions, chain, low HP and the locked enemy's bar. */
  private drawFeedback(world: WorldState, w: number, h: number, touch: boolean, lock: Marker | null): void {
    const c = this.ctx;
    const f = this.feedback;
    const now = performance.now() / 1000;
    f.maxNumbers = touch ? NUMBER_MAX_TOUCH : NUMBER_MAX;
    f.prune(now);
    const line = (x1: number, y1: number, x2: number, y2: number) => {
      c.beginPath();
      c.moveTo(x1, y1);
      c.lineTo(x2, y2);
      c.stroke();
    };
    c.strokeStyle = COLOR.text;
    c.lineWidth = 2;
    if (f.marker) {
      const { kind } = f.marker;
      const r = 10 + 6 * (1 - (f.marker.until - now) / MARKER_SEC);
      const at = (a: number, d: number) => [w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d] as const;
      if (kind === 'core') {
        const p = [0, 1, 2, 3, 4].map((i) => at((i * Math.PI) / 2, r + 6));
        for (let i = 0; i < 4; i++) line(...p[i]!, ...p[i + 1]!);
      } else {
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i * Math.PI) / 2;
          if (kind === 'glance') line(...at(a - 0.2, r + 3), ...at(a + 0.2, r + 3));
          else line(...at(a, r), ...at(a, r + 7));
          if (kind === 'pierce') line(...at(a + 0.18, r), ...at(a + 0.12, r + 7));
        }
      }
    }
    if (f.kill) {
      if (now - f.kill.born < KILL_SEC) {
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          line(w / 2 + Math.cos(a) * 18, h / 2 + Math.sin(a) * 18, w / 2 + Math.cos(a) * 30, h / 2 + Math.sin(a) * 30);
        }
      }
      this.text(`擊破 ＋${f.kill.name}`, w / 2, h / 2 - 48, 14, COLOR.warn, 'center');
    }
    const tag = { pierce: '貫', glance: '彈', core: '核', normal: '' };
    for (const n of f.numbers) {
      const at = this.project(n.position);
      const amount = Math.round(n.amount);
      if (!at.visible || amount === 0) continue;
      const rise = (NUMBER_RISE_PX * (now - n.born)) / NUMBER_SEC;
      this.text(`${amount}${tag[n.kind]}`, at.x, at.y - Math.min(rise, NUMBER_RISE_PX), 14, n.kind === 'core' ? COLOR.danger : COLOR.text, 'center');
    }
    c.strokeStyle = COLOR.danger;
    c.lineWidth = 5;
    const arc = (20 * Math.PI) / 180;
    for (const d of f.directions) {
      c.globalAlpha = Math.max(0, 1 - (now - d.born) / DIRECTION_SEC);
      c.beginPath();
      c.arc(w / 2, h / 2, Math.min(w, h) * 0.24, d.angle - arc, d.angle + arc);
      c.stroke();
    }
    c.globalAlpha = 1;
    const p = world.player;
    if (p.hp > 0 && p.hp < p.hpMax * 0.3) {
      c.strokeStyle = COLOR.danger;
      c.lineWidth = 8;
      c.strokeRect(4, 4, w - 8, h - 8);
      this.text('體力低下', w / 2, h / 2 + 120, 16, '#ffb0b0', 'center');
    }
    const score = world.score;
    if (score && score.chain > 0) {
      const x = w - 24;
      const y = h * 0.45;
      const k = this.registry.tuning.score;
      this.text(`連擊 ${score.chain}  ×${chainMul(this.registry.tuning, score.chain).toFixed(2)}`, x, y, 16, COLOR.warn, 'right');
      c.fillStyle = COLOR.warn;
      c.fillRect(x - 100, y + 6, 100 * Math.min(1, score.chainTimer / k.chainWindowSec), 4);
    }
    if (this.tip) this.text(this.tip, w / 2, h * 0.3, 16, '#c8f0ff', 'center', w - 32);
    const enemy = world.enemies.find((e) => e.actorId === p.lockTargetId);
    if (!enemy || !lock?.visible) return;
    const data = this.registry.enemy(enemy.defId);
    let ratio: number;
    const core = enemy.core && coreVisible(data, enemy, world.simTime) ? coreDataOf(data, enemy) : null;
    if (core) ratio = enemy.core!.hp / (core.hp * this.hpMul);
    else {
      const open = enemy.plates.map((plate, i) => (plate.state === 'BROKEN' ? 1 : plate.hp / (data.plates[i]!.hp * this.hpMul)));
      ratio = Math.min(1, ...open);
    }
    const bx = lock.x - 24;
    const by = lock.y + 36;
    c.fillStyle = 'rgba(0,0,0,0.6)';
    c.fillRect(bx, by, 48, 4);
    c.fillStyle = core ? '#ff5060' : '#d0d8e0';
    c.fillRect(bx, by, 48 * Math.max(0, Math.min(1, ratio)), 4);
    if (!core) return;
    c.fillStyle = COLOR.text;
    for (const phase of data.phases ?? []) if (phase.coreStage === enemy.coreStage) c.fillRect(bx + 48 * Math.min(1, phase.coreHpBelow) - 1, by - 2, 2, 8);
  }

  private ammoName(id: AmmoType): string {
    // The full names are long; the part before a bracket is enough on the HUD.
    return this.registry.ammo(id).displayName.split('（')[0]!;
  }

  private meleeText(world: WorldState, cost: number): string {
    const strike = this.strikeText(world);
    return strike ? `${strike}  ${this.swingText(world, cost)}` : this.swingText(world, cost);
  }

  /** Name and uses left of the limited strike, or ''. */
  private strikeText({ player }: WorldState): string {
    const state = player.ultimate;
    const data = player.weapons.secondary && this.registry.weapon(player.weapons.secondary.weaponId).ultimate;
    if (!state || !data) return '';
    return state.chargeSec > 0 ? `${data.displayName} 蓄力 ${state.chargeSec.toFixed(1)} s` : `${data.displayName} ×${state.usesLeft}`;
  }

  private swingText(world: WorldState, cost: number): string {
    const swing = world.player.weapons.secondary?.swingTimer ?? 0;
    return world.player.lunge ? '突進中' : swing > 0 ? '揮擊中' : `近戰 MP ${cost}`;
  }

  private speedKmh(world: WorldState): number {
    return Math.round(length(world.player.velocity) * this.registry.tuning.flight.displayKmhPerMps);
  }

  /** Readouts stay in the top corners so both thumbs have the bottom half. */
  private drawTouchReadouts(world: WorldState, loadoutLabel: string, w: number, insets: Insets): void {
    const c = this.ctx;
    const t = this.registry.tuning;
    const p = world.player;
    const rows = (['main', 'secondary'] as Slot[]).reduce((n, slot) => n + 1 + (p.weapons[slot]?.hands.length ?? -1), 0);
    const areas = touchHud(w, insets, rows);
    const left = areas.left.x;
    const top = insets.top;
    const half = areas.left.w;
    const cooldown = p.evadeCooldown > 0 ? `${p.evadeCooldown.toFixed(1)} s` : '可用';
    // A mission uses this row for its own status.
    if (!world.mission) this.text(loadoutLabel, left, top + 18, 12, COLOR.text, 'left', half);
    this.text(`${this.speedKmh(world)} km/h`, left, top + 46, 24);
    this.text(`高度 ${Math.round(p.position.y)} m   ${p.flightState}`, left, top + 66, 13);
    this.text(`閃避 ${cooldown}   ${this.abilityText(world)}`, left, top + 84, 13, COLOR.text, 'left', half);

    const right = w - insets.right - 12;
    const rightWidth = areas.right.w;
    let y = top + FIRST_BASELINE_PX;
    for (const slot of ['main', 'secondary'] as Slot[]) {
      const state = p.weapons[slot];
      if (!state) continue;
      const weapon = this.registry.weapon(state.weaponId);
      if (!weapon.ranged) {
        this.text(`${weapon.displayName}  ${this.meleeText(world, weapon.melee!.mpPerSwing)}`, right, y, 12, COLOR.dim, 'right', rightWidth);
        y += ROW_PX;
        continue;
      }
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${state.reserveMags}`;
      this.text(`${weapon.displayName} ${this.ammoName(state.ammoType)}  ${reload}`, right, y, 12, COLOR.text, 'right', rightWidth);
      y += ROW_PX;
      for (const gun of state.hands) {
        const status = gun.overheated ? '過熱 ' : '';
        this.text(`${status}${gun.rounds}`, right, y, 16, gun.overheated ? COLOR.danger : COLOR.text, 'right');
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(right - 200, y - 9, 110, 6);
        c.fillStyle = gun.overheated ? COLOR.danger : COLOR.warn;
        c.fillRect(right - 200, y - 9, (110 * gun.heat) / t.combat.heatMax, 6);
        y += ROW_PX;
      }
    }
  }

  private drawTouchControls({ layout, controls }: TouchOverlay, world: WorldState): void {
    const p = world.player;
    const melee = p.weapons.secondary && this.registry.weapon(p.weapons.secondary.weaponId).melee;
    const labels: Record<TouchButton, string> = {
      ...BUTTON_LABELS,
      secondary: melee ? '近戰' : BUTTON_LABELS.secondary,
      ultimate: `真斬 ${p.ultimate?.usesLeft ?? 0}`,
      ammo: this.ammoName(p.weapons.main.ammoType),
      ability: p.abilityCooldown > 0 ? `${Math.ceil(p.abilityCooldown)} s` : BUTTON_LABELS.ability,
    };
    const c = this.ctx;
    const circle = (x: number, y: number, r: number, fill: string, line: string = COLOR.line) => {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = line;
      c.lineWidth = 1.5;
      c.stroke();
    };
    const held = controls.heldButtons();
    c.textBaseline = 'middle';
    for (const [name, b] of Object.entries(layout.buttons) as [TouchButton, TouchLayout['buttons'][TouchButton]][]) {
      const down = held.has(name);
      circle(b.x, b.y, b.r, down ? 'rgba(114,214,208,0.6)' : 'rgba(10,20,29,0.5)', down ? COLOR.ally : COLOR.line);
      // Small buttons carry the word only.
      const small = b.r < 24;
      if (!small) icon(c, name, b.x, b.y - b.r * 0.22, b.r * 0.34, down ? COLOR.text : COLOR.ally);
      this.text(labels[name], b.x, small ? b.y : b.y + b.r * 0.48, small ? 13 : 12, COLOR.text, 'center', b.r * 1.7);
    }
    c.textBaseline = 'alphabetic';
    const { r } = layout.stickHome;
    const stick = controls.stickView(r) ?? { ...layout.stickHome, dx: 0, dy: 0 };
    circle(stick.x, stick.y, r, 'rgba(10,20,29,0.3)');
    circle(stick.x + stick.dx, stick.y + stick.dy, r * 0.45, 'rgba(114,214,208,0.45)', COLOR.ally);
  }

  private drawDesktopReadouts(world: WorldState, loadoutLabel: string, device: string, w: number, h: number): void {
    const c = this.ctx;
    const t = this.registry.tuning;
    const p = world.player;
    this.text(`${this.speedKmh(world)} km/h`, 24, h - 72, 30);
    this.text(`高度 ${Math.round(p.position.y)} m   ${p.flightState}`, 24, h - 44);
    const cooldown = p.evadeCooldown > 0 ? `${p.evadeCooldown.toFixed(1)} s` : '可用';
    this.text(`閃避 ${cooldown}   ${this.abilityText(world)}`, 24, h - 20);

    let y = h - 24;
    for (const slot of ['secondary', 'main'] as Slot[]) {
      const state = p.weapons[slot];
      if (!state) continue;
      const weapon = this.registry.weapon(state.weaponId);
      if (!weapon.ranged) {
        this.text(`${weapon.displayName}  ${this.meleeText(world, weapon.melee!.mpPerSwing)}`, w - 24, y, 14, COLOR.dim, 'right', Math.min(336, w / 2 - 48));
        y -= 24;
        continue;
      }
      [...state.hands].reverse().forEach((gun) => {
        const heat = gun.heat / t.combat.heatMax;
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(w - 224, y - 10, 200, 8);
        c.fillStyle = gun.overheated ? COLOR.danger : COLOR.warn;
        c.fillRect(w - 224, y - 10, 200 * heat, 8);
        const status = gun.overheated ? '  過熱' : '';
        this.text(`${gun.rounds}${status}  熱量 ${Math.round(gun.heat)}`, w - 24, y - 18, 18, COLOR.text, 'right');
        y -= 44;
      });
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${state.reserveMags}`;
      this.text(`${weapon.displayName} ${this.ammoName(state.ammoType)}  ${reload}`, w - 24, y, 15, COLOR.text, 'right', Math.min(336, w / 2 - 48));
      y -= 32;
    }

    const hits = world.targets.reduce((n, target) => n + target.hits, 0);
    this.text(loadoutLabel, 24, 30, 14, COLOR.text, 'left', Math.min(536, w / 2 - 48));
    const drill = world.mission ? '' : `固定靶命中 ${hits}   `;
    this.text(`TWR ${p.derived.twr.toFixed(2)}   ${drill}輸入：${device}`, 24, 52, 14);
  }
}
