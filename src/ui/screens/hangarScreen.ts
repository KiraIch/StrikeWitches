/** Hangar DOM screen (05 §5.7). Text and plain controls only; every data string goes through textContent. */
import type { AmmoType, CharacterData, Cost, Levels, SaveData, SavedLoadout, Selection, StrikerData, UpgradeData, WeaponData , MissionData } from '../../core/types';
import type { Registry } from '../../data/registry';
import { patchLoadout, type Hangar } from '../../hangar/hangar';
import { panelOf, type Panel } from '../../hangar/panel';
import { loadoutErrors, selectionOf, unlockedAmmo } from '../../hangar/rules';
import { missingRequirements, unlock, upgrade, type TransactionResult } from '../../hangar/transactions';
import { PadNavigator, readPad, type NavAction } from '../../input/padNav';
import type { Loaded } from '../../save/save';
import { el, isGhostClick, neighbour, type Direction } from './dom';
import { roman, treeView } from './treeView';
import {
  affordable,
  moduleId,
  moduleTree,
  researchStatus,
  NO_WEAPON,
  loadoutPageOf,
  optionTree,
  researchPage,
  strikerCategoryTree,
  treeStep,
  weaponTree,
  type NodeStatus,
  type StrikerGroup,
  type TreeLayout,
} from '../../hangar/tree';
import {
  clock,
  CATEGORY,
  debriefLines,
  effectLines,
  ERROR_TEXT,
  GROUP,
  KIND,
  LOAD_TEXT,
  NATION,
  objectiveText,
  REJECT_TEXT,
  STATUS,
  TWR_TEXT,
} from './labels';
import { missionUnlocked, nextMission } from '../../hangar/settlement';
import type { MissionResult, Settings } from '../../core/types';

export interface HangarActions {
  sortie(selection: Selection, missionId: string): void;
  retrySave(): void;
  settingsChanged(settings: Settings): void;
}

const TABS = [
  ['mission', '任務'],
  ['roster', '角色'],
  ['loadout', '配裝'],
  ['upgrade', '改裝'],
  ['research', '研發'],
  ['settings', '設定'],
] as const;
type Tab = (typeof TABS)[number][0];

interface Dialog {
  title: string;
  lines: string[];
  confirm: { label: string; run: () => void } | null;
  /** Panel after the action, compared with the current one. */
  after?: Panel;
}

const costText = (c: Cost) => `補給 ${c.supplyPoints}・殘骸 ${c.coreSalvage}`;
const signed = (value: number, digits: number) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;

export class HangarScreen {
  private tab: Tab = 'loadout';
  /** Mission picked for the next sortie; null follows the campaign. */
  private missionId: string | null = null;
  private researchNation: string | null = null;
  /** Nation shown by the loadout striker tree; null follows the equipped striker. */
  private loadoutNation: string | null = null;
  /** Striker described in the side panel; null is the equipped one. */
  private specId: string | null = null;
  private loadoutPage: 'striker' | 'main' | 'secondary' | 'options' = 'striker';
  /** Gear whose modules are shown. */
  private refitItem: string | null = null;
  /** Character described in the side panel; null is the active one. */
  private inspected: string | null = null;
  /** Layout of the tree on screen, for focus steps. */
  private tree: TreeLayout | null = null;
  private treeKey = '';
  private readonly treeScroll = new Map<string, [number, number]>();
  private dialog: Dialog | null = null;
  /** Panel of the hovered or focused choice; null shows the last applied change. */
  private preview: Panel | null = null;
  /** Panel before the last applied change. */
  private before: Panel | null = null;
  private message = '';
  private saveError = '';
  private shownAt = 0;
  /** data-key of the control that had focus when the dialog opened. */
  private returnKey: string | undefined;
  private frame = 0;
  private readonly nav = new PadNavigator();
  private readonly content = el('section', { class: 'hg-content' });
  private readonly panelBox = el('aside', { class: 'hg-panel' });
  /** Redrawn by every preview. */
  private readonly panelInfo = el('div');
  /** Redrawn only by render(), so a preview never replaces a button under the pointer. */
  private readonly quickBox = el('div', { class: 'hg-quick-up' });
  private readonly header = el('header', { class: 'hg-header' });
  private readonly dialogBox = el('div', { class: 'hg-dialog' });

