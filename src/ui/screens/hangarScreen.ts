/** Hangar DOM screen (05 §5.7). Text and plain controls only; every data string goes through textContent. */
import type { AmmoType, AssetSource, CharacterData, Cost, Levels, SaveData, SavedLoadout, Selection, StrikerData, UpgradeData, VrmFitConfig, WeaponData, MissionData } from '../../core/types';
import type { Registry } from '../../data/registry';
import { patchLoadout, type Hangar } from '../../hangar/hangar';
import { panelOf, type Panel } from '../../hangar/panel';
import { waitingPilot } from '../../hangar/roster';
import { isOwned, loadoutErrors, selectionOf, trainingOf, unlockedAmmo } from '../../hangar/rules';
import { trainingMul } from '../../stats/formulas';
import { missingRequirements, unlock, upgrade, type TransactionResult } from '../../hangar/transactions';
import { PadNavigator, readPad, type NavAction } from '../../input/padNav';
import type { Loaded } from '../../save/save';
import { el, isGhostClick, neighbour, type Direction } from './dom';
import { roman, treeView } from './treeView';
import { UnitViewer, type OpenUnitView } from './unitViewer';
import { VrmPreviewPanel } from './vrmPreviewPanel';
import {
  affordable,
  moduleId,
  moduleTree,
  researchStatus,
  NO_WEAPON,
  loadoutPageOf,
  optionTree,
  researchPage,
  isFolder,
  strikerCategoryTree,
  treeStep,
  weaponTree,
  FAMILY,
  SQUAD,
  branchOf,
  dedicatedStrikers,
  openFamilyOf,
  revealFamily,
  variantsOf,
  type Branch,
  type NodeStatus,
  type StrikerGroup,
  type TreeLayout,
} from '../../hangar/tree';
import { abilityGuide } from '../abilityGuide';
import {
  bonusText,
  clock,
  CATEGORY,
  debriefLines,
  effectLines,
  ERROR_TEXT,
  GROUP,
  KIND,
  LOAD_TEXT,
  NATION,
  NO_PILOT,
  objectiveText,
  REJECT_TEXT,
  STATUS,
  TWR_TEXT,
  VARIANT_BADGE,
  VARIANT_NOTE,
  loadNoticeLines,
} from './labels';
import { followingMission, missionUnlocked, nextMission, strikersOpenedBy } from '../../hangar/settlement';
import { restrictionLines } from '../../hangar/sortieRules';
import { findStrikers, STRIKER_FILTERS, STRIKER_SORTS, type StrikerFilter, type StrikerQuery } from './strikerFilter';
import type { MissionResult, Settings } from '../../core/types';

