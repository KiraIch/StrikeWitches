/** Canvas 2D HUD: speed, ammunition, heat, state and the pause overlay. */
import { senseContacts } from '../../stats/contacts';
import type { WorldState } from '../../app/simulation';
import { length, sub } from '../../core/math';
import type { AmmoType, EnemyState, FlightState, GameMode, Slot } from '../../core/types';
import { boundingRadius, coreDataOf, coreVisible, isMarked } from '../../enemy/hitbox';
import { chainMul } from '../../mission/score';
import type { Vec3 } from '../../core/math';
import { DIRECTION_SEC, Feedback, KILL_SEC, MARKER_SEC, NUMBER_MAX, NUMBER_MAX_TOUCH, NUMBER_RISE_PX, NUMBER_SEC } from './feedback';
import type { Registry } from '../../data/registry';
import { jetFaultThreshold } from '../../flight/flight';
import { NO_INSETS, type Circle, type Insets, type TouchButton, type TouchControls, type TouchLayout } from '../../input/touch';
import type { Marker, ScreenThreat } from '../../render/scene';
import { clock, END_TEXT } from '../screens/labels';
import type { JetEngineData, MissionData } from '../../core/types';
import { abilityGuide } from '../abilityGuide';
import { adviceBaseline, adviceBoards, adviceColumn, centreColumn, desktopPanels, enemyLineY, FIRST_BASELINE_PX, missionLineY, pauseLayout, ROW_PX, touchHud, touchPanels, wrapLines, freeBaseline, type PauseLayout, type Rect } from './layout';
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
  '右上小圖示：換彈、彈種、急停、鎖定；上方暫停鈕可看本說明',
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
const FLIGHT_TEXT: Record<FlightState, string> = { CRUISE: '巡航', BOOST: '加速', BRAKE: '急停', EVADE: '閃避', STALL: '失速', DEFEATED: '撤退' };
const PLATE_COLOR = { INTACT: '#7E93A8', CRACKED: COLOR.warn, BROKEN: '#FF6B6255', REGENERATING: COLOR.text } as const;
/** Enemy tags on screen at once, and how far away they still show. */
const TAG_MAX = 5;
const TAG_MAX_TOUCH = 3;
const TAG_RANGE_M = 2600;
const NOTICE_SEC = 1.5;
const HINT_SEC = 7;
const GAIN_SEC = 1.8;
/** Pickup markers on screen at once, and how far away they still show. */
const PICKUP_MARKS = 4;
const PICKUP_RANGE_M = 900;

export interface Markers {
  zone?: Marker | null;
  recon?: Marker | null;
  checkpoint?: Marker | null;
  rival?: Marker | null;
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

/** Heat left below the fault threshold when the gauge starts warning. */
const JET_WARN_MARGIN = 10;

/** Gauge warning point of the flown engine; wear lowers it together with the fault threshold. */
export const jetWarnHeat = (jet: JetEngineData | undefined, wear?: number): number =>
  (jet ? jetFaultThreshold(jet, wear) : 75) - JET_WARN_MARGIN;

export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private notice = { text: '', until: 0 };
  /** Advice on new enemy types, shown one after another. */
  private readonly hints: { text: string; until: number }[] = [];
  private gained = { text: '', until: 0 };
  readonly feedback = new Feedback();
  /** Mission HP multiplier times difficulty, for the durability bar. */
  hpMul = 1;
  /** Engine of the flown striker, for the overheat warning. */
  jetEngine?: JetEngineData;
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

  hint(text: string): void {
    this.hints.push({ text, until: 0 });
  }

  /** Boxes of the field labels drawn this frame. */
  private readonly labels: Rect[] = [];

