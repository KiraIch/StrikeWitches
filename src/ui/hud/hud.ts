/** Canvas 2D HUD: speed, ammunition, heat, state and the pause overlay. */
import type { WorldState } from '../../app/simulation';
import { length, sub } from '../../core/math';
import type { AmmoType, GameMode, Slot } from '../../core/types';
import { coreVisible, isMarked } from '../../enemy/hitbox';
import type { Registry } from '../../data/registry';
import type { Insets, TouchButton, TouchControls, TouchLayout } from '../../input/touch';
import type { Marker, ScreenThreat } from '../../render/scene';
import { enemyLineY, FIRST_BASELINE_PX, pauseLayout, ROW_PX, touchHud, type PauseLayout, type Rect } from './layout';

const HELP = [
  'WASD 移動  Space / C 升降  滑鼠 視角  左 Shift Boost  X 急停  F 閃避',
  '左鍵 主武器  右鍵 瞄準  Q 副武器/近戰  R 換彈  E 護盾  Esc 暫停',
  'V 固有魔法  T 鎖定/切換目標  1 / 2 / 3 彈種',
  '手把：左右搖桿  A / L3 升降  LB Boost  十字下 急停  B 閃避  RT / LT 射擊/瞄準',
  'Y 副武器  X 換彈  RB 護盾  十字上 固有魔法  R3 鎖定  十字左右 彈種  Start 繼續',
  '暫停中切換角色：鍵盤 1 / 2 / 3，手把十字左右；副武器：鍵盤 4，手把十字上',
];

const TOUCH_HELP = [
  '左側拖曳：移動    右側拖曳：視角（射擊鈕上拖曳亦可）',
  '瞄準與護盾鈕為切換，其餘按鈕按住生效',
  '點下方按鈕可切換角色與副武器',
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
  ammo: '彈種',
  lock: '鎖定',
};

const REJECT_TEXT = { mp: 'MP 不足', cooldown: '冷卻中', state: '目前無法施放', weapon: '武器不符' };
const NOTICE_SEC = 1.5;

export interface PauseMenu {
  characters: { label: string; current: boolean }[];
  secondaryLabel: string;
}

export interface Markers {
  lock: Marker | null;
  lead: Marker | null;
  cores: readonly Marker[];
}

export interface TouchOverlay {
  layout: TouchLayout;
  controls: TouchControls;
  insets: Insets;
}