  constructor(
    private readonly root: HTMLElement,
    private readonly registry: Registry,
    private readonly hangar: Hangar,
    private readonly actions: HangarActions,
  ) {
    const main = el('div', { class: 'hg-main' }, this.content, this.panelBox);
    this.panelBox.append(this.panelInfo, this.quickBox);
    this.dialogBox.hidden = true;
    root.append(this.header, main, this.dialogBox);
    // Capture phase, so no button sees the click that belongs to the previous screen.
    root.addEventListener(
      'click',
      (e) => {
        if (!isGhostClick(e.detail, performance.now() - this.shownAt)) return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
    // On the window, so arrows also work before anything has focus.
    window.addEventListener('keydown', (e) => {
      if (!this.root.hidden) this.key(e);
    });
  }

  show(): void {
    this.root.hidden = false;
    this.shownAt = performance.now();
    document.body.classList.add('in-hangar');
    this.dialog = null;
    this.preview = this.before = null;
    this.nav.reset();
    this.render();
    const poll = () => {
      for (const action of this.nav.sample(readPad())) this.pad(action);
      // An action may have left the hangar.
      if (!this.root.hidden) this.frame = requestAnimationFrame(poll);
    };
    this.frame = requestAnimationFrame(poll);
  }

  hide(): void {
    cancelAnimationFrame(this.frame);
    this.root.hidden = true;
    document.body.classList.remove('in-hangar');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  saveFailed(reason: string): void {
    const known: Record<string, string> = {
      readonly: '本次不會寫入存檔',
      stale: '存檔已在其他分頁更新，請重新整理頁面',
    };
    this.saveError = known[reason] ?? `存檔失敗（${reason}）`;
    this.renderHeader();
  }

  saveWritten(): void {
    this.saveError = '';
    this.renderHeader();
  }

  loadNotice({ status, repairs }: Loaded): void {
    const notices: Record<Loaded['status'], string[]> = {
      ok: [],
      new: [],
      corrupt: ['存檔已損毀，原文保留在瀏覽器儲存鍵 sw.save.corrupt。', '已建立新存檔。'],
      future: ['存檔來自較新的版本，原檔保留不動。', '這次以臨時資料遊玩，不會寫入。'],
      unavailable: ['瀏覽器不允許使用儲存空間。', '這次的進度不會保留。'],
    };
    const lines = [...notices[status], ...(repairs.length > 0 ? ['已修復存檔：', ...repairs] : [])];
    if (lines.length > 0) this.open({ title: '存檔通知', lines, confirm: null });
  }

  // ---- input ----

  private focusables(): HTMLElement[] {
    const scope = this.dialog ? this.dialogBox : this.root;
    return [...scope.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((e) => e.offsetParent !== null);
  }

  private move(direction: Direction): void {
    const items = this.focusables();
    const current = document.activeElement as HTMLElement;
    const from = current.dataset.node;
    const step = !this.dialog && this.tree && from ? treeStep(this.tree, from, direction) : null;
    const linked = step ? items.find((e) => e.dataset.node === step) : undefined;
    const next = linked ?? (items.includes(current) ? neighbour(items, current, direction) : items[0]);
    next?.focus();
    next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private cycleTab(step: number): void {
    if (this.dialog) return;
    const at = TABS.findIndex(([id]) => id === this.tab);
    this.setTab(TABS[(at + step + TABS.length) % TABS.length]![0]);
    this.root.querySelector<HTMLElement>(`[data-key="tab:${this.tab}"]`)?.focus();
  }

  private key(e: KeyboardEvent): void {
    const range = e.target instanceof HTMLInputElement && e.target.type === 'range';
    const arrows: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const direction = arrows[e.code];
    if (direction && !(range && (direction === 'left' || direction === 'right'))) {
      e.preventDefault();
      this.move(direction);
    } else if (e.code === 'Escape' && this.dialog) {
      e.preventDefault();
      this.close();
    } else if (this.dialog && e.code === 'Tab') {
      // Focus stays inside the dialog.
      const items = this.focusables();
      const at = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    }
  }

  private pad(action: NavAction): void {
    const current = document.activeElement as HTMLElement | null;
    if (current instanceof HTMLInputElement && current.type === 'range' && (action === 'left' || action === 'right')) {
      if (action === 'left') current.stepDown();
      else current.stepUp();
      current.dispatchEvent(new Event('change'));
      return;
    }
    if (action === 'accept') {
      if (current && this.focusables().includes(current)) current.click();
      else this.focusables()[0]?.focus();
    } else if (action === 'back') this.close();
    else if (action === 'prevTab') this.cycleTab(-1);
    else if (action === 'nextTab') this.cycleTab(1);
    else if (action === 'start') {
      if (!this.dialog) this.trySortie();
    } else this.move(action);
  }

  // ---- actions ----

  private setTab(tab: Tab): void {
    this.tab = tab;
    this.preview = null;
    this.inspected = null;
    this.specId = null;
    this.content.scrollTop = 0;
    this.render();
    // The campaign is long, so its list opens at the mission the next sortie flies.
    if (tab === 'mission') this.content.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
  }

  private apply(patch: Partial<SavedLoadout>): void {
    this.before = this.hangar.panel();
    this.preview = null;
    this.message = '';
    this.hangar.setLoadout(patch);
    this.render();
  }

  sortieFailed(message: string): void {
    this.open({ title: '無法啟動出擊', lines: [message], confirm: null });
  }

  private open(dialog: Dialog): void {
    if (!this.dialog) this.returnKey = (document.activeElement as HTMLElement | null)?.dataset.key;
    this.dialog = dialog;
    this.renderDialog();
    this.focusables()[0]?.focus();
  }

  private close(): void {
    if (!this.dialog) return;
    this.dialog = null;
    this.renderDialog();
    this.render();
    this.restoreFocus();
  }

  /** Back to where the dialog was opened from; the current tab if that control can no longer take focus. */
  private restoreFocus(): void {
    if (!this.returnKey) return;
    const find = (key: string) => this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]:not(:disabled)`);
    (find(this.returnKey) ?? find(`tab:${this.tab}`))?.focus();
  }

  /** The mission the next sortie flies: the chosen one while it stays open, else the campaign's next. */
  private selectedMission(): string {
    const save = this.hangar.save;
    const chosen = this.missionId;
    return chosen && missionUnlocked(this.registry, save, chosen) ? chosen : nextMission(this.registry, save);
  }

  /** Briefing: the mission, and whether this loadout may fly it. */
  private trySortie(): void {
    const mission = this.registry.mission(this.selectedMission());
    const check = this.hangar.sortie();
    const selection = check.selection;
    if (!selection) {
      this.open({ title: '無法出擊', lines: check.errors.map((code) => `${ERROR_TEXT[code]}（${code}）`), confirm: null });
      return;
    }
    const { rankTimeSec: rank, clearReward: reward } = mission;
    const lines = [
      mission.briefing,
      `目標：${objectiveText(mission)}`,
      `時限 ${clock(mission.timeLimitSec)}・S ${clock(rank.s)} / A ${clock(rank.a)} / B ${clock(rank.b)}`,
      `通關獎勵 補給 ${reward.supplyPoints}・殘骸 ${reward.coreSalvage}（另計擊墜，依評價調整，扣除彈藥費）`,
    ];
    if (check.overload) {
      const s = this.hangar.panel().stats;
      lines.push(
        `⚠ 魔力過載 ${Math.round(s.magicLoad * 100)}%：耗魔 ×${s.mpCostMul.toFixed(2)}・護盾 ×${s.shieldDecayMul.toFixed(2)}・回魔 ×${s.mpRegenMul.toFixed(2)}`,
      );
    }
    this.open({
      title: `任務簡報：${mission.displayName}`,
      lines,
      confirm: {
        label: check.overload ? '過載出擊' : '出擊',
        run: () => this.actions.sortie(selection, mission.id),
      },
    });
  }

  /** Settlement of the sortie just flown (DEBRIEF). */
  debrief(result: MissionResult, joined: readonly string[] = []): void {
    // The picked mission is done; follow the campaign again.
    if (result.success) this.missionId = null;
    this.open({
      title: '作戰結算',
      lines: debriefLines(result, this.registry.mission(result.missionId), this.hangar.save.resources, joined.map((id) => this.registry.character(id).displayName)),
      confirm: null,
    });
  }

  private missionTab(): Node[] {
    const { save } = this.hangar;
    const selected = this.selectedMission();
    const chapters = new Map<string, MissionData[]>();
    for (const m of this.registry.missions) chapters.set(m.chapter, [...(chapters.get(m.chapter) ?? []), m]);
    return [
      ...[...chapters].map(([chapter, missions]) => {
        const cleared = missions.filter((m) => save.missions[m.id]?.clearCount).length;
        const group = this.group(
          `${chapter}（${cleared}/${missions.length}）`,
          ...missions.map((m) => {
            const open = missionUnlocked(this.registry, save, m.id);
            const record = save.missions[m.id];
            const before = m.prerequisiteMissionId;
            const note = !open
              ? `🔒 需先完成「${this.registry.mission(before!).displayName}」`
              : m.objective.type === 'endless'
                ? `紀錄：最高分 ${save.endlessRecord?.highScore ?? 0}・最高第 ${save.endlessRecord?.bestWave ?? 0} 波`
                : record?.clearCount
                  ? `已完成 ${record.clearCount} 次・最佳 ${record.bestRank} ${clock(record.bestTimeSec ?? 0)}`
                  : '尚未完成';
            const button = this.option(
              `mission:${m.id}`,
              `${m.order}. ${m.displayName}`,
              `${objectiveText(m)}\n${note}`,
              open && m.id === selected,
              null,
              () => {
                this.missionId = m.id;
                this.render();
              },
              !open,
            );
            button.classList.add('hg-wide');
            return button;
          }),
        );
        group.classList.add('hg-chapter');
        return group;
      }),
      el('p', { class: 'hg-note', text: '按右上角「出擊」閱讀簡報並出發。' }),
    ];
  }

  private transaction(title: string, cost: Cost, result: TransactionResult, lines: string[], run: () => TransactionResult): void {
    const { supplyPoints, coreSalvage } = this.hangar.save.resources;
    const after = result.ok ? this.panelFor(result.save) : undefined;
    this.open({
      title,
      lines: [
        ...lines,
        `費用：${costText(cost)}（持有 補給 ${supplyPoints}・殘骸 ${coreSalvage}）`,
        result.ok ? '改裝與研發無法退款。' : `無法進行：${REJECT_TEXT[result.reason]}`,
      ],
      after,
      // A refused request is still sent, so it is reported like any other.
      confirm: {
        label: result.ok ? '確認' : '仍要嘗試',
        run: () => {
          this.before = this.hangar.panel();
          const done = run();
          this.message = done.ok ? '完成' : REJECT_TEXT[done.reason];
          this.close();
        },
      },
    });
  }

  private panelFor(save: SaveData, patch: Partial<SavedLoadout> = {}): Panel {
    const id = this.hangar.characterId;
    const loadout = patchLoadout(this.registry, save, save.loadouts[id]!, patch);
    return panelOf(this.registry, selectionOf(this.registry, save, id, loadout));
  }

  private setPreview(panel: Panel | null): void {
    this.preview = panel;
    this.renderPanel();
  }

  // ---- rendering ----

  render(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const scroll = this.content.scrollTop;
    this.renderHeader();
    this.renderContent();
    this.renderPanel();
    this.renderQuick();
    this.renderDialog();
    this.content.scrollTop = scroll;
    if (focused && !this.dialog) {
      this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    }
  }

  private renderHeader(): void {
    const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
    const { supplyPoints, coreSalvage } = this.hangar.save.resources;
    this.header.replaceChildren(
      el('div', { class: 'hg-res', text: `補給 ${supplyPoints}  殘骸 ${coreSalvage}` }),
      el(
        'nav',
        { class: 'hg-tabs' },
        ...TABS.map(([id, label]) =>
          el('button', { key: `tab:${id}`, text: label, pressed: this.tab === id, onClick: () => this.setTab(id) }),
        ),
      ),
      el('button', { class: 'hg-sortie', key: 'sortie', text: '出擊 ▶', onClick: () => this.trySortie() }),
    );
    if (this.saveError) {
      this.header.append(
        el(
          'div',
          { class: 'hg-saveerror' },
          el('span', { text: `⚠ ${this.saveError}` }),
          el('button', { key: 'retry', text: '重試', onClick: () => this.actions.retrySave() }),
        ),
      );
    }
    if (focused && this.header.contains(document.activeElement) === false && !this.dialog) {
      this.header.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
    }
  }

  /** A choice button that previews on hover and focus. */
  private option(
    key: string,
    label: string,
    note: string,
    pressed: boolean,
    preview: (() => Panel) | null,
    onClick: () => void,
    disabled = false,
  ): HTMLButtonElement {
    const button = el(
      'button',
      { key, pressed, disabled, class: 'hg-option', onClick },
      el('span', { class: 'hg-name', text: `${pressed ? '✔ ' : ''}${label}` }),
      note ? el('span', { class: 'hg-note', text: note }) : null,
    );
    if (preview && !pressed && !disabled) {
      const on = () => this.setPreview(preview());
      button.addEventListener('focus', on);
      button.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && on());
      button.addEventListener('blur', () => this.setPreview(null));
      button.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.setPreview(null));
    }
    return button;
  }

  private ultimateNote({ ultimate }: WeaponData): string {
    if (!ultimate) return '';
    const open = (this.hangar.save.missions[ultimate.requiresMissionId]?.clearCount ?? 0) > 0;
    const when = open
      ? `每次出擊 ${ultimate.usesPerSortie} 次`
      : `🔒 通關「${this.registry.mission(ultimate.requiresMissionId).displayName}」解鎖`;
    return `${ultimate.displayName}：${when}`;
  }

  private group(title: string, ...children: (Node | null)[]): HTMLElement {
    return el('div', { class: 'hg-group' }, el('h2', { text: title }), el('div', { class: 'hg-options' }, ...children));
  }

  private renderContent(): void {
    const old = this.content.querySelector('.tt-scroll');
    if (old) this.treeScroll.set(this.treeKey, [old.scrollLeft, old.scrollTop]);
    this.tree = null;
    const view = {
      loadout: () => this.loadoutTab(),
      roster: () => this.rosterTab(),
      upgrade: () => this.upgradeTab(),
      research: () => this.researchTab(),
      mission: () => this.missionTab(),
      settings: () => this.settingsTab(),
    }[this.tab];
    this.content.replaceChildren(...view());
    this.content.classList.toggle('hg-tree-view', this.tree !== null);
    const scroll = this.content.querySelector('.tt-scroll');
    if (!scroll) return;
    // The chip bars scroll sideways on narrow screens.
    for (const chip of this.content.querySelectorAll('.hg-nation-bar [aria-pressed="true"]')) {
      chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    // Module trees grow upwards, so they open at level I.
    const [left, top] = this.treeScroll.get(this.treeKey) ?? [0, this.tab === 'upgrade' ? scroll.scrollHeight : 0];
    scroll.scrollLeft = left;
    scroll.scrollTop = top;
  }

  private loadoutTab(): Node[] {
    const { registry, hangar } = this;
    const { loadout } = hangar;
    const page = this.loadoutPage;
    this.treeKey = `loadout:${page}`;
    const pages = [
      ['striker', '飛行腳'],
      ['main', '主武器'],
      ['secondary', '副武器'],
      ['options', '彈種・雙持'],
    ] as const;
    const chips = this.chips(
      pages.map(([id, label]) => [
        `part:${id}`,
        label,
        id === page,
        () => {
          this.loadoutPage = id;
          this.render();
        },
      ]),
    );
    if (page === 'striker') {
      const nations: string[] = [...new Set(registry.strikers.map((s) => s.nationality))];
      const nation = researchPage(nations, this.loadoutNation, registry.striker(loadout.strikerId).nationality);
      this.treeKey = `loadout:striker:${nation}`;
      return [
        chips,
        this.chips(
          nations.map((n) => [
            `fleet:${n}`,
            NATION[n as CharacterData['nationality']],
            n === nation,
            () => {
              this.loadoutNation = n;
              this.specId = null;
              this.render();
            },
          ]),
        ),
        this.strikerTreeView(nation, (id) =>
          this.gearCard('striker', id, `striker:${id}`, { strikerId: id }, id === loadout.strikerId),
        ),
      ];
    }
    this.tree = page === 'options' ? optionTree(registry, loadout) : weaponTree(registry, page);
    const node = (id: string): HTMLButtonElement => {
      if (page === 'main') {
        return this.gearCard('weapon', id, `main:${id}`, { mainWeaponId: id }, id === loadout.mainWeaponId);
      }
      if (page === 'options') return this.optionCard(id);
      if (id !== NO_WEAPON) {
        return this.gearCard('weapon', id, `secondary:${id}`, { secondaryWeaponId: id }, id === loadout.secondaryWeaponId);
      }
      const empty = loadout.secondaryWeaponId === null;
      return this.card(
        'secondary:none',
        ['無', '不帶副武器', empty ? STATUS.equipped : STATUS.owned],
        empty ? 'equipped' : 'owned',
        empty ? null : () => this.panelFor(hangar.save, { secondaryWeaponId: null }),
        () => this.apply({ secondaryWeaponId: null }),
      );
    };
    return [
      chips,
      treeView({
        layout: this.tree,
        cell: { width: 156, height: page === 'secondary' ? 96 : 70 },
        columnLabel: (key) => (key === NO_WEAPON ? '無' : KIND[key as WeaponData['kind']]),
        tierLabel: page === 'options' ? (tier) => (tier === 1 ? '武器' : '掛載') : roman,
        node,
      }),
    ];
  }

  /** A nation's technology tree; each tier row is captioned with the years it covers. */
  private strikerTreeView(nation: string, node: (id: string) => HTMLElement): HTMLElement {
    this.tree = strikerCategoryTree(this.registry, nation);
    const years = (tier: number) => {
      const list = this.registry.strikers.filter((s) => s.nationality === nation && s.tier === tier).map((s) => s.year);
      const [from, to] = [Math.min(...list), Math.max(...list)];
      return from === to ? `${from}` : `${from}–${String(to).slice(2)}`;
    };
    return treeView({
      layout: this.tree,
      cell: { width: 152, height: 80 },
      columnLabel: (key) => GROUP[key as StrikerGroup],
      tierLabel: (tier) => `${roman(tier)}\n${years(tier)}`,
      node,
    });
  }

  /** A node of the option tree: an equipped weapon, one of its ammunition types, or dual wield. */
  private optionCard(id: string): HTMLButtonElement {
    const { registry, hangar } = this;
    const { loadout, save } = hangar;
    const slot = id.startsWith('secondary') ? 'secondary' : 'main';
    const weapon = registry.weapon(slot === 'main' ? loadout.mainWeaponId : loadout.secondaryWeaponId!);
    if (id === slot) {
      return this.card(
        `equip:${slot}`,
        [weapon.displayName, slot === 'main' ? '主武器' : '副武器', '● 點擊更換'],
        'owned',
        null,
        () => {
          this.loadoutPage = slot;
          this.render();
        },
      );
    }
    const choice = (
      title: string,
      note: string,
      on: boolean,
      locked: string | null,
      patch: Partial<SavedLoadout>,
      offText: string,
    ) =>
      this.card(
        id === 'dual' ? 'dual' : id,
        [title, note, locked ? `🔒 ${locked}` : on ? STATUS.equipped : offText],
        locked ? 'prereq' : on ? 'equipped' : 'owned',
        locked ? null : () => this.panelFor(save, patch),
        () => (locked ? this.open({ title, lines: [locked], confirm: null }) : this.apply(patch)),
      );
    if (id === 'dual') {
      const locked = weapon.dualWieldable ? null : '此武器不可雙持';
      return choice('雙持', '同型兩挺', loadout.dualWield, locked, { dualWield: !loadout.dualWield }, '○ 點擊啟用');
    }
    const ammo = id.slice(id.indexOf(':') + 1) as AmmoType;
    const open = unlockedAmmo(registry, weapon, save.upgradeLevels.weapons[weapon.id]).includes(ammo);
    const current = slot === 'main' ? loadout.mainAmmoType : loadout.secondaryAmmoType;
    return choice(
      registry.ammo(ammo).displayName,
      weapon.displayName,
      current === ammo,
      open ? null : '需彈種切換改裝',
      slot === 'main' ? { mainAmmoType: ammo } : { secondaryAmmoType: ammo },
      '● 可選用',
    );
  }

  /** `patch` is the loadout change the caller would make, so the comparison uses the same slot. */
  private askUnlock(kind: 'striker' | 'weapon', id: string, patch: Partial<SavedLoadout>): void {
    const { registry, hangar } = this;
    const item = kind === 'striker' ? registry.striker(id) : registry.weapon(id);
    const result = unlock(registry, hangar.save, kind, id);
    const lines: string[] = [];
    if (kind === 'striker') {
      const missing = missingRequirements(registry, hangar.save, id);
      for (const pre of missing.strikerIds) lines.push(`缺少前置機型：${registry.striker(pre).displayName}`);
      if (missing.missionId) lines.push(`需先完成任務：${registry.mission(missing.missionId).displayName}`);
    }
    this.transaction(`研發 ${item.displayName}`, item.unlockCost, result, lines, () => hangar.unlock(kind, id));
    // The panel comparison shows the new gear equipped.
    if (result.ok && this.dialog) {
      const usable = loadoutErrors(registry, result.save, hangar.characterId, patchLoadout(registry, result.save, hangar.loadout, patch));
      this.dialog.after = usable.includes('E_TAG_REQUIRED') ? undefined : this.panelFor(result.save, patch);
      this.renderDialog();
      this.focusables()[0]?.focus();
    }
  }

  /** A card of a tree. Locked cards stay focusable so their condition can be read. */
  private card(
    key: string,
    lines: [string, ...string[]],
    status: NodeStatus | null,
    preview: (() => Panel) | null,
    onClick: () => void,
  ): HTMLButtonElement {
    const [title, ...info] = lines;
    const button = el(
      'button',
      { key, pressed: status === 'equipped', onClick },
      el('span', { class: 'tt-title', text: title }),
      ...info.map((text) => el('span', { class: 'tt-info', text })),
    );
    if (status) button.dataset.status = status;
    button.title = lines.join('\n');
    if (preview) {
      const on = () => this.setPreview(preview());
      button.addEventListener('focus', on);
      button.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && on());
      button.addEventListener('blur', () => this.setPreview(null));
      button.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && this.setPreview(null));
    }
    return button;
  }

  private chips(items: [key: string, label: string, pressed: boolean, run: () => void][]): HTMLElement {
    return el(
      'div',
      { class: 'hg-nation-bar' },
      ...items.map(([key, text, pressed, onClick]) => el('button', { key, text, pressed, onClick })),
    );
  }

  private joinText(c: CharacterData): string {
    if (this.hangar.save.unlocked.characterIds.includes(c.id)) return '已加入';
    return `🔒 通關「${this.registry.mission(c.requiresMissionId!).displayName}」後加入`;
  }

  private characterLines(c: CharacterData): string[] {
    const { registry } = this;
    const { strikerId, mainWeaponId, dualWield, secondaryWeaponId } = c.defaultLoadout;
    const main = `${registry.weapon(mainWeaponId).displayName}${dualWield ? '（雙持）' : ''}`;
    const secondary = secondaryWeaponId ? `、${registry.weapon(secondaryWeaponId).displayName}` : '';
    return [
      `${NATION[c.nationality]}・第${c.unit ?? '501'}統合戰鬥航空團・使魔：${c.familiar}`,
      this.joinText(c),
      `固有魔法：${c.ability.displayName}`,
      ...((c.shieldMpMul ?? 1) < 1 ? [`特長：巨大護盾（耗魔 ×${c.shieldMpMul}${c.shieldCoverM ? '、掩護護衛船' : ''}）`] : []),
      `HP ${c.hpMax}・魔力 ${c.mpMax}・回魔 ${c.mpRegenPerSec}/s・護盾 ×${c.shieldStrength}`,
      ...(c.drawbackSummary ? [`特性：${c.drawbackSummary}`] : []),
      `預設裝備：${registry.striker(strikerId).displayName}、${main}${secondary}`,
    ];
  }

  private rosterTab(): Node[] {
    const { registry, hangar } = this;
    const playable = registry.characters.filter((c) => c.availability === 'mvp');
    const card = (c: CharacterData) => {
      const { id } = c;
      const joined = hangar.save.unlocked.characterIds.includes(id);
      const button = this.card(
        `char:${id}`,
        [
          c.displayName,
          `魔法：${c.ability.displayName}`,
          id === hangar.characterId ? '✔ 出戰中' : joined ? '● 已加入' : this.joinText(c),
        ],
        id === hangar.characterId ? 'equipped' : joined ? 'owned' : 'mission',
        joined && id !== hangar.characterId
          ? () => panelOf(registry, selectionOf(registry, hangar.save, id, hangar.save.loadouts[id]!))
          : null,
        () => {
          if (!joined) return this.open({ title: c.displayName, lines: this.characterLines(c), confirm: null });
          this.before = hangar.panel();
          this.preview = null;
          this.inspected = null;
          hangar.selectCharacter(id);
          // The loadout tree and side panel follow the new pilot's striker again.
          this.loadoutNation = null;
          this.specId = null;
          this.render();
        },
      );
      const inspect = () => {
        this.inspected = id;
        this.renderPanel();
      };
      button.addEventListener('focus', inspect);
      button.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && inspect());
      button.classList.add('hg-card');
      return button;
    };
    return [...new Set(playable.map((c) => c.nationality))].map((nation) =>
      this.group(NATION[nation], ...playable.filter((c) => c.nationality === nation).map(card)),
    );
  }

  private upgradeTab(): Node[] {
    const { registry, hangar } = this;
    const { loadout, save } = hangar;
    const gear: ['striker' | 'weapon', string][] = [['striker', loadout.strikerId]];
    for (const id of new Set([loadout.mainWeaponId, loadout.secondaryWeaponId])) {
      if (id && registry.weapon(id).ranged) gear.push(['weapon', id]);
    }
    const [target, itemId] = gear.find(([, id]) => id === this.refitItem) ?? gear[0]!;
    const item = (kind: 'striker' | 'weapon', id: string): StrikerData | WeaponData =>
      kind === 'striker' ? registry.striker(id) : registry.weapon(id);
    const name = item(target, itemId).displayName;
    const kind = target === 'weapon' ? registry.weapon(itemId).kind : null;
    const upgrades = registry.upgrades.filter((u) => u.target === target && (!kind || u.appliesToKinds.includes(kind)));
    const records: Levels = (target === 'striker' ? save.upgradeLevels.strikers : save.upgradeLevels.weapons)[itemId] ?? {};
    this.tree = moduleTree(upgrades);
    this.treeKey = `refit:${itemId}`;
    const modules = new Map<string, [UpgradeData, number]>(
      upgrades.flatMap((u) => u.costByLevel.slice(0, u.maxLevel).map((_, i) => [moduleId(u.id, i + 1), [u, i + 1]])),
    );
    return [
      this.chips(
        gear.map(([t, id]) => [
          `gear:${id}`,
          item(t, id).displayName,
          id === itemId,
          () => {
            this.refitItem = id;
            this.render();
          },
        ]),
      ),
      treeView({
        layout: this.tree,
        cell: { width: 138, height: 58 },
        columnLabel: (key) => registry.upgrades.find((u) => u.id === key)!.displayName,
        tierLabel: roman,
        node: (id) => {
          const [u, level] = modules.get(id)!;
          const current = records[u.id] ?? 0;
          const cost = u.costByLevel[level - 1]!;
          const next = level === current + 1;
          const status: NodeStatus =
            level <= current ? 'equipped' : !next ? 'prereq' : affordable(save, cost) ? 'researchable' : 'poor';
          const lines = [
            ...effectLines(u, level),
            ...(u.unlockAmmoByLevel[level - 1] ? [`解鎖 ${registry.ammo(u.unlockAmmoByLevel[level - 1]!).displayName}`] : []),
          ];
          const state = level <= current ? '✔ 已安裝' : next ? costText(cost) : `🔒 需先裝 ${roman(level - 1)}`;
          return this.card(
            `up:${itemId}:${id}`,
            [`${u.displayName} ${roman(level)}`, lines.join('、'), state],
            status,
            level <= current
              ? null
              : () => {
                  // Shows the effect even when it cannot be installed yet.
                  const draft = structuredClone(hangar.save);
                  const bucket = target === 'striker' ? draft.upgradeLevels.strikers : draft.upgradeLevels.weapons;
                  bucket[itemId] = { ...bucket[itemId], [u.id]: level };
                  return this.panelFor(draft);
                },
            () => {
              if (next) {
                this.transaction(`升級 ${name}・${u.displayName}`, cost, upgrade(registry, hangar.save, target, itemId, u.id), lines, () =>
                  hangar.upgrade(target, itemId, u.id),
                );
              } else {
                this.open({
                  title: `${name}・${u.displayName} ${roman(level)}`,
                  lines: [...lines, `費用：${costText(cost)}`, state],
                  confirm: null,
                });
              }
            },
          );
        },
      }),
    ];
  }

  /**
   * A striker or weapon card: equips what is owned and offers research for the rest.
   * A loadout tree passes the slot it fills, so only that slot counts as equipped.
   */
  private gearCard(
    kind: 'striker' | 'weapon',
    id: string,
    key: string,
    patch: Partial<SavedLoadout>,
    selected?: boolean,
  ): HTMLButtonElement {
    const { registry, hangar } = this;
    const character = registry.character(hangar.characterId);
    const striker = kind === 'striker' ? registry.striker(id) : null;
    const weapon = kind === 'weapon' ? registry.weapon(id) : null;
    const item = (striker ?? weapon)!;
    const tag = item.requiredCharacterTag;
    const usable = !tag || character.tags.includes(tag);
    const raw = researchStatus(registry, hangar.save, kind, id);
    const has = raw === 'equipped' || raw === 'owned';
    const status: NodeStatus = selected === undefined ? raw : selected ? 'equipped' : raw === 'equipped' ? 'owned' : raw;
    const figures = striker
      ? `${striker.year}・${CATEGORY[striker.category]}`
      : weapon!.ranged
        ? `傷 ${weapon!.ranged.damage}・${weapon!.ranged.fireRateRpm}rpm・${weapon!.massKg}kg`
        : `近戰・${weapon!.massKg}kg`;
    const note = weapon ? this.ultimateNote(weapon) : '';
    // The research page (no slot) only informs about owned gear; equipping happens in the loadout tab.
    const inspectOnly = has && selected === undefined;
    const button = this.card(
      key,
      [
        `${striker?.category === 'jet' || striker?.category === 'rocket' ? '⚡ ' : ''}${item.displayName}`,
        figures,
        ...(note ? [note] : []),
        usable ? STATUS[status] : '此角色無法使用',
        ...(has ? [] : [costText(item.unlockCost)]),
      ],
      status,
      usable && status !== 'equipped' && !inspectOnly ? () => this.panelFor(hangar.save, patch) : null,
      () => {
        if (!has) this.askUnlock(kind, id, patch);
        else if (inspectOnly) this.showOwned(kind, id, [figures, ...(note ? [note] : []), usable ? STATUS[status] : '此角色無法使用']);
        else if (usable) this.apply(patch);
        else this.open({ title: item.displayName, lines: ['此角色無法使用這項裝備'], confirm: null });
      },
    );
    if (note) button.children[2]!.classList.add('tt-wrap');
    if (striker) {
      const inspect = () => {
        this.specId = id;
        this.renderPanel();
      };
      button.addEventListener('focus', inspect);
      button.addEventListener('pointerenter', (e) => e.pointerType === 'mouse' && inspect());
    }
    return button;
  }

  private showOwned(kind: 'striker' | 'weapon', id: string, lines: string[]): void {
    const { registry, hangar } = this;
    this.open({
      title: (kind === 'striker' ? registry.striker(id) : registry.weapon(id)).displayName,
      lines,
      confirm: {
        label: '前往配裝',
        run: () => {
          this.loadoutPage = loadoutPageOf(registry, hangar.loadout, kind, id);
          if (kind === 'striker') this.loadoutNation = registry.striker(id).nationality;
          this.setTab('loadout');
        },
      },
    });
  }

  private researchTab(): Node[] {
    const { registry, hangar } = this;
    const nations: string[] = [...new Set(registry.strikers.map((s) => s.nationality))];
    const pages = [...nations, 'weapons'];
    const page = researchPage(pages, this.researchNation, registry.character(hangar.characterId).nationality);
    const weapons = page === 'weapons';
    this.treeKey = `research:${page}`;
    const label = (key: string) => (key === 'weapons' ? '武器' : NATION[key as CharacterData['nationality']]);
    return [
      this.chips(
        pages.map((n) => [
          `nation:${n}`,
          label(n),
          n === page,
          () => {
            this.researchNation = n;
            this.specId = null;
            this.render();
          },
        ]),
      ),
      weapons ? this.weaponResearch() : this.strikerTreeView(page, (id) => this.gearCard('striker', id, `tree:${id}`, { strikerId: id })),
    ];
  }

  private weaponResearch(): HTMLElement {
    const { registry } = this;
    this.tree = weaponTree(registry);
    return treeView({
      layout: this.tree,
      cell: { width: 156, height: 96 },
      columnLabel: (key) => KIND[key as WeaponData['kind']],
      tierLabel: roman,
      node: (id) => {
        const patch = registry.weapon(id).slots.includes('main') ? { mainWeaponId: id } : { secondaryWeaponId: id };
        return this.gearCard('weapon', id, `arm:${id}`, patch);
      },
    });
  }

  private settingsTab(): Node[] {
    const { settings } = this.hangar.save;
    const range = el('input', { key: 'set:sensitivity' });
    Object.assign(range, { type: 'range', min: '0.1', max: '5', step: '0.1', value: String(settings.mouseSensitivity) });
    const value = el('span', { text: settings.mouseSensitivity.toFixed(1) });
    const change = () => {
      this.hangar.setSettings({ mouseSensitivity: Number(range.value) });
      value.textContent = Number(range.value).toFixed(1);
    };
    range.addEventListener('input', change);
    range.addEventListener('change', change);
    const toggle = (key: 'invertY' | 'holdToShield' | 'holdToAim' | 'reduceFlashes' | 'showTips', label: string, on: string, off: string) =>
      this.option(`set:${key}`, label, settings[key] ? on : off, false, null, () => {
        this.changeSettings({ [key]: !this.hangar.save.settings[key] });
        this.render();
      });
    const volume = (key: 'masterVolume' | 'bgmVolume' | 'sfxVolume', label: string) => {
      const input = el('input', { key: `set:${key}` });
      Object.assign(input, { type: 'range', min: '0', max: '1', step: '0.05', value: String(settings[key]) });
      const shown = el('span', { text: `${Math.round(settings[key] * 100)}%` });
      const apply = () => {
        this.changeSettings({ [key]: Number(input.value) });
        shown.textContent = `${Math.round(Number(input.value) * 100)}%`;
      };
      input.addEventListener('input', apply);
      input.addEventListener('change', apply);
      return el('label', { class: 'hg-slider' }, el('span', { text: label }), input, shown);
    };
    const quality = (value: Settings['quality'], label: string) =>
      this.option(`set:quality:${value}`, label, '', settings.quality === value, null, () => {
        this.changeSettings({ quality: value });
        this.render();
      });
    const difficulty = (value: Settings['difficulty'], label: string) =>
      this.option(`set:difficulty:${value}`, label, '', settings.difficulty === value, null, () => {
        this.changeSettings({ difficulty: value });
        this.render();
      });
    return [
      this.group('難度', difficulty('relaxed', '輕鬆'), difficulty('normal', '標準'), difficulty('hard', '困難'), difficulty('ace', '王牌')),
      this.group('教學', toggle('showTips', '情境提示', '開啟', '關閉')),
      el('label', { class: 'hg-slider' }, el('span', { text: '視角靈敏度' }), range, value),
      this.group(
        '操作',
        toggle('invertY', '垂直視角', '反轉', '正常'),
        toggle('holdToShield', '護盾按法', '按住展開', '按一下切換'),
        toggle('holdToAim', '瞄準按法', '按住', '切換'),
      ),
      volume('masterVolume', '主音量'),
      volume('sfxVolume', '音效'),
      volume('bgmVolume', '音樂'),
      this.group('畫面', toggle('reduceFlashes', '降低閃光', '開啟', '關閉')),
      this.group('畫質', quality('low', '低'), quality('medium', '中'), quality('high', '高')),
    ];
  }

  private changeSettings(patch: Partial<Settings>): void {
    this.hangar.setSettings(patch);
    this.actions.settingsChanged(this.hangar.save.settings);
  }

  private renderPanel(): void {
    const current = this.hangar.panel();
    // Hovering compares current with the choice; otherwise the last change stays visible.
    const [from, to] = this.preview ? [current, this.preview] : [this.before ?? current, current];
    const heading = this.preview ? '預覽：目前 → 選擇後' : this.before ? '已套用：變更前 → 目前' : '目前配裝';
    const errors = loadoutErrors(this.registry, this.hangar.save, this.hangar.characterId, this.hangar.loadout);
    const s = to.stats;
    const extra = [
      `極速 ${s.maxSpeedMps.toFixed(1)}・加速 ${s.accelMps2.toFixed(1)}・迴轉 ${s.turnRateDegPerSec.toFixed(0)}`,
      `Boost 耗魔 ${to.boostMpPerSec.toFixed(1)}/s・後座 ${s.recoilPeakDeg.toFixed(1)}°・散佈 ${s.spreadDeg.toFixed(2)}°`,
      ...(to.melee ? [`近戰每次：裝甲 ${to.melee.armor.toFixed(0)}・核心 ${to.melee.core.toFixed(0)}`] : []),
    ];
    const spec = this.tree && /^(research:(?!weapons)|loadout:striker)/.test(this.treeKey) ? this.specView() : null;
    this.panelInfo.replaceChildren(
      el('div', { class: 'hg-heading', text: heading }),
      ...this.metrics(from, to),
      ...(this.message ? [el('div', { class: 'hg-message', text: this.message })] : []),
      ...errors.map((code) => el('div', { class: 'hg-error', text: `✖ ${ERROR_TEXT[code]}` })),
      ...(spec ? [spec] : extra.map((text) => el('div', { class: 'hg-extra', text }))),
      ...(this.tab === 'roster' ? [this.detail()] : []),
    );
  }

  /** Full figures of one striker, each compared with the equipped one for the active pilot. */
  private specView(): HTMLElement {
    const { registry, hangar } = this;
    const equippedId = hangar.loadout.strikerId;
    const shown = registry.striker(this.specId ?? equippedId);
    const equipped = registry.striker(equippedId);
    const now = hangar.panel();
    const then = shown.id === equippedId ? now : this.panelFor(hangar.save, { strikerId: shown.id });
    const kmh = registry.tuning.flight.displayKmhPerMps;
    /** `better` is the sign of an improvement. */
    const row = (name: string, a: number, b: number, digits: number, unit: string, better: 1 | -1 = 1) => {
      const delta = Number((a - b).toFixed(digits));
      return el(
        'div',
        { class: 'hg-spec-row' },
        el('span', { text: name }),
        el('b', { text: `${a.toFixed(digits)}${unit}` }),
        el('span', {
          class: delta === 0 ? 'hg-same' : delta * better > 0 ? 'hg-gain' : 'hg-loss',
          text: delta === 0 ? '—' : `${delta > 0 ? '▲' : '▼'}${signed(delta, digits)}`,
        }),
      );
    };
    const text = (name: string, value: string) =>
      el('div', { class: 'hg-spec-text' }, el('span', { text: name }), el('span', { text: value }));
    const jet = shown.jetEngine;
    const radar = shown.radar;
    return el(
      'div',
      { class: 'hg-spec' },
      el('h2', { text: shown.displayName }),
      el('p', {
        class: 'hg-note',
        text: `${NATION[shown.nationality]}・${CATEGORY[shown.category]}・${shown.year}・${roman(shown.tier)} 階${shown.id === equippedId ? '・裝備中' : `\n比較對象：${equipped.displayName}`}`,
      }),
      row('極速', then.stats.maxSpeedMps * kmh, now.stats.maxSpeedMps * kmh, 0, ' km/h'),
      row('加速', then.stats.accelMps2, now.stats.accelMps2, 1, ' m/s²'),
      row('迴轉', then.stats.turnRateDegPerSec, now.stats.turnRateDegPerSec, 0, ' °/s'),
      row('負重', shown.refPayloadKg, equipped.refPayloadKg, 0, ' kg'),
      row('Boost 耗魔', then.boostMpPerSec, now.boostMpPerSec, 1, '/s', -1),
      row('魔力門檻', shown.reqMpMax, equipped.reqMpMax, 0, '', -1),
      row('回魔需求', shown.reqMpRegenPerSec, equipped.reqMpRegenPerSec, 1, '/s', -1),
      text(
        '可靠性',
        jet ? `引擎故障 ${(jet.faultChancePerSec * 100).toFixed(1)}%/s（持續 ${jet.faultDurationSec} 秒），會過熱` : '穩定，無引擎故障',
      ),
      text('雷達', radar ? `鎖定距離 ×${radar.lockRangeMul}・搜索 ${radar.senseRangeM} m・${radar.senseCount} 目標` : '無'),
    );
  }

  private renderQuick(): void {
    const quickUpgrades: Node[] = [];
    const { loadout, save } = this.hangar;
    for (const [target, itemId, label] of [
      ['striker', loadout.strikerId, '機體'],
      ['weapon', loadout.mainWeaponId, '主武'],
    ] as const) {
      if (target === 'weapon' && !this.registry.weapon(itemId).ranged) continue;
      const records: Levels = (target === 'striker' ? save.upgradeLevels.strikers : save.upgradeLevels.weapons)[itemId] ?? {};
      const kind = target === 'weapon' ? this.registry.weapon(itemId).kind : null;
      for (const u of this.registry.upgrades.filter((x) => x.target === target && (!kind || x.appliesToKinds.includes(kind)))) {
        const lv = records[u.id] ?? 0;
        if (lv >= u.maxLevel) continue;
        const cost = u.costByLevel[lv]!;
        const button = el('button', {
          key: `qup:${itemId}:${u.id}`,
          text: `${label}${u.displayName}→Lv${lv + 1}`,
          onClick: () =>
            this.transaction(`升級 ${label}・${u.displayName}`, cost, upgrade(this.registry, save, target, itemId, u.id), effectLines(u, lv + 1), () =>
              this.hangar.upgrade(target, itemId, u.id),
            ),
        });
        // Keeps focus where it is: blurring a previewing card would move this button mid-click.
        button.addEventListener('mousedown', (e) => e.preventDefault());
        quickUpgrades.push(button);
      }
    }
    this.quickBox.hidden = quickUpgrades.length === 0;
    this.quickBox.replaceChildren(...quickUpgrades);
  }

  private detail(): HTMLElement {
    const c = this.registry.character(this.inspected ?? this.hangar.characterId);
    return el(
      'div',
      { class: 'hg-detail' },
      el('h2', { text: c.displayName }),
      ...this.characterLines(c).map((text) => el('p', { text })),
    );
  }

  /** The four figures that must stay visible without scrolling (03 §3.7). */
  private metrics(from: Panel, to: Panel): HTMLElement[] {
    const row = (name: string, values: [number, number, number, string?][], status: string) => {
      const text = values.map(([a, b, digits, label]) => {
        const shown = a.toFixed(digits) === b.toFixed(digits) ? b.toFixed(digits) : `${a.toFixed(digits)} → ${b.toFixed(digits)}`;
        const delta = Number((b - a).toFixed(digits));
        const unit = label === '%' ? '%' : '';
        return `${label && !unit ? `${label} ` : ''}${shown}${unit}${delta ? ` ${delta > 0 ? '▲' : '▼'}${signed(delta, digits)}` : ''}`;
      });
      return el(
        'div',
        { class: 'hg-metric' },
        el('div', {}, el('b', { text: name }), el('span', { text: ` ${status}` })),
        el('div', { class: 'hg-values', text: text.join('  ') }),
      );
    };
    const s = to.stats;
    const load =
      s.loadState === 'OVERLOAD'
        ? `${LOAD_TEXT[s.loadState]}（耗魔×${s.mpCostMul.toFixed(2)} 盾×${s.shieldDecayMul.toFixed(2)} 回×${s.mpRegenMul.toFixed(2)}）`
        : LOAD_TEXT[s.loadState];
    return [
      row('推重比', [[from.stats.twr, s.twr, 2]], TWR_TEXT[to.twrGrade]),
      row('魔力負載', [[from.stats.magicLoad * 100, s.magicLoad * 100, 0, '%']], load),
      row(
        '破甲效率',
        [
          [from.armorBurst, to.armorBurst, 0, '瞬'],
          [from.armorSustained, to.armorSustained, 0, '續'],
        ],
        `貫穿 AV ${to.pierceArmor.toFixed(1)}`,
      ),
      row(
        '對核心火力',
        [
          [from.coreBurst, to.coreBurst, 0, '瞬'],
          [from.coreSustained, to.coreSustained, 0, '續'],
        ],
        '',
      ),
    ];
  }

  private renderDialog(): void {
    const dialog = this.dialog;
    this.dialogBox.hidden = !dialog;
    if (!dialog) return this.dialogBox.replaceChildren();
    this.dialogBox.replaceChildren(
      el(
        'div',
        { class: 'hg-box' },
        el('h2', { text: dialog.title }),
        el(
          'div',
          { class: 'hg-body' },
          ...dialog.lines.map((text) => el('p', { text })),
          ...(dialog.after ? this.metrics(this.hangar.panel(), dialog.after) : []),
        ),
        el(
          'div',
          { class: 'hg-buttons' },
          el('button', { key: 'dlg:close', text: dialog.confirm ? '取消' : '關閉', onClick: () => this.close() }),
          dialog.confirm
            ? el('button', {
                key: 'dlg:ok',
                text: dialog.confirm.label,
                onClick: () => {
                  const run = dialog.confirm!.run;
                  this.dialog = null;
                  this.renderDialog();
                  run();
                  if (this.root.hidden || this.dialog) return;
                  this.render();
                  this.restoreFocus();
                },
              })
            : null,
        ),
      ),
    );
  }
}