  /** A small line at the chain counter: pickups and chain pay. */
  gain(text: string): void {
    this.gained = { text, until: performance.now() + GAIN_SEC * 1000 };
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
    if (mode === 'PAUSED') return this.drawPause(world, w, h, !!touch, device);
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
    const listEnd = this.drawEnemies(world, w, h, threats, touch);
    this.labels.length = 0;
    this.drawMarkers(world, markers);
    this.drawTags(world, !!touch);
    this.drawFeedback(world, w, h, touch, markers.lock);
    const danger = this.drawField(world, w, h, touch);
    // Advice waits while a blast is about to go off.
    if (!danger) this.drawAdvice(w, listEnd, touch);
    this.drawMission(world, w, h, touch, markers.zone ?? null, markers.recon ?? null, markers.checkpoint ?? null, markers.rival ?? null);
    this.drawSniperScope(world, w, h);
    this.drawJetGauge(world, w, h, touch);
    if (performance.now() < this.notice.until) this.text(this.notice.text, w / 2, h / 2 + 78, 16, COLOR.warn, 'center', w - 24);

    if (touch) {
      this.drawTouchReadouts(world, loadoutLabel, w, touch.insets);
      if (mode === 'SORTIE') this.drawTouchControls(touch, world);
    } else {
      this.drawDesktopReadouts(world, loadoutLabel, w, h);
    }
  }

  /** One row per weapon name and one per gun; a blade has no ammunition row. */
  private weaponRows(p: WorldState['player']): number {
    return (['main', 'secondary'] as Slot[]).reduce((n, slot) => {
      const state = p.weapons[slot];
      return state ? n + 1 + (this.registry.weapon(state.weaponId).ranged ? state.hands.length : 0) : n;
    }, 0);
  }

  /** Boards go down first, so no text or marker is ever covered by one. */
  private drawPanels(world: WorldState, w: number, h: number, touch: TouchOverlay | null): void {
    const c = this.ctx;
    const p = world.player;
    if (touch) {
      const rows = this.weaponRows(p);
      const areas = touchPanels(w, touch.insets, rows);
      panel(c, areas.info);
      panel(c, areas.vitals);
      panel(c, areas.weapons, COLOR.panel, COLOR.warn);
      if (world.mission && this.mission) panel(c, areas.supply, COLOR.panel, COLOR.ok);
      return;
    }
    const secondary = p.weapons.secondary;
    const melee = !!secondary && !this.registry.weapon(secondary.weaponId).ranged;
    const gunSlots = secondary && !melee ? [p.weapons.main, secondary] : [p.weapons.main];
    const hands = gunSlots.reduce((n, state) => n + state.hands.length, 0);
    const areas = desktopPanels(w, h, hands, melee, !!(world.mission && this.mission), gunSlots.length);
    panel(c, areas.info);
    panel(c, areas.vitals);
    panel(c, areas.weapons, COLOR.panel, COLOR.warn);
  }