export class Hud {
  private readonly ctx: CanvasRenderingContext2D;
  private notice = { text: '', until: 0 };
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
    color = '#ffffff',
    align: CanvasTextAlign = 'left',
    maxWidth?: number,
  ): void {
    const c = this.ctx;
    c.font = `${size}px ui-monospace, monospace`;
    c.textAlign = align;
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(0,0,0,0.55)';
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
    menu: PauseMenu,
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
    if (mode === 'PAUSED') return this.drawPause(world, w, h, !!touch, menu);
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.5;
    c.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      c.moveTo(w / 2 + dx * 6, h / 2 + dy * 6);
      c.lineTo(w / 2 + dx * 14, h / 2 + dy * 14);
    }
    c.stroke();
    if (nose.visible) {
      c.strokeStyle = '#7ad0ff';
      c.beginPath();
      c.arc(nose.x, nose.y, 9, 0, Math.PI * 2);
      c.stroke();
    }

    this.drawVitals(world, w, h, touch, device);
    this.drawEnemies(world, w, h, threats, touch);
    this.drawMarkers(world, markers);
    if (performance.now() < this.notice.until) this.text(this.notice.text, w / 2, h / 2 + 78, 16, '#ffe0a0', 'center', w - 24);

    if (touch) {
      this.drawTouchReadouts(world, loadoutLabel, w, touch.insets);
      if (mode === 'SORTIE') this.drawTouchControls(touch, world);
    } else {
      this.drawDesktopReadouts(world, loadoutLabel, device, w, h);
    }
  }

  private drawPause(world: WorldState, w: number, h: number, touch: boolean, menu: PauseMenu): void {
    const c = this.ctx;
    const help = touch ? TOUCH_HELP : HELP;
    const layout = pauseLayout(w, h, help.length, menu.characters.length);
    this.pause = layout;
    c.fillStyle = 'rgba(8,16,28,0.6)';
    c.fillRect(0, 0, w, h);
    const defeated = world.player.hp <= 0;
    const title = defeated
      ? '撤退 — 點擊重新開始'
      : touch
        ? '暫停 — 點擊畫面開始'
        : '暫停 — 點擊畫面或按手把 Start 開始';
    this.text(title, w / 2, layout.titleY, touch ? 20 : 22, '#ffffff', 'center', w - 24);
    help.forEach((line, i) => this.text(line, w / 2, layout.lineY[i]!, 13, '#ffffff', 'center', w - 24));
    const chip = (r: Rect, label: string, current: boolean) => {
      c.fillStyle = current ? 'rgba(122,208,255,0.55)' : 'rgba(0,0,0,0.45)';
      c.fillRect(r.x, r.y, r.w, r.h);
      c.strokeStyle = '#ffffff';
      c.lineWidth = current ? 2 : 1;
      c.strokeRect(r.x, r.y, r.w, r.h);
      this.text(label, r.x + r.w / 2, r.y + r.h / 2 + 5, 14, '#ffffff', 'center', r.w - 12);
    };
    menu.characters.forEach((entry, i) => chip(layout.characters[i]!, `${entry.current ? '▶ ' : ''}${entry.label}`, entry.current));
    chip(layout.secondary, menu.secondaryLabel, false);
  }

  private drawMarkers(world: WorldState, { lock, lead, cores }: Markers): void {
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
    for (const core of cores) {
      if (!core.visible) continue;
      diamond(core.x, core.y, 10, '#ff5060');
      this.text('核心', core.x, core.y - 14, 11, '#ff8090', 'center');
    }
    const enemy = world.enemies.find((e) => e.actorId === world.player.lockTargetId);
    if (enemy && lock?.visible) {
      c.strokeStyle = '#ffe060';
      c.lineWidth = 1.5;
      c.strokeRect(lock.x - 16, lock.y - 16, 32, 32);
      const d = Math.round(length(sub(enemy.position, world.player.position)));
      const state = enemy.attack ? '攻擊中' : { APPROACH: '接近', ENGAGE: '交戰', REPOSITION: '轉移' }[enemy.aiState];
      this.text(`${d} m ${state}`, lock.x, lock.y + 30, 11, '#ffe060', 'center');
    }
    if (lead?.visible) {
      c.strokeStyle = '#ffe060';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(lead.x, lead.y, 6, 0, Math.PI * 2);
      c.stroke();
    }
  }

  /** Name, then what stops a cast right now or how long it still runs. */
  private abilityText(world: WorldState): string {
    const p = world.player;
    const { ability } = this.registry.character(p.defId);
    if (p.abilityActiveTimer > 0) return `${ability.displayName} 生效 ${p.abilityActiveTimer.toFixed(1)} s`;
    if (p.abilityCooldown > 0) return `${ability.displayName} 冷卻 ${p.abilityCooldown.toFixed(1)} s`;
    return `${ability.displayName} 可用`;
  }

  private bar(x: number, y: number, width: number, ratio: number, color: string, label: string): void {
    const c = this.ctx;
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(x, y, width, 9);
    c.fillStyle = color;
    c.fillRect(x, y, width * Math.max(0, Math.min(1, ratio)), 9);
    this.text(label, x + width + 8, y + 9, 12);
  }

  /** HP, MP, shield and exhaustion. State is always written out, not only coloured. */
  private drawVitals(world: WorldState, w: number, h: number, touch: TouchOverlay | null, device: string): void {
    const p = world.player;
    const mpMax = this.registry.character(p.defId).mpMax;
    const x = touch ? touch.insets.left + 12 : 24;
    const y = touch ? touch.insets.top + 94 : h - 140;
    const width = touch ? 110 : 200;
    this.bar(x, y, width, p.hp / p.hpMax, '#ff6060', `HP ${Math.ceil(p.hp)}`);
    this.bar(x, y + 16, width, p.mp / mpMax, p.exhausted ? '#c060ff' : '#7ad0ff', `MP ${Math.floor(p.mp)}`);
    const shield =
      p.shieldLock > 0
        ? `護盾鎖定 ${p.shieldLock.toFixed(1)} s`
        : { DOWN: '護盾收起', DEPLOYING: '護盾展開中', UP: '護盾展開' }[p.shieldState];
    const load = { SAFE: '安全', WARNING: '警告', OVERLOAD: '過載' }[p.derived.loadState];
    this.text(`${shield}   魔力負載 ${load}`, x, y + 42, 12);
    const restart = device === 'gamepad' ? '按 Start 重新開始' : '點擊重新開始';
    if (p.hp <= 0) this.text(`撤退 — ${restart}`, w / 2, h / 2 + 50, 22, '#ffb0b0', 'center', w - 24);
    else if (p.exhausted) this.text('魔力枯竭：失速中', w / 2, h / 2 + 50, 20, '#e0a0ff', 'center', w - 24);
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
    world.enemies.slice(0, touch ? 2 : 3).forEach((e, i) => {
      const data = this.registry.enemy(e.defId);
      const distance = Math.round(Math.hypot(e.position.x - p.position.x, e.position.y - p.position.y, e.position.z - p.position.z));
      const core = !e.core
        ? '無核心'
        : coreVisible(data, e, world.simTime)
          ? `${isMarked(e, world.simTime) ? '核心標記' : '核心露出'} ${Math.ceil(e.core.hp)}`
          : '核心隱藏';
      const broken = e.plates.filter((plate) => plate.state === 'BROKEN').length;
      this.text(`${data.displayName}  ${distance} m  ${core}  破損 ${broken}/${e.plates.length}`, w / 2, lineY + i * 18, 12, '#ffd0d0', 'center', w * 0.5);
    });
    for (const threat of threats) {
      const angle = Math.atan2(threat.y, threat.x);
      const radius = Math.min(w, h) * 0.32;
      c.save();
      c.translate(w / 2 + Math.cos(angle) * radius, h / 2 + Math.sin(angle) * radius);
      c.rotate(angle);
      c.fillStyle = '#ff3030';
      c.beginPath();
      c.moveTo(14, 0);
      c.lineTo(-8, -9);
      c.lineTo(-8, 9);
      c.closePath();
      c.fill();
      c.restore();
    }
  }

  private ammoName(id: AmmoType): string {
    // The full names are long; the part before a bracket is enough on the HUD.
    return this.registry.ammo(id).displayName.split('（')[0]!;
  }

  private meleeText(world: WorldState, cost: number): string {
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
    this.text(loadoutLabel, left, top + 18, 12, '#ffffff', 'left', half);
    this.text(`${this.speedKmh(world)} km/h`, left, top + 46, 24);
    this.text(`高度 ${Math.round(p.position.y)} m   ${p.flightState}`, left, top + 66, 13);
    this.text(`閃避 ${cooldown}   ${this.abilityText(world)}`, left, top + 84, 13, '#ffffff', 'left', half);

    const right = w - insets.right - 12;
    const rightWidth = areas.right.w;
    let y = top + FIRST_BASELINE_PX;
    for (const slot of ['main', 'secondary'] as Slot[]) {
      const state = p.weapons[slot];
      if (!state) continue;
      const weapon = this.registry.weapon(state.weaponId);
      if (!weapon.ranged) {
        this.text(`${weapon.displayName}  ${this.meleeText(world, weapon.melee!.mpPerSwing)}`, right, y, 12, '#c0c8d0', 'right', rightWidth);
        y += ROW_PX;
        continue;
      }
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${state.reserveMags}`;
      this.text(`${weapon.displayName} ${this.ammoName(state.ammoType)}  ${reload}`, right, y, 12, '#ffffff', 'right', rightWidth);
      y += ROW_PX;
      for (const gun of state.hands) {
        const status = gun.overheated ? '過熱 ' : '';
        this.text(`${status}${gun.rounds}`, right, y, 16, gun.overheated ? '#ff8080' : '#ffffff', 'right');
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(right - 200, y - 9, 110, 6);
        c.fillStyle = gun.overheated ? '#ff4040' : '#ffb040';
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
      ammo: this.ammoName(p.weapons.main.ammoType),
      ability: p.abilityCooldown > 0 ? `${Math.ceil(p.abilityCooldown)} s` : BUTTON_LABELS.ability,
    };
    const c = this.ctx;
    const circle = (x: number, y: number, r: number, fill: string) => {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = 1.5;
      c.stroke();
    };
    const held = controls.heldButtons();
    c.textBaseline = 'middle';
    for (const [name, b] of Object.entries(layout.buttons) as [TouchButton, TouchLayout['buttons'][TouchButton]][]) {
      circle(b.x, b.y, b.r, held.has(name) ? 'rgba(122,208,255,0.6)' : 'rgba(0,0,0,0.3)');
      this.text(labels[name], b.x, b.y, 13, '#ffffff', 'center', b.r * 1.8);
    }
    c.textBaseline = 'alphabetic';
    const { r } = layout.stickHome;
    const stick = controls.stickView(r) ?? { ...layout.stickHome, dx: 0, dy: 0 };
    circle(stick.x, stick.y, r, 'rgba(0,0,0,0.2)');
    circle(stick.x + stick.dx, stick.y + stick.dy, r * 0.45, 'rgba(255,255,255,0.45)');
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
        this.text(`${weapon.displayName}  ${this.meleeText(world, weapon.melee!.mpPerSwing)}`, w - 24, y, 14, '#c0c8d0', 'right');
        y -= 24;
        continue;
      }
      [...state.hands].reverse().forEach((gun) => {
        const heat = gun.heat / t.combat.heatMax;
        c.fillStyle = 'rgba(0,0,0,0.5)';
        c.fillRect(w - 224, y - 10, 200, 8);
        c.fillStyle = gun.overheated ? '#ff4040' : '#ffb040';
        c.fillRect(w - 224, y - 10, 200 * heat, 8);
        const status = gun.overheated ? '  過熱' : '';
        this.text(`${gun.rounds}${status}  熱量 ${Math.round(gun.heat)}`, w - 24, y - 18, 18, '#ffffff', 'right');
        y -= 44;
      });
      const reload = state.reloadTimer > 0 ? `換彈中 ${state.reloadTimer.toFixed(1)} s` : `備匣 ${state.reserveMags}`;
      this.text(`${weapon.displayName} ${this.ammoName(state.ammoType)}  ${reload}`, w - 24, y, 15, '#ffffff', 'right');
      y -= 32;
    }

    const hits = world.targets.reduce((n, target) => n + target.hits, 0);
    this.text(loadoutLabel, 24, 30, 14);
    this.text(`TWR ${p.derived.twr.toFixed(2)}   固定靶命中 ${hits}   輸入：${device}`, 24, 52, 14);
  }
}