export interface HangarActions {
  sortie(selection: Selection, missionId: string): void;
  retrySave(): void;
  settingsChanged(settings: Settings): void;
  /** Opens the 3D view of a flight unit on a canvas. */
  unitView: OpenUnitView;
  /** Optional in-memory VRM preview override hooks (never persisted to disk or save). */
  setVrmOverride?: (characterVisualId: string, source: AssetSource | null) => void;
  updateVrmFit?: (characterVisualId: string, fit: VrmFitConfig) => void;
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

interface DialogAction { label: string; run: () => void; primary?: boolean }

interface Dialog {
  title: string;
  lines: string[];
  confirm: DialogAction | null;
  /** Further choices, left of the confirm button. */
  extra?: DialogAction[];
  /** Wording of the button that only closes; it depends on `confirm` otherwise. */
  closeLabel?: string;
  /** Panel after the action, compared with the current one. */
  after?: Panel;
}

/** Search results drawn at first, and added by each "show more". */
const RESULT_PAGE = 60;

const costText = (c: Cost) => `補給 ${c.supplyPoints}・殘骸 ${c.coreSalvage}`;
const signed = (value: number, digits: number) => `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;

/** No pressed state means a plain action. */
type Chip = [key: string, label: string, pressed: boolean | undefined, run: () => void];

export class HangarScreen {
  private tab: Tab = 'loadout';
  /** Mission picked for the next sortie; null follows the campaign. */
  private missionId: string | null = null;
  /** Chapter page of the mission tab; null follows the selected mission. */
  private chapter: string | null = null;
  private rosterFilter: 'all' | 'joined' | 'waiting' = 'all';
  /** Search over every nation's units, shown instead of the striker trees while open. */
  private finding = false;
  private readonly query: StrikerQuery = { text: '', filter: 'all', sort: 'tier' };
  private resultLimit = RESULT_PAGE;
  /** Kept apart from the search field, so typing never replaces the field (or an open input method). */
  private readonly resultBox = el('div', { class: 'hg-results' });
  private readonly resultNote = el('span', { class: 'hg-note hg-count' });
  private researchNation: string | null = null;
  /** Nation shown by the loadout striker tree; null follows the equipped striker. */
  private loadoutNation: string | null = null;
  /** Unfolded family per branch and nation, both tree tabs; no entry follows the equipped striker. */
  private readonly openFamily: Record<Branch, Map<string, string | null>> = { refit: new Map(), special: new Map() };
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
  /** Scroll offsets per tree, and the unit that was equipped when it was left. */
  private readonly treeScroll = new Map<string, [number, number, string]>();
  private treeEquipped = '';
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
  private readonly unitViewer: UnitViewer;
  private readonly vrmPreview: VrmPreviewPanel;

  constructor(
    private readonly root: HTMLElement,
    private readonly registry: Registry,
    private readonly hangar: Hangar,
    private readonly actions: HangarActions,
  ) {
    this.unitViewer = new UnitViewer(actions.unitView);
    this.vrmPreview = new VrmPreviewPanel({
      onOverride: (characterVisualId, source) => actions.setVrmOverride?.(characterVisualId, source),
      onFitChange: (characterVisualId, fit) => {
        actions.updateVrmFit?.(characterVisualId, fit);
        this.unitViewer.updateVrmFit(characterVisualId, fit);
      },
      onChanged: () => this.renderPanel(),
    });
    const main = el('div', { class: 'hg-main' }, this.content, this.panelBox);
    this.panelBox.append(this.unitViewer.box, this.panelInfo, this.quickBox);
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
    // A phone turned after the start: the tree was laid out for the other shape, so find the equipped unit again.
    window.matchMedia('(orientation: portrait)').addEventListener('change', () => {
      if (!this.root.hidden) this.showPressed();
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
    this.unitViewer.show(null);
    if (this.vrmPreview.hasActivePreview) this.vrmPreview.clear();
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

  loadNotice(loaded: Loaded): void {
    const lines = loadNoticeLines(loaded);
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
    const input = e.target instanceof HTMLInputElement;
    // The input method owns the keys while it composes.
    if (e.isComposing) return;
    // A key still held from the sortie must not press the button that just took focus.
    if (e.repeat && !input && (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
      e.preventDefault();
      return;
    }
    const arrows: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const direction = arrows[e.code];
    if (direction && !(input && (direction === 'left' || direction === 'right'))) {
      e.preventDefault();
      this.move(direction);
    } else if (e.code === 'Escape' && this.dialog) {
      e.preventDefault();
      this.close();
    } else if (e.code === 'Escape' && this.finding && this.showsStrikers()) {
      e.preventDefault();
      this.setFinding(false);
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
    } else if (action === 'back') {
      if (this.dialog) this.close();
      else if (this.finding && this.showsStrikers()) this.setFinding(false);
    }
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
    this.chapter = null;
    this.content.scrollTop = 0;
    this.render();
    // A chapter can be longer than the screen, so its list opens at the mission the next sortie flies.
    if (tab === 'mission') this.content.querySelector('.hg-options [aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
  }

  /** The tab on screen has the striker trees, so the search can take their place. */
  private showsStrikers(): boolean {
    return this.tab === 'research' || (this.tab === 'loadout' && this.loadoutPage === 'striker');
  }

  private setFinding(on: boolean): void {
    this.finding = on;
    this.preview = null;
    this.specId = null;
    this.resultLimit = RESULT_PAGE;
    this.render();
    this.content.querySelector<HTMLElement>(`[data-key="${on ? 'find:close' : 'find:open'}"]`)?.focus();
  }

  /** Opens the loadout tab at the units a search finds. */
  private findIn(filter: StrikerFilter): void {
    this.query.text = '';
    this.query.filter = filter;
    this.loadoutPage = 'striker';
    this.setTab('loadout');
    this.setFinding(true);
    // Shows which filter is on: the bar is wider than a phone.
    this.content.querySelector<HTMLElement>(`[data-key="find:${filter}"]`)?.focus();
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
    if (!this.dialog) this.returnKey = (document.activeElement as HTMLElement | null)?.dataset.key ?? 'sortie';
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
    const check = this.hangar.sortie(mission.id);
    const selection = check.selection;
    const rules = restrictionLines(this.registry, mission);
    if (!selection) {
      const lines = check.errors.map((code) => `${ERROR_TEXT[code]}（${code}）`);
      if (check.characterId !== this.hangar.characterId) {
        lines.push(`以 ${this.registry.character(check.characterId).displayName} 的配裝檢查，請切換到她調整`);
      }
      this.open({ title: '無法出擊', lines: rules.length > 0 ? [...lines, `「${mission.displayName}」的出擊限定：`, ...rules] : lines, confirm: null });
      return;
    }
    const { rankTimeSec: rank, clearReward: reward } = mission;
    // A called-in leader and a lent unit last this sortie only.
    const stand = check.characterId !== this.hangar.characterId;
    const lines = [
      mission.briefing,
      ...rules.map((line) => `◆ ${line}`),
      ...(stand ? [`本任務由 ${this.registry.character(check.characterId).displayName} 以她的配裝出擊；目前角色與配裝不變`] : []),
      `目標：${objectiveText(mission)}`,
      `評價時間 S ${clock(rank.s)} / A ${clock(rank.a)} / B ${clock(rank.b)}`,
      `通關獎勵 補給 ${reward.supplyPoints}・殘骸 ${reward.coreSalvage}（另計擊墜，依評價調整）`,
    ];
    if (check.overload) {
      const s = check.panel!.stats;
      lines.push(
        `⚠ 魔力過載 ${Math.round(s.magicLoad * 100)}%：耗魔 ×${s.mpCostMul.toFixed(2)}・護盾 ×${s.shieldDecayMul.toFixed(2)}・回魔 ×${s.mpRegenMul.toFixed(2)}`,
      );
    }
    this.open({
      title: `任務簡報：${mission.displayName}`,
      lines,
      confirm: {
        label: check.overload ? '過載出擊' : '出擊',
        primary: true,
        run: () => this.actions.sortie(selection, mission.id),
      },
    });
  }

  /** Settlement of the sortie just flown (DEBRIEF). */
  debrief(result: MissionResult, joined: readonly string[] = []): void {
    // The picked mission is done; follow the campaign again. A failed one stays picked for another try.
    this.missionId = result.success ? null : result.missionId;
    this.chapter = null;
    const { registry } = this;
    const { save } = this.hangar;
    const next = result.success ? followingMission(registry, save, result.missionId) : null;
    const firstClear = result.success && save.missions[result.missionId]?.clearCount === 1;
    const opened = firstClear ? strikersOpenedBy(registry, result.missionId).length : 0;
    const again: DialogAction = { label: '再次出擊', run: () => this.flyAgain(result.missionId) };
    this.open({
      title: '作戰結算',
      lines: [
        ...debriefLines(result, registry.mission(result.missionId), save.resources, joined.map((id) => registry.character(id).displayName)),
        ...(opened > 0 ? [`新開放研發：飛行腳 ${opened} 架`] : []),
      ],
      closeLabel: '回整備庫',
      extra: next ? [again] : [],
      confirm: next
        ? {
            label: `下一關：${registry.mission(next).displayName}`,
            primary: true,
            run: () => {
              this.missionId = next;
              this.trySortie();
            },
          }
        : { ...again, primary: true },
    });
    this.root.querySelector<HTMLElement>('[data-key="dlg:ok"]')?.focus();
  }

  /** Straight back into the same mission; the briefing only returns when there is something to confirm. */
  private flyAgain(missionId: string): void {
    this.missionId = missionId;
    const { selection, overload } = this.hangar.sortie(missionId);
    if (selection && !overload) this.actions.sortie(selection, missionId);
    else this.trySortie();
  }

  private missionTab(): Node[] {
    const { save } = this.hangar;
    const selected = this.selectedMission();
    const chapters = new Map<string, MissionData[]>();
    // Side stories come after the campaign, one page each.
    for (const m of [...this.registry.missions, ...this.registry.sideMissions]) chapters.set(m.chapter, [...(chapters.get(m.chapter) ?? []), m]);
    const names = [...chapters.keys()];
    const chapter = researchPage(names, this.chapter, this.registry.mission(selected).chapter);
    const missions = chapters.get(chapter)!;
    const cleared = (list: MissionData[]) => list.filter((m) => save.missions[m.id]?.clearCount).length;
    const cards = missions.map((m) => {
      const open = missionUnlocked(this.registry, save, m.id);
      const record = save.missions[m.id];
      const note = !open
        ? `🔒 需先完成「${this.registry.mission(m.prerequisiteMissionId!).displayName}」`
        : m.objective.type === 'endless'
          ? `紀錄：最高分 ${save.endlessRecord?.highScore ?? 0}・最高第 ${save.endlessRecord?.bestWave ?? 0} 波`
          : record?.clearCount
            ? `✔ 已完成 ${record.clearCount} 次・最佳 ${record.bestRank} ${clock(record.bestTimeSec ?? 0)}`
            : '○ 尚未完成';
      const reward = m.clearReward.supplyPoints > 0 ? `獎勵 ${costText(m.clearReward)}` : '';
      const title = m.objective.type === 'endless' ? m.displayName : m.sideStory ? `支線 ${missions.indexOf(m) + 1}. ${m.displayName}` : `${m.order}. ${m.displayName}`;
      const button = this.option(
        `mission:${m.id}`,
        title,
        [objectiveText(m), ...restrictionLines(this.registry, m), reward, record?.clearCount ? '' : this.unlockText(m.id), note].filter(Boolean).join('\n'),
        open && m.id === selected,
        null,
        () => {
          // A second press on the chosen mission reads its briefing.
          if (m.id === this.selectedMission()) return this.trySortie();
          this.missionId = m.id;
          this.render();
        },
        !open,
      );
      button.classList.add('hg-wide');
      return button;
    });
    const group = this.group(`${chapter}（${cleared(missions)}/${missions.length}）`, ...cards);
    group.classList.add('hg-chapter');
    const pages = this.chips(
      names.map((name) => {
        const list = chapters.get(name)!;
        const done = cleared(list);
        const open = list.some((m) => missionUnlocked(this.registry, save, m.id));
        return [
          `chapter:${name}`,
          `${open ? '' : '🔒 '}${list[0]!.sideStory ? name : name.split(' ')[0]} ${done === list.length ? '✔' : `${done}/${list.length}`}`,
          name === chapter,
          () => {
            this.chapter = name;
            this.content.scrollTop = 0;
            this.render();
          },
        ];
      }),
    );
    pages.classList.add('hg-one-row');
    return [
      pages,
      group,
      el('p', { class: 'hg-note', text: '再按一次已選的任務，或按右上角「出擊」，即可閱讀簡報並出發。' }),
      ...(missions[0]!.sideStory ? [el('p', { class: 'hg-note', text: '支線不影響主線進度與角色加入；限定的角色與借用機只用於該次出擊，結束後原本的角色與配裝不變。' })] : []),
    ];
  }

  /** What a first clear brings besides the reward. */
  private unlockText(missionId: string): string {
    const joins = this.registry.characters.filter((c) => c.availability === 'mvp' && c.requiresMissionId === missionId);
    const units = strikersOpenedBy(this.registry, missionId).length;
    const parts = [...(joins.length > 0 ? [`${joins.map((c) => c.displayName).join('、')} 加入`] : []), ...(units > 0 ? [`開放研發 ${units} 架`] : [])];
    return parts.length > 0 ? `首次通關：${parts.join('・')}` : '';
  }

  private transaction(title: string, cost: Cost, result: TransactionResult, lines: string[], run: () => TransactionResult, extra: DialogAction[] = []): void {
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
      extra,
      // A refused request is still sent, so it is reported like any other.
      confirm: {
        label: result.ok ? '確認' : '仍要嘗試',
        primary: result.ok,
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
    const old = this.content.querySelector('.tt-scroll, .hg-results');
    if (old) this.treeScroll.set(this.treeKey, [old.scrollLeft, old.scrollTop, this.treeEquipped]);
    this.treeEquipped = this.hangar.loadout.strikerId;
    const shownKey = old ? this.treeKey : '';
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
    this.content.classList.toggle('hg-tree-view', this.tree !== null || (this.finding && this.showsStrikers() && this.resultBox.isConnected));
    const scroll = this.content.querySelector('.tt-scroll, .hg-results');
    // The chip bars scroll sideways on narrow screens.
    for (const chip of this.content.querySelectorAll('.hg-nation-bar [aria-pressed="true"]')) {
      chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    if (!scroll) return;
    // Module trees grow upwards, so they open at level I.
    const kept = this.treeScroll.get(this.treeKey);
    // A nation tree left with another unit equipped opens at the new one, unless that change was made in it.
    const moved = !!kept && this.treeKey !== shownKey && this.showsStrikers() && kept[2] !== this.treeEquipped;
    const stored = moved ? undefined : kept;
    const [left, top] = stored ?? [0, this.tab === 'upgrade' ? scroll.scrollHeight : 0];
    scroll.scrollLeft = left;
    scroll.scrollTop = top;
    // Nation trees are larger than a phone's screen: a tree seen for the first time opens at the equipped unit.
    if (!stored && this.tab !== 'upgrade') {
      this.showPressed();
    }
  }

  private showPressed(): void {
    this.content.querySelector('.tt-scroll [aria-pressed="true"], .hg-results [aria-pressed="true"]')?.scrollIntoView({ block: 'center', inline: 'center' });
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
      if (this.finding) return [chips, ...this.searchView('loadout:striker:find')];
      const nations: string[] = [...new Set(registry.strikers.map((s) => s.nationality))];
      const nation = researchPage(nations, this.loadoutNation, registry.striker(loadout.strikerId).nationality);
      this.treeKey = `loadout:striker:${nation}`;
      return [
        chips,
        this.chips([
          this.findChip(),
          ...nations.map((n): Chip => [
            `fleet:${n}`,
            NATION[n as CharacterData['nationality']],
            n === nation,
            () => {
              this.loadoutNation = n;
              this.specId = null;
              this.render();
            },
          ]),
        ]),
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
        tierLabel: page === 'options' ? (tier) => (tier === 1 ? '武器' : '掛載') : (tier) => roman(tier),
        node,
      }),
    ];
  }

  private findChip(): Chip {
    return ['find:open', '🔍 搜尋・篩選', undefined, () => this.setFinding(true)];
  }

  /** Search over all nations: the filter bar and the matching cards. */
  private searchView(key: string): Node[] {
    const { query } = this;
    this.treeKey = key;
    const input = el('input', { key: 'find:text', class: 'hg-search' });
    Object.assign(input, { type: 'search', value: query.text, placeholder: '名稱・國家・分類・年份・角色', maxLength: 40, autocomplete: 'off' });
    input.setAttribute('aria-label', '搜尋飛行腳');
    input.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' || e.isComposing) return;
      // The same key press would go on to click the card.
      e.preventDefault();
      this.resultBox.querySelector<HTMLElement>('button')?.focus();
    });
    input.addEventListener('input', () => {
      query.text = input.value;
      this.resultLimit = RESULT_PAGE;
      this.specId = null;
      this.renderResults();
      this.resultBox.scrollTop = 0;
    });
    const redraw = () => {
      this.resultLimit = RESULT_PAGE;
      this.render();
      this.resultBox.scrollTop = 0;
    };
    const sort = STRIKER_SORTS.findIndex(([id]) => id === query.sort);
    const bar = this.chips([
      ['find:close', '✕ 科技樹', undefined, () => this.setFinding(false)],
      ...STRIKER_FILTERS.map(([id, label]): Chip => [
        `find:${id}`,
        label,
        query.filter === id,
        () => {
          query.filter = id;
          redraw();
        },
      ]),
      [
        'find:sort',
        `排序：${STRIKER_SORTS[sort]![1]}`,
        undefined,
        () => {
          query.sort = STRIKER_SORTS[(sort + 1) % STRIKER_SORTS.length]![0];
          redraw();
        },
      ],
    ]);
    bar.firstElementChild!.after(input);
    bar.append(this.resultNote);
    this.renderResults();
    return [bar, this.resultBox];
  }

  private renderResults(): void {
    const { registry, hangar, query } = this;
    const found = findStrikers(registry, hangar.save, hangar.characterId, query);
    const slot = this.tab === 'loadout';
    const equipped = registry.striker(hangar.loadout.strikerId);
    const kmh = registry.tuning.flight.displayKmhPerMps;
    const delta = (name: string, a: number, b: number) => {
      const d = Math.round(a - b);
      return `${name}${d === 0 ? ' —' : d > 0 ? `▲${d}` : `▼${-d}`}`;
    };
    const cards = found.slice(0, this.resultLimit).map((s) => {
      const { id } = s;
      const card = slot
        ? this.gearCard('striker', id, `striker:${id}`, { strikerId: id }, id === equipped.id)
        : this.gearCard('striker', id, `tree:${id}`, { strikerId: id });
      card.classList.add('hg-result');
      const text =
        id === equipped.id
          ? NATION[s.nationality]
          : `${NATION[s.nationality]}｜${delta('速', s.maxSpeedMps * kmh, equipped.maxSpeedMps * kmh)} ${delta('迴', s.turnRateDegPerSec, equipped.turnRateDegPerSec)} ${delta('載', s.refPayloadKg, equipped.refPayloadKg)}`;
      card.firstElementChild!.after(el('span', { class: 'tt-info', text }));
      return card;
    });
    const rest = found.length - cards.length;
    this.resultNote.textContent = `${found.length} 架`;
    const empty = query.filter === 'mine' ? '目前角色沒有符合的專用機。' : '沒有符合的飛行腳，請換個關鍵字或篩選。';
    this.resultBox.replaceChildren(
      ...cards,
      ...(found.length === 0 ? [el('p', { class: 'hg-note', text: empty })] : []),
      ...(rest > 0
        ? [
            el('button', {
              key: 'find:more',
              text: `顯示更多（還有 ${rest} 架）`,
              onClick: () => {
                const first = found[this.resultLimit]!.id;
                this.resultLimit += RESULT_PAGE;
                this.render();
                this.resultBox.querySelector<HTMLElement>(`[data-key$=":${CSS.escape(first)}"]`)?.focus();
              },
            }),
          ]
        : []),
    );
  }

  /** A nation's technology tree; each row band is a year, or the few years sharing its row. */
  private strikerTreeView(nation: string, node: (id: string) => HTMLElement): HTMLElement {
    const equippedId = this.hangar.loadout.strikerId;
    const open = openFamilyOf(this.registry, this.openFamily.refit, nation, equippedId, 'refit');
    const squad = openFamilyOf(this.registry, this.openFamily.special, nation, equippedId, 'special');
    this.tree = strikerCategoryTree(this.registry, nation, open, squad);
    return treeView({
      layout: this.tree,
      cell: { width: 148, height: 70 },
      small: { width: 116, height: 30, is: isFolder },
      columnLabel: (key) => GROUP[key as StrikerGroup],
      tierLabel: (year, last = year) => (last === year ? `${year}` : `${year}\n–${last}`),
      node: (id) => {
        if (id.startsWith(FAMILY)) return this.familyCard(nation, id.slice(FAMILY.length), 'refit', open);
        if (id.startsWith(SQUAD)) return this.familyCard(nation, id.slice(SQUAD.length), 'special', squad);
        return node(id);
      },
    });
  }

  /** A folder under a base unit: unfolds that branch of its variants, folding the same branch of any other family. */
  private familyCard(nation: string, baseId: string, branch: Branch, open: string | null): HTMLButtonElement {
    const { registry, hangar } = this;
    const { save, characterId, loadout } = hangar;
    const variants = variantsOf(registry, baseId).filter((v) => branchOf(v) === branch);
    const expanded = open === baseId;
    const owned = variants.filter((v) => isOwned(registry, save, characterId, 'striker', v.id)).length;
    // One line on the card; the tooltip and the accessible name spell the marks out.
    const marks = [
      ...(variants.some((v) => v.id === loadout.strikerId) ? [['●', '裝備中']] : []),
      ...(variants.some((v) => v.pilotBonus?.some((b) => b.characterIds.includes(characterId))) ? [['★', '有目前角色專用機']] : []),
    ];
    const key = (branch === 'refit' ? FAMILY : SQUAD) + baseId;
    const count = `${owned}／${variants.length}`;
    const name = branch === 'refit' ? '改型' : '隊長機・航空隊';
    const short = branch === 'refit' ? '改型' : '隊長機';
    const button = this.card(
      key,
      [`${expanded ? '▾' : '▸'} ${short} ${count}${marks.length > 0 ? ` ${marks.map(([mark]) => mark).join('')}` : ''}`],
      null,
      null,
      () => {
        this.openFamily[branch].set(nation, expanded ? null : baseId);
        this.render();
        // Folding a family above moves this card, so bring it back into view.
        this.content.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      },
    );
    button.removeAttribute('aria-pressed');
    button.setAttribute('aria-expanded', String(expanded));
    button.dataset.class = 'family';
    const full = [`${registry.striker(baseId).displayName} ${name} ${count}`, ...marks.map(([, text]) => text)];
    button.title = [...full, expanded ? '點擊收合' : '點擊展開'].join('\n');
    button.setAttribute('aria-label', full.join('，'));
    return button;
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
      const locked = !registry.character(hangar.characterId).tags.includes('weapon.dual')
        ? '此角色不可雙持'
        : weapon.dualWieldable ? null : '此武器不可雙持';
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
    const extra: DialogAction[] = [];
    if (kind === 'striker') {
      const missing = missingRequirements(registry, hangar.save, id);
      for (const pre of missing.strikerIds) lines.push(`缺少前置機型：${registry.striker(pre).displayName}`);
      if (missing.missionId) lines.push(`需先完成任務：${this.missionName(missing.missionId)}`);
      const [pre] = missing.strikerIds;
      if (pre) extra.push({ label: '查看前置', run: () => this.askUnlock('striker', pre, { strikerId: pre }) });
      if (this.finding) extra.push({ label: '科技樹位置', run: () => this.showInTree(id) });
    }
    const noPilot = this.noPilotText(item.requiredCharacterTag);
    if (noPilot) lines.push(noPilot);
    this.transaction(`研發 ${item.displayName}`, item.unlockCost, result, lines, () => hangar.unlock(kind, id), extra);
    // The panel comparison shows the new gear equipped.
    if (result.ok && this.dialog) {
      const usable = loadoutErrors(registry, result.save, hangar.characterId, patchLoadout(registry, result.save, hangar.loadout, patch));
      this.dialog.after = usable.includes('E_TAG_REQUIRED') ? undefined : this.panelFor(result.save, patch);
      this.renderDialog();
      this.focusables()[0]?.focus();
    }
  }

  private missionName(id: string): string {
    const { order, displayName } = this.registry.mission(id);
    return `${order}.「${displayName}」`;
  }

  /** Leaves the search and puts focus on a unit's card in its nation's tree. */
  private showInTree(id: string): void {
    const { registry } = this;
    const { nationality } = registry.striker(id);
    if (this.tab === 'loadout') this.loadoutNation = nationality;
    else this.researchNation = nationality;
    revealFamily(registry, this.openFamily.refit, id, 'refit');
    revealFamily(registry, this.openFamily.special, id, 'special');
    this.finding = false;
    this.render();
    const card = this.content.querySelector<HTMLElement>(`[data-node="${CSS.escape(id)}"]`);
    card?.focus();
    card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  /** Said wherever a tagged item is sold or shown while no one in the squad can use it. */
  private noPilotText(tag: string | null | undefined): string | null {
    const pilot = waitingPilot(this.registry, this.hangar.save, tag);
    if (!pilot) return null;
    const joins = pilot.requiresMissionId ? `通關 ${this.missionName(pilot.requiresMissionId)}後加入` : '尚未加入';
    return `${NO_PILOT}：${pilot.displayName} ${joins}`;
  }

  /** The first thing standing between the player and a locked unit. */
  private lockText(strikerId: string): string | null {
    const missing = missingRequirements(this.registry, this.hangar.save, strikerId);
    const [pre] = missing.strikerIds;
    if (pre) return `🔒 需 ${this.registry.striker(pre).displayName}`;
    return missing.missionId ? `🔒 通關 ${this.missionName(missing.missionId)}` : null;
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

  private chips(items: Chip[]): HTMLElement {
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
      ...abilityGuide(c.ability),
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
          `HP ${c.hpMax}・魔力 ${c.mpMax}・盾 ×${c.shieldStrength}`,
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
          this.openFamily.refit.clear();
          this.openFamily.special.clear();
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
    const isJoined = (c: CharacterData) => hangar.save.unlocked.characterIds.includes(c.id);
    const lists = {
      all: playable,
      joined: playable.filter(isJoined),
      waiting: playable.filter((c) => !isJoined(c)),
    };
    const shown = lists[this.rosterFilter];
    const chip = (id: keyof typeof lists, label: string): Chip => [
      `roster:${id}`,
      `${label} ${lists[id].length}`,
      this.rosterFilter === id,
      () => {
        this.rosterFilter = id;
        this.render();
      },
    ];
    const units = dedicatedStrikers(registry, hangar.characterId).length;
    return [
      this.chips([
        chip('all', '全部'),
        chip('joined', '已加入'),
        chip('waiting', '未加入'),
        ...(units > 0 ? [['roster:units', `★ 目前角色專用機 ${units} ▸`, undefined, () => this.findIn('mine')] satisfies Chip] : []),
      ]),
      ...(shown.length === 0 ? [el('p', { class: 'hg-note', text: '全員已加入。' })] : []),
      ...[...new Set(shown.map((c) => c.nationality))].map((nation) =>
        this.group(NATION[nation], ...shown.filter((c) => c.nationality === nation).map(card)),
      ),
    ];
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
        tierLabel: (tier) => roman(tier),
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
    const noPilot = this.noPilotText(tag);
    const unusable = noPilot ? NO_PILOT : '此角色無法使用';
    const raw = researchStatus(registry, hangar.save, kind, id);
    const has = raw === 'equipped' || raw === 'owned';
    const status: NodeStatus = selected === undefined ? raw : selected ? 'equipped' : raw === 'equipped' ? 'owned' : raw;
    const variant = striker?.variantClass;
    const ownBonus = striker?.pilotBonus?.some((b) => b.characterIds.includes(hangar.characterId));
    const figures = striker
      ? `${roman(striker.tier)}・${striker.year}・${CATEGORY[striker.category]}`
      : weapon!.ranged
        ? `傷 ${weapon!.ranged.damage}・${weapon!.ranged.fireRateRpm}rpm・${weapon!.massKg}kg`
        : `近戰・${weapon!.massKg}kg`;
    const note = weapon ? this.ultimateNote(weapon) : '';
    // The research page (no slot) only informs about owned gear; equipping happens in the loadout tab.
    const inspectOnly = has && selected === undefined;
    const button = this.card(
      key,
      [
        `${variant ? VARIANT_BADGE[variant] : ''}${striker?.category === 'jet' || striker?.category === 'rocket' ? '⚡ ' : ''}${ownBonus ? '★ ' : ''}${item.displayName}`,
        figures,
        ...(note ? [note] : []),
        !usable ? unusable : ((!has && striker && this.lockText(id)) || STATUS[status]),
        ...(has ? [] : [costText(item.unlockCost)]),
      ],
      status,
      usable && status !== 'equipped' && !inspectOnly ? () => this.panelFor(hangar.save, patch) : null,
      () => {
        if (!has) this.askUnlock(kind, id, patch);
        else if (inspectOnly) this.showOwned(kind, id, [figures, ...(note ? [note] : []), usable ? STATUS[status] : (noPilot ?? unusable)]);
        else if (usable) this.apply(patch);
        else this.open({ title: item.displayName, lines: [noPilot ?? '此角色無法使用這項裝備'], confirm: null });
      },
    );
    if (note) button.children[2]!.classList.add('tt-wrap');
    if (variant) button.dataset.class = variant;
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
          this.finding = false;
          if (kind === 'striker') {
            this.loadoutNation = registry.striker(id).nationality;
            revealFamily(registry, this.openFamily.refit, id, 'refit');
            revealFamily(registry, this.openFamily.special, id, 'special');
          }
          this.setTab('loadout');
          if (kind !== 'striker') return;
          const card = this.content.querySelector<HTMLElement>(`[data-key="${CSS.escape(`striker:${id}`)}"]`);
          card?.focus();
          card?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        },
      },
    });
  }

  private researchTab(): Node[] {
    const { registry, hangar } = this;
    const nations: string[] = [...new Set(registry.strikers.map((s) => s.nationality))];
    const pages = [...nations, 'weapons'];
    const page = researchPage(pages, this.researchNation, registry.striker(hangar.loadout.strikerId).nationality);
    const weapons = page === 'weapons';
    if (this.finding) return this.searchView('research:find');
    this.treeKey = `research:${page}`;
    const label = (key: string) => (key === 'weapons' ? '武器' : NATION[key as CharacterData['nationality']]);
    return [
      this.chips([
        this.findChip(),
        ...pages.map((n): Chip => [
          `nation:${n}`,
          label(n),
          n === page,
          () => {
            this.researchNation = n;
            this.specId = null;
            this.render();
          },
        ]),
      ]),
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
      tierLabel: (tier) => roman(tier),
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
    const toggle = (key: 'invertY' | 'holdToShield' | 'holdToAim' | 'reduceFlashes' | 'showTips' | 'wingmen', label: string, on: string, off: string) =>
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
      this.group('僚機', toggle('wingmen', '僚機同行', '開啟', '關閉（單機出擊）')),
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
    const spec = (this.tree || this.resultBox.isConnected) && /^(research:(?!weapons)|loadout:striker)/.test(this.treeKey) ? this.specView() : null;
    const inspectedChar = this.tab === 'roster' ? this.registry.character(this.inspected ?? this.hangar.characterId) : null;
    // In roster tab with VRM preview open/active, display the character wearing her procedural strikers.
    if (inspectedChar && (this.vrmPreview.open || this.vrmPreview.isPreviewing(inspectedChar.id)) && !this.root.hidden) {
      const strikerId = inspectedChar.id === this.hangar.characterId ? this.hangar.loadout.strikerId : inspectedChar.defaultLoadout.strikerId;
      this.unitViewer.showCharacter(inspectedChar.visualId, this.registry.striker(strikerId).visualId);
    } else {
      // The same unit as the figures below, so a locked one can be looked at before it is researched.
      this.unitViewer.show(spec && !this.root.hidden ? this.registry.striker(this.specId ?? this.hangar.loadout.strikerId).visualId : null);
    }
    this.panelInfo.replaceChildren(
      el('div', { class: 'hg-heading', text: heading }),
      ...this.metrics(from, to),
      ...(this.message ? [el('div', { class: 'hg-message', text: this.message })] : []),
      ...errors.map((code) => el('div', { class: 'hg-error', text: `✖ ${ERROR_TEXT[code]}` })),
      ...(spec ? [spec] : extra.map((text) => el('div', { class: 'hg-extra', text }))),
      ...(this.tab === 'roster' ? [this.detail()] : []),
    );
  }

  /** One figure and its difference to the current one; `better` is the sign of an improvement. */
  private readonly specRow = (name: string, a: number, b: number, digits: number, unit: string, better: 1 | -1 = 1): HTMLElement => {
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

  /** Full figures of one striker, each compared with the equipped one for the active pilot. */
  private specView(): HTMLElement {
    const { registry, hangar } = this;
    const equippedId = hangar.loadout.strikerId;
    const shown = registry.striker(this.specId ?? equippedId);
    const equipped = registry.striker(equippedId);
    const now = hangar.panel();
    const then = shown.id === equippedId ? now : this.panelFor(hangar.save, { strikerId: shown.id });
    const kmh = registry.tuning.flight.displayKmhPerMps;
    const row = this.specRow;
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
      ...this.researchLines(shown),
      row('極速', then.stats.maxSpeedMps * kmh, now.stats.maxSpeedMps * kmh, 0, ' km/h'),
      row('加速', then.stats.accelMps2, now.stats.accelMps2, 1, ' m/s²'),
      row('迴轉', then.stats.turnRateDegPerSec, now.stats.turnRateDegPerSec, 0, ' °/s'),
      row('負重', shown.refPayloadKg, equipped.refPayloadKg, 0, ' kg'),
      row('Boost 耗魔', then.boostMpPerSec, now.boostMpPerSec, 1, '/s', -1),
      row('魔力門檻', shown.reqMpMax, equipped.reqMpMax, 0, '', -1),
      row('回魔需求', shown.reqMpRegenPerSec, equipped.reqMpRegenPerSec, 1, '/s', -1),
      text(
        '可靠性',
        jet
          ? `引擎故障 ${(jet.faultChancePerSec * 100).toFixed(1)}%/s（持續 ${jet.faultDurationSec} 秒），會過熱` +
              (jet.spoolSec ? `・推力延遲 ${jet.spoolSec} 秒` : '') +
              (jet.wearPerFault ? `・每次熄火門檻 −${jet.wearPerFault}` : '')
          : '穩定，無引擎故障',
      ),
      ...(shown.lowSpeed
        ? [text('低速操縱', `低於極速 ${Math.round(shown.lowSpeed.ratio * 100)}% 時迴轉 ×${shown.lowSpeed.turnMul}`)]
        : []),
      ...(shown.variantClass
        ? [
            text(
              '類別',
              `${VARIANT_NOTE[shown.variantClass]}${shown.variantOf ? `・母型：${registry.striker(shown.variantOf).displayName}` : ''}`,
            ),
          ]
        : []),
      ...(shown.pilotBonus ?? []).map((b) =>
        text(
          '專用加成',
          `${b.characterIds.includes(hangar.characterId) ? '（目前角色適用）' : '（目前角色不適用）'}加成角色：${b.characterIds
            .map((id) => registry.character(id).displayName)
            .join('、')}｜${bonusText(b)}\n${b.note}`,
        ),
      ),
      text('雷達', radar ? `鎖定距離 ×${radar.lockRangeMul}・搜索 ${radar.senseRangeM} m・${radar.senseCount} 目標` : '無'),
    );
  }

  /** Price and open conditions of a unit that is not owned yet. */
  private researchLines(s: StrikerData): HTMLElement[] {
    const { registry, hangar } = this;
    if (isOwned(registry, hangar.save, hangar.characterId, 'striker', s.id)) return [];
    const missing = missingRequirements(registry, hangar.save, s.id);
    const needs = [
      ...missing.strikerIds.map((id) => `🔒 先研發 ${registry.striker(id).displayName}`),
      ...(missing.missionId ? [`🔒 通關任務 ${this.missionName(missing.missionId)}`] : []),
    ];
    const noPilot = this.noPilotText(s.requiredCharacterTag);
    return [
      el(
        'div',
        { class: 'hg-spec-text' },
        el('span', { text: '研發' }),
        el('span', { text: [costText(s.unlockCost), ...(needs.length > 0 ? needs : ['✔ 條件已滿足']), ...(noPilot ? [noPilot] : [])].join('\n') }),
      ),
    ];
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
      this.vrmPreview.render(c),
      ...this.pilotRows(c),
      ...this.characterLines(c).map((text) => el('p', { text })),
      ...this.dedicatedLines(c.id),
    );
  }

  /** Base figures against the active pilot. */
  private pilotRows(c: CharacterData): HTMLElement[] {
    const now = this.registry.character(this.hangar.characterId);
    if (c.id === now.id) return [];
    const rows: [string, number, number, number][] = [
      ['HP', c.hpMax, now.hpMax, 0],
      ['魔力', c.mpMax, now.mpMax, 0],
      ['回魔', c.mpRegenPerSec, now.mpRegenPerSec, 1],
      ['護盾', c.shieldStrength, now.shieldStrength, 2],
    ];
    return [
      el('p', { class: 'hg-note', text: `比較對象：${now.displayName}` }),
      ...rows.map(([name, a, b, digits]) => this.specRow(name, a, b, digits, '')),
    ];
  }

  /** The units that give this character a bonus, with what each one gives. */
  private dedicatedLines(characterId: string): HTMLElement[] {
    const units = dedicatedStrikers(this.registry, characterId);
    return [
      el('h2', { text: `專用機（${units.length}）` }),
      ...(units.length === 0 ? [el('p', { text: '無' })] : []),
      ...units.map((s) =>
        el('p', {
          text: `${s.displayName}（${NATION[s.nationality]}・${s.year}）\n${bonusText(s.pilotBonus!.find((b) => b.characterIds.includes(characterId))!)}`,
        }),
      ),
    ];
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
    const eased = Math.round((1 - trainingMul(this.registry.tuning, trainingOf(this.registry, this.hangar.save))) * 100);
    return [
      row('推重比', [[from.stats.twr, s.twr, 2]], TWR_TEXT[to.twrGrade]),
      row('魔力負載', [[from.stats.magicLoad * 100, s.magicLoad * 100, 0, '%']], eased > 0 ? `${load}・練度 −${eased}%` : load),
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
          el('button', { key: 'dlg:close', text: dialog.closeLabel ?? (dialog.confirm ? '取消' : '關閉'), onClick: () => this.close() }),
          ...(dialog.extra ?? []).map((action, i) => this.dialogButton(`dlg:extra:${i}`, action)),
          dialog.confirm ? this.dialogButton('dlg:ok', dialog.confirm) : null,
        ),
      ),
    );
  }

  /** Closes the dialog, then acts; the action may open another one or leave the hangar. */
  private dialogButton(key: string, { label, run, primary }: DialogAction): HTMLButtonElement {
    return el('button', {
      key,
      text: label,
      class: primary ? 'hg-primary' : undefined,
      onClick: () => {
        this.dialog = null;
        this.renderDialog();
        run();
        if (this.root.hidden || this.dialog) return;
        const focused = document.activeElement as HTMLElement | null;
        const moved = focused && this.content.contains(focused) ? focused.dataset.key : undefined;
        this.render();
        if (moved) this.returnKey = moved;
        this.restoreFocus();
      },
    });
  }
}