  /** Objective, waves, resupply, convoy and the result banner. */
  private drawMission(
    world: WorldState,
    w: number,
    h: number,
    touch: TouchOverlay | null,
    zone: Marker | null,
    recon: Marker | null,
    checkpoint: Marker | null,
    rivalMarker: Marker | null,
  ): void {
    const state = world.mission;
    const mission = this.mission;
    if (!state || !mission) return;
    const p = world.player;
    const x = touch ? touch.insets.left + 12 : 24;
    const y = missionLineY(!!touch, touch?.insets ?? { top: 0, right: 0, bottom: 0, left: 0 });
    // Kept to the left of the pause button.
    const width = touch ? touchHud(w, touch.insets, 1).left.w : desktopPanels(w, h, 1, false, true).info.w - 24;
    const alive = world.enemies.filter((e) => !e.optional).length;
    const ships = mission.convoy ? `  船 ${world.convoy.filter((s) => s.alive).length}/${mission.convoy.count}` : '';
    const { objective } = mission;
    const point = objective.reconPoints?.[state.reconIndex];
    const gate = objective.checkpoints?.[state.raceIndex ?? 0];
    let goal = '';
    if (objective.surviveSec) goal = `  撐過 ${clock(Math.max(0, objective.surviveSec - state.timeSec))}`;
    else if (objective.targetCount) goal = `  目標 ${Math.min(state.huntKills, objective.targetCount)}/${objective.targetCount}`;
    else if (point) {
      const [px, py, pz] = point.centerM;
      const away = Math.round(Math.hypot(p.position.x - px, p.position.y - py, p.position.z - pz));
      const scan = state.reconSec > 0 ? `掃描 ${state.reconSec.toFixed(1)}/${objective.reconDwellSec} s` : `${away} m`;
      goal = `  偵察 ${state.reconIndex + 1}/${objective.reconPoints!.length} ${scan}`;
    } else if (objective.type === 'race' && gate) {
      const [gx, gy, gz] = gate.centerM;
      const away = Math.round(Math.hypot(p.position.x - gx, p.position.y - gy, p.position.z - gz));
      goal = `  檢查點 ${Math.min((state.raceIndex ?? 0) + 1, objective.checkpoints!.length)}/${objective.checkpoints!.length}  ${away} m`;
    }
    if (state.bounty?.state === 'active') goal += `  金紋目標 ${Math.ceil(state.bounty.timeLeft)} s`;
    const rival = state.rival;
    const rivalName = rival ? this.registry.character(rival.characterId).displayName : '';
    const line =
      mission.objective.type === 'endless'
        ? `無限模式  第 ${Math.max(1, state.nextWave)} 波  分數 ${world.score?.points ?? 0}  敵 ${alive}`
        : objective.type === 'race' && rival
          ? `${clock(state.timeSec)}${goal}  ${rivalName} ${Math.min(rival.checkpointIndex, objective.checkpoints!.length)}/${objective.checkpoints!.length}`
          : `${clock(state.timeSec)}  波 ${state.nextWave}/${mission.waves.length}  敵 ${alive}${ships}${goal}`;
    this.text(line, x, y, 12, COLOR.text, 'left', width);
    if (objective.type === 'race' && rival) {
      const fault = rival.phase === 'fault' ? '（試製機過熱失速！）' : '';
      const dist = Math.round(length(sub(rival.position, p.position)));
      const status = `${rivalName} 距 ${dist} m${fault}`;
      this.text(status, x, touch ? y + 150 : y + 20, 12, rival.phase === 'fault' ? COLOR.warn : COLOR.focus, 'left', touch ? 190 : width);
      if (checkpoint?.visible && gate) {
        corners(this.ctx, checkpoint.x, checkpoint.y - 4, 18, COLOR.focus);
        this.text(`檢查點 ${(state.raceIndex ?? 0) + 1}`, checkpoint.x, checkpoint.y - 24, 12, COLOR.focus, 'center');
      }
      if (rivalMarker?.visible) {
        this.chevron(rivalMarker.x, rivalMarker.y - 14, 6, COLOR.warn);
        this.label(`${rivalName}${rival.phase === 'fault' ? ' 過熱' : ''}`, rivalMarker.x, 12, COLOR.warn, [rivalMarker.y - 24, rivalMarker.y + 18]);
      }
    } else {
      const [zx, zy, zz] = mission.resupplyZone.centerM;
      const range = Math.round(Math.hypot(p.position.x - zx, p.position.y - zy, p.position.z - zz));
      const supply =
        state.dwellSec > 0
          ? `補給中 ${state.dwellSec.toFixed(1)}/${mission.resupplyZone.dwellSec} s`
          : state.usesLeft > 0 ? `補給區 ${range} m（剩 ${state.usesLeft}）` : '補給已用盡';
      // The touch readouts fill the next rows, so the supply line sits below the vitals there.
      this.text(supply, x, touch ? y + 150 : y + 20, 12, COLOR.ok, 'left', touch ? 150 : width);
      if (zone?.visible && state.usesLeft > 0) {
        corners(this.ctx, zone.x, zone.y - 4, 16, COLOR.ok);
        this.text('補給', zone.x, zone.y, 12, COLOR.ok, 'center');
      }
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

  /** Breaks text to the panel width; see `wrapLines`. */
  private wrap(value: string, size: number, maxWidth: number): string[] {
    this.ctx.font = fontFor(value, size);
    return wrapLines(value, (text) => this.ctx.measureText(text)?.width ?? 0, maxWidth);
  }

  /** A label beside a mark in the field: at the first height where no other covers it, else left out. */
  private label(value: string, x: number, size: number, color: string, choices: readonly number[]): void {
    this.ctx.font = fontFor(value, size);
    const y = freeBaseline(this.labels, x, this.ctx.measureText(value)?.width ?? 0, size, choices);
    if (y !== null) this.text(value, x, y, size, color, 'center');
  }

  private drawPause(world: WorldState, w: number, h: number, touch: boolean, device: string): void {
    const c = this.ctx;
    const { ability } = this.registry.character(world.player.defId);
    const guide = abilityGuide(ability, touch ? 'touch' : device === 'gamepad' ? 'gamepad' : 'keyboard').flatMap(
      (line) => this.wrap(line, 13, Math.min(720, w - 16) - 24),
    );
    const help = [...(touch ? TOUCH_HELP : HELP), ...guide];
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
      this.label(`${Math.round(contact.distanceM)} m`, contact.x, 11, COLOR.ally, [contact.y + 18, contact.y - 12]);
    }
    for (const core of cores) {
      if (!core.visible) continue;
      diamond(core.x, core.y, 16, COLOR.danger);
      diamond(core.x, core.y, 5, COLOR.danger);
      this.label('核心', core.x, 11, COLOR.danger, [core.y - 22, core.y + 30]);
    }
    const enemy = world.enemies.find((e) => e.actorId === world.player.lockTargetId);
    if (enemy && lock?.visible) {
      corners(c, lock.x, lock.y, 16, COLOR.focus);
      const d = Math.round(length(sub(enemy.position, world.player.position)));
      const state = enemy.attack ? '攻擊中' : { APPROACH: '接近', ENGAGE: '交戰', REPOSITION: '轉移' }[enemy.aiState];
      this.label(`${d} m ${state}`, lock.x, 11, COLOR.focus, [lock.y + 30, lock.y - 22, lock.y + 44]);
    }
    if (lead?.visible) {
      c.strokeStyle = COLOR.focus;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(lead.x, lead.y, 6, 0, Math.PI * 2);
      c.stroke();
    }
  }

  /** Companions, pickups, the warning inside a marked blast, and advice. */
  private drawField(world: WorldState, w: number, h: number, touch: TouchOverlay | null): boolean {
    const p = world.player;
    for (const wing of world.wingmen) {
      const at = this.project(wing.position);
      if (!at.visible) continue;
      this.chevron(at.x, at.y - 14, 5, COLOR.ally);
      this.label(this.registry.character(wing.characterId).displayName, at.x, 11, COLOR.ally, [at.y - 24, at.y - 37, at.y + 16]);
    }
    let marks = 0;
    for (const item of world.pickups.items) {
      if (!item.active || marks >= PICKUP_MARKS) continue;
      const away = length(sub(item.position, p.position));
      const at = away <= PICKUP_RANGE_M ? this.project(item.position) : null;
      if (!at?.visible) continue;
      marks++;
      const color = item.kind === 'hp' ? COLOR.ok : '#7AC8FF';
      corners(this.ctx, at.x, at.y, 9, color);
      this.label(`${item.kind === 'hp' ? 'HP' : 'MP'} ${Math.round(away)} m`, at.x, 11, color, [at.y - 14, at.y + 22, at.y + 35, at.y - 27]);
    }
    let danger = Infinity;
    const inside = (at: Vec3, radiusM: number) => Math.hypot(at.x - p.position.x, at.y - p.position.y, at.z - p.position.z) <= radiusM;
    for (const b of world.blasts.items) if (b.active && inside(b.position, b.radiusM)) danger = Math.min(danger, b.timer);
    for (const e of world.enemies) {
      const fuse = e.fuseSec >= 0 ? this.registry.enemy(e.defId).tactics?.fuse : undefined;
      if (fuse && inside(e.position, fuse.blastRadiusM)) danger = Math.min(danger, e.fuseSec);
    }
    if (danger < Infinity) this.text(`離開紅圈！${danger.toFixed(1)} s`, w / 2, h / 2 - 76, 18, COLOR.danger, 'center', w - 24);
    const now = performance.now();
    if (now < this.gained.until) this.sideText(this.gained.text, w, h, touch, 1, 13, COLOR.ok);
    return danger < Infinity;
  }

  /** Chain and pickup lines: right edge, or under the left boards on touch, where no button is. */
  private sideText(value: string, w: number, h: number, touch: TouchOverlay | null, row: number, size: number, color: string): void {
    if (touch) this.text(value, touch.insets.left + 12, touch.insets.top + 194 + row * 22, size, color, 'left', 190);
    else this.text(value, w - 24, h * 0.45 + row * 28, size, color, 'right');
  }

  /** The tutorial line and advice on new enemies, one board each, below the enemy list. */
  private drawAdvice(w: number, top: number, touch: TouchOverlay | null): void {
    const now = performance.now();
    // One board at a time on a small screen, so the sights stay clear; advice waits for the tutorial line.
    const hint = touch && this.tip ? undefined : this.hints[0];
    if (hint) {
      hint.until ||= now + HINT_SEC * 1000;
      if (now >= hint.until) this.hints.shift();
    }
    const blocks = [
      { text: this.tip, color: '#c8f0ff', accent: COLOR.ally },
      { text: (hint && this.hints[0]?.text) ?? '', color: COLOR.warn, accent: COLOR.warn },
    ].filter((b) => b.text);
    if (blocks.length === 0) return;
    const column = adviceColumn(w, !!touch, touch?.insets ?? NO_INSETS, touch?.layout.buttons.ultimate);
    const size = touch ? 13 : 14;
    const lines = blocks.map((b) => this.wrap(b.text, size, column - 20));
    adviceBoards(w, column, top, lines.map((l) => l.length)).forEach((board, i) => {
      panel(this.ctx, board, '#131C27B8', blocks[i]!.accent);
      lines[i]!.forEach((line, k) => this.text(line, w / 2, adviceBaseline(board, k), size, blocks[i]!.color, 'center', column - 16));
    });
  }

  private chevron(x: number, y: number, r: number, color: string): void {
    const c = this.ctx;
    c.fillStyle = color;
    c.beginPath();
    c.moveTo(x - r, y - r);
    c.lineTo(x + r, y - r);
    c.lineTo(x, y);
    c.closePath();
    c.fill();
  }

  /** Small tags over the nearest enemies that are in the open: distant ones are only a few pixels tall. */
  private drawTags(world: WorldState, touch: boolean): void {
    const p = world.player;
    const bounty = world.mission?.bounty;
    // Only a relay event puts an actor of its own in the air.
    const relayOf = (e: EnemyState) => world.mission?.events?.find((s) => s.state === 'active' && s.actorId === e.actorId);
    const near = world.enemies
      .filter((e) => !e.disguised && e.actorId !== p.lockTargetId)
      .map((e) => ({ e, away: length(sub(e.position, p.position)) }))
      // The countdown of a relay node is worth reading from anywhere.
      .filter((x) => x.away <= TAG_RANGE_M || !!relayOf(x.e))
      .sort((a, b) => a.away - b.away);
    let left = touch ? TAG_MAX_TOUCH : TAG_MAX;
    const placed: { x: number; y: number }[] = [];
    for (const { e, away } of near) {
      const prize = bounty?.state === 'active' && bounty.actorId === e.actorId;
      const relay = relayOf(e);
      const data = this.registry.enemy(e.defId);
      // Targets to pick out of a crowd are tagged whatever else is near.
      const key = prize || !!relay || !!data.tactics?.command;
      if (left <= 0 && !key) continue;
      const at = this.project(e.position);
      if (!at.visible) continue;
      left--;
      const color = prize || relay ? COLOR.focus : COLOR.danger;
      // Clear of the hull when it is close.
      const lift = Math.min(90, 12 + (boundingRadius(data) * 700) / Math.max(60, away));
      this.chevron(at.x, at.y - lift, 5, color);
      this.labels.push({ x: at.x - 5, y: at.y - lift - 5, w: 10, h: 5 });
      // Tags of a tight formation share one figure: that of the nearest.
      if (!key && placed.some((t) => Math.abs(t.x - at.x) < 40 && Math.abs(t.y - at.y) < 16)) continue;
      placed.push({ x: at.x, y: at.y });
      const role = prize ? '金紋 ' : relay ? `節點 ${Math.ceil(relay.timer)}s ` : data.tactics?.command ? '領隊 ' : data.tactics?.guard ? '護壁 ' : data.tactics?.fuse ? '浮雷 ' : data.tactics?.mend ? '織補 ' : data.tactics?.mirror ? '鏡甲 ' : data.tactics?.shift ? '遊核 ' : '';
      this.label(`${role}${Math.round(away)}`, at.x, 10, color, [at.y - lift - 9, at.y - lift - 21, at.y + 18]);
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

  private drawJetGauge(world: WorldState, w: number, h: number, touch: TouchOverlay | null): void {
    const p = world.player;
    if (p.jetHeat <= 0 && p.jetFaultSec <= 0) return;
    const c = this.ctx;
    const gw = 160;
    const gx = w / 2 - gw / 2;
    // Between the stick and the buttons on touch.
    const gy = touch ? h - touch.insets.bottom - 24 : h - 42;
    c.fillStyle = 'rgba(10, 20, 29, 0.72)';
    c.fillRect(gx - 4, gy - 16, gw + 8, 28);
    const ratio = Math.min(1, Math.max(0, p.jetHeat / 100));
    const hot = p.jetHeat >= jetWarnHeat(this.jetEngine, p.jetWear);
    const color = p.jetFaultSec > 0 ? COLOR.danger : hot ? COLOR.warn : COLOR.ally;
    c.fillStyle = color;
    c.fillRect(gx, gy, gw * ratio, 7);
    const label =
      p.jetFaultSec > 0
        ? `✖ 引擎故障 降速 ${p.jetFaultSec.toFixed(1)}s`
        : hot
          ? `⚠ 過熱危險 ${Math.round(p.jetHeat)}%`
          : `引擎溫度 ${Math.round(p.jetHeat)}%`;
    this.text(label, w / 2, gy - 4, 11, color, 'center');
  }

  /** Name, then what stops a cast right now or how long it still runs. */
  private abilityText(world: WorldState): string {
    const p = world.player;
    const { ability } = this.registry.character(p.defId);
    if (p.abilityActiveTimer > 0 && !p.dash) {
      const sense = p.sense;
      const found = sense ? `・偵測 ${senseContacts(world.enemies, p.position, sense).length}` : '';
      return `${ability.displayName} 生效 ${p.abilityActiveTimer.toFixed(1)} s${found}`;
    }
    if (p.abilityCooldown > 0) return `${ability.displayName} 冷卻 ${p.abilityCooldown.toFixed(1)} s`;
    if (p.dash) return `${ability.displayName} 衝刺中`;
    if (p.exhausted || p.mp < ability.mpCost * p.derived.mpCostMul) return `${ability.displayName} 魔力不足`;
    return `${ability.displayName} 可用`;
  }

  /** HP, MP, shield and exhaustion. State is always written out, not only coloured. */
  private drawVitals(world: WorldState, w: number, h: number, touch: TouchOverlay | null, device: string): void {
    const p = world.player;
    const mpMax = this.registry.character(p.defId).mpMax;
    const x = touch ? touch.insets.left + 12 : 24;
    const y = touch ? touch.insets.top + 95 : h - 144;
    const width = touch ? 100 : 200;
    const c = this.ctx;
    segmentBar(c, x, y, width, p.hp / p.hpMax, COLOR.danger);
    this.text(`HP ${Math.ceil(p.hp)}`, x + width + 8, y + 9, 12);
    slantBar(c, x, y + 16, width, p.mp / mpMax, p.exhausted ? COLOR.warn : COLOR.ally);
    this.text(`MP ${Math.floor(p.mp)}`, x + width + 8, y + 25, 12);
    const cells = p.shieldLock > 0 ? 0 : { DOWN: 0, DEPLOYING: 3, UP: 6 }[p.shieldState];
    shieldCells(c, x, y + 32, cells, p.shieldLock > 0 ? COLOR.warn : COLOR.ally);
    const shield =
      p.shieldLock > 0
        ? `護盾鎖定 ${p.shieldLock.toFixed(1)} s`
        : { DOWN: '護盾收起', DEPLOYING: '展開中', UP: '護盾展開' }[p.shieldState];
    // The state of the load is only worth a line when it is not fine.
    const { loadState } = p.derived;
    const load = loadState === 'SAFE' ? '' : `  負載${loadState === 'WARNING' ? '警告' : '過載'}`;
    this.text(`${shield}${load}`, x + 84, y + 40, 12, load ? COLOR.warn : COLOR.text, 'left', touch ? 74 : 190);
    const restart = device === 'gamepad' ? '按 Start 重新開始' : '點擊重新開始';
    if (p.hp <= 0 && !this.mission) this.text(`撤退 — ${restart}`, w / 2, h / 2 + 50, 22, COLOR.danger, 'center', w - 24);
    else if (p.exhausted) this.text('魔力枯竭：失速中', w / 2, h / 2 + 50, 20, COLOR.warn, 'center', w - 24);
  }

  /** Locked first, then the giants, then the nearest. */
  private listed(world: WorldState, count: number): EnemyState[] {
    const p = world.player;
    const rank = (e: EnemyState) =>
      (e.actorId === p.lockTargetId ? -2e6 : this.registry.enemy(e.defId).sizeClass === 'fortress' ? -1e6 : 0) + length(sub(e.position, p.position));
    return world.enemies
      .filter((e) => !e.disguised && !this.registry.enemy(e.defId).tactics?.fuse)
      .map((e) => ({ e, at: rank(e) }))
      .sort((a, b) => a.at - b.at)
      .slice(0, count)
      .map((x) => x.e);
  }

  /** One cell per section of a giant, and its core once it can be hit. */
  private drawSections(world: WorldState, e: EnemyState, x: number, y: number, width: number): void {
    const c = this.ctx;
    const step = width / e.plates.length;
    e.plates.forEach((plate, i) => {
      c.fillStyle = PLATE_COLOR[plate.state];
      c.fillRect(x + i * step, y, step - 2, 5);
    });
    const data = this.registry.enemy(e.defId);
    const core = e.core && coreVisible(data, e, world.simTime) ? coreDataOf(data, e) : null;
    c.fillStyle = COLOR.bg;
    c.fillRect(x, y + 7, width - 2, 3);
    if (!core) return;
    c.fillStyle = COLOR.danger;
    c.fillRect(x, y + 7, (width - 2) * Math.max(0, Math.min(1, e.core!.hp / (core.hp * this.hpMul))), 3);
  }

  /** Enemy status lines and arrows toward attacks that are off screen. Returns where the lines end. */
  private drawEnemies(
    world: WorldState,
    w: number,
    h: number,
    threats: readonly ScreenThreat[],
    touch: TouchOverlay | null,
  ): number {
    const c = this.ctx;
    const p = world.player;
    const insets = touch?.insets ?? NO_INSETS;
    const column = centreColumn(w, !!touch, insets);
    let lineY = enemyLineY(!!touch, insets);
    for (const e of this.listed(world, touch ? 2 : 3)) {
      const data = this.registry.enemy(e.defId);
      const distance = Math.round(length(sub(e.position, p.position)));
      const open = coreVisible(data, e, world.simTime);
      const core = !e.core ? '' : open ? `  ${isMarked(e, world.simTime) ? '核心標記' : '核心露出'} ${Math.ceil(e.core.hp)}` : '  核心隱藏';
      // A giant shows its sections as cells below instead.
      const broken = e.plates.length > 1 && data.sizeClass !== 'fortress' ? `  破損 ${e.plates.filter((plate) => plate.state === 'BROKEN').length}/${e.plates.length}` : '';
      const { mirror, mend, shift } = e.windupSec > 0 ? (data.tactics ?? {}) : {};
      const state = e.sealSec ? `  外殼封閉 ${Math.ceil(e.sealSec)} 秒`
        : e.mirrorSec ? `  鏡面反射 ${Math.ceil(e.mirrorSec)} 秒` : mirror ? '  鏡面展開中' : mend ? '  修補友機中' : shift ? '  核心轉移中' : e.guardedBy ? '  受護壁' : e.recoverSec > 0 ? '  僵直' : '';
      this.text(`${data.displayName}  ${distance} m${core}${broken}${state}`, w / 2, lineY, 12, open ? COLOR.focus : '#FFA49D', 'center', column);
      if (data.sizeClass === 'fortress') {
        const width = Math.min(260, column);
        this.drawSections(world, e, w / 2 - width / 2, lineY + 6, width);
        lineY += 14;
      }
      lineY += 18;
      // The cells of a giant need the second line on a small screen.
      if (touch && data.sizeClass === 'fortress') break;
    }
    const glyph = { beam: '●', bolt: '▲', rocket: '◆', cone: '▽', ram: '✦', shell: '◎' };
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
    return lineY - 6;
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
  private drawFeedback(world: WorldState, w: number, h: number, touch: TouchOverlay | null, lock: Marker | null): void {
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
      this.text(`擊破 ＋${f.kill.name}`, w / 2, h / 2 + 46, 14, COLOR.warn, 'center');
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
      const k = this.registry.tuning.score;
      this.sideText(`連擊 ${score.chain}  ×${chainMul(this.registry.tuning, score.chain).toFixed(2)}`, w, h, touch, 0, 16, COLOR.warn);
      c.fillStyle = COLOR.warn;
      c.fillRect(touch ? touch.insets.left + 12 : w - 124, (touch ? touch.insets.top + 194 : h * 0.45) + 6, 100 * Math.min(1, score.chainTimer / k.chainWindowSec), 4);
    }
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
    const rows = this.weaponRows(p);
    const areas = touchHud(w, insets, rows);
    const left = areas.left.x;
    const top = insets.top;
    const half = areas.left.w;
    const cooldown = p.evadeCooldown > 0 ? `${p.evadeCooldown.toFixed(1)} s` : '可用';
    // A mission uses this row for its own status.
    if (!world.mission) this.text(loadoutLabel, left, top + 18, 12, COLOR.text, 'left', half);
    this.text(`${this.speedKmh(world)} km/h`, left, top + 42, 20);
    this.text(`高度 ${Math.round(p.position.y)} m`, left + half - 6, top + 42, 12, COLOR.text, 'right');
    this.text(`${FLIGHT_TEXT[p.flightState]}   閃避 ${cooldown}`, left, top + 62, 12, COLOR.text, 'left', half);
    this.text(this.abilityText(world), left, top + 80, 12, COLOR.text, 'left', half);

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
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${this.spareText(state.reserveMags)}`;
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

  private spareText(reserveMags: number): string {
    return this.registry.tuning.combat.infiniteReserve ? '∞' : String(reserveMags);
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
    for (const [name, b] of Object.entries(layout.buttons) as [TouchButton, Circle][]) {
      const down = held.has(name);
      circle(b.x, b.y, b.r, down ? 'rgba(114,214,208,0.55)' : 'rgba(10,20,29,0.36)', down ? COLOR.ally : COLOR.line);
      // Small buttons carry the symbol only.
      if (b.r < 24) {
        icon(c, name, b.x, b.y, b.r * 0.46, down ? COLOR.text : COLOR.ally);
        continue;
      }
      icon(c, name, b.x, b.y - b.r * 0.22, b.r * 0.34, down ? COLOR.text : COLOR.ally);
      this.text(labels[name], b.x, b.y + b.r * 0.48, 11, COLOR.text, 'center', b.r * 1.7);
    }
    c.textBaseline = 'alphabetic';
    const { r } = layout.stickHome;
    const stick = controls.stickView(r) ?? { ...layout.stickHome, dx: 0, dy: 0 };
    circle(stick.x, stick.y, r, 'rgba(10,20,29,0.3)');
    circle(stick.x + stick.dx, stick.y + stick.dy, r * 0.45, 'rgba(114,214,208,0.45)', COLOR.ally);
  }

  private drawDesktopReadouts(world: WorldState, loadoutLabel: string, w: number, h: number): void {
    const c = this.ctx;
    const t = this.registry.tuning;
    const p = world.player;
    this.text(`${this.speedKmh(world)} km/h`, 24, h - 66, 26);
    this.text(`高度 ${Math.round(p.position.y)} m   ${FLIGHT_TEXT[p.flightState]}`, 24, h - 42, 14);
    const cooldown = p.evadeCooldown > 0 ? `${p.evadeCooldown.toFixed(1)} s` : '可用';
    this.text(`閃避 ${cooldown}   ${this.abilityText(world)}`, 24, h - 20, 14, COLOR.text, 'left', 306);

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
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${this.spareText(state.reserveMags)}`;
      this.text(`${weapon.displayName} ${this.ammoName(state.ammoType)}  ${reload}`, w - 24, y, 15, COLOR.text, 'right', Math.min(336, w / 2 - 48));
      y -= 32;
    }

    // A mission uses this board for its own status; the practice range shows the loadout and the hits.
    if (world.mission) return;
    const hits = world.targets.reduce((n, target) => n + target.hits, 0);
    this.text(loadoutLabel, 24, 30, 13, COLOR.text, 'left', desktopPanels(w, h, 1, false, false).info.w - 24);
    this.text(`固定靶命中 ${hits}`, 24, 49, 12, COLOR.dim);
  }
}
