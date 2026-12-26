/** Hangar DOM screen (05 §5.7). Text and plain controls only; every data string goes through textContent. */
import type { AmmoType, Cost, Levels, SaveData, SavedLoadout, Selection, WeaponData } from '../../core/types';
import type { Registry } from '../../data/registry';
import { patchLoadout, type Hangar } from '../../hangar/hangar';
import { panelOf, type Panel } from '../../hangar/panel';
import { isOwned, loadoutErrors, selectionOf, unlockedAmmo } from '../../hangar/rules';
import { missingRequirements, unlock, upgrade, type TransactionResult } from '../../hangar/transactions';
import { PadNavigator, readPad, type NavAction } from '../../input/padNav';
import type { Loaded } from '../../save/save';
import { el, isGhostClick, neighbour, type Direction } from './dom';
import { clock, debriefLines, effectLines, ERROR_TEXT, LOAD_TEXT, NATION, objectiveText, REJECT_TEXT, TWR_TEXT } from './labels';
import { missionUnlocked, nextMission } from '../../hangar/settlement';
import type { MissionResult, Settings } from '../../core/types';

export interface HangarActions {
  sortie(selection: Selection, missionId: string): void;
  retrySave(): void;
  settingsChanged(settings: Settings): void;
}

const TABS = [
  ['mission', '任務'],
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
  private readonly header = el('header', { class: 'hg-header' });
  private readonly dialogBox = el('div', { class: 'hg-dialog' });

  constructor(
    private readonly root: HTMLElement,
    private readonly registry: Registry,
    private readonly hangar: Hangar,
    private readonly actions: HangarActions,
  ) {
    const main = el('div', { class: 'hg-main' }, this.content, this.panelBox);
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
    const next = items.includes(current) ? neighbour(items, current, direction) : items[0];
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
    this.content.scrollTop = 0;
    this.render();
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
    return [
      this.group(
        '作戰任務',
        ...this.registry.missions.map((m) => {
          const open = missionUnlocked(this.registry, save, m.id);
          const record = save.missions[m.id];
          const before = m.prerequisiteMissionId;
          const note = !open
            ? `🔒 需先完成「${this.registry.mission(before!).displayName}」`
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
      ),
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
    this.renderDialog();
    this.content.scrollTop = scroll;
    if (focused && !this.dialog) this.root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus();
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
    return `・${ultimate.displayName}：${when}`;
  }

  private group(title: string, ...children: (Node | null)[]): HTMLElement {
    return el('div', { class: 'hg-group' }, el('h2', { text: title }), el('div', { class: 'hg-options' }, ...children));
  }

  private renderContent(): void {
    const view = {
      loadout: () => this.loadoutTab(),
      upgrade: () => this.upgradeTab(),
      research: () => this.researchTab(),
      mission: () => this.missionTab(),
      settings: () => this.settingsTab(),
    }[this.tab];
    this.content.replaceChildren(...view());
  }

  private loadoutTab(): Node[] {
    const { registry, hangar } = this;
    const { save, loadout } = hangar;
    const character = registry.character(hangar.characterId);
    const owned = save.unlocked;
    const preview = (patch: Partial<SavedLoadout>) => () => this.panelFor(hangar.save, patch);

    const characters = registry.characters
      .filter((c) => c.availability === 'mvp')
      .map((c) =>
        !owned.characterIds.includes(c.id)
          ? this.option(
              `char:${c.id}`,
              c.displayName,
              `🔒 通關「${registry.mission(c.requiresMissionId!).displayName}」後加入`,
              false,
              null,
              () => {},
              true,
            )
          : this.option(
          `char:${c.id}`,
          c.displayName,
          (c.shieldMpMul ?? 1) < 1
            ? `${NATION[c.nationality]}・特長：巨大護盾（耗魔 ×${c.shieldMpMul}${c.shieldCoverM ? '、掩護護衛船' : ''}）`
            : NATION[c.nationality],
          c.id === hangar.characterId,
          () => panelOf(registry, selectionOf(registry, hangar.save, c.id, hangar.save.loadouts[c.id]!)),
          () => {
            this.before = hangar.panel();
            this.preview = null;
            hangar.selectCharacter(c.id);
            this.render();
          },
        ),
      );

    /** Locked gear is previewed and offered for research instead of being equipped. */
    const strikers = registry.strikers.map((s) => {
      const has = isOwned(registry, hangar.save, hangar.characterId, 'striker', s.id);
      return this.option(
        `striker:${s.id}`,
        s.displayName,
        has ? NATION[s.nationality] : `🔒 未研發`,
        s.id === loadout.strikerId,
        preview({ strikerId: s.id }),
        () => (has ? this.apply({ strikerId: s.id }) : this.askUnlock('striker', s.id, { strikerId: s.id })),
      );
    });
    const gear = (w: WeaponData, patch: Partial<SavedLoadout>, key: string, selected: boolean) => {
      const has = isOwned(registry, hangar.save, hangar.characterId, 'weapon', w.id);
      const usable = !w.requiredCharacterTag || character.tags.includes(w.requiredCharacterTag);
      return this.option(
        key,
        w.displayName,
        !usable ? '此角色無法使用' : `${has ? `${w.massKg} kg` : '🔒 未研發'}${this.ultimateNote(w)}`,
        selected,
        preview(patch),
        () => (has ? this.apply(patch) : this.askUnlock('weapon', w.id, patch)),
        !usable,
      );
    };
    const mains = registry.weapons
      .filter((w) => w.slots.includes('main'))
      .map((w) => gear(w, { mainWeaponId: w.id }, `main:${w.id}`, w.id === loadout.mainWeaponId));
    const main = registry.weapon(loadout.mainWeaponId);
    const dual = this.option(
      'dual',
      '雙持',
      main.dualWieldable ? '同型兩挺' : '此武器不可雙持',
      loadout.dualWield,
      preview({ dualWield: !loadout.dualWield }),
      () => this.apply({ dualWield: !loadout.dualWield }),
      !main.dualWieldable,
    );
    // A pressed toggle still previews switching it off.
    if (loadout.dualWield) {
      dual.addEventListener('focus', () => this.setPreview(this.panelFor(hangar.save, { dualWield: false })));
      dual.addEventListener('blur', () => this.setPreview(null));
    }

    const ammoButtons = (slot: 'main' | 'secondary', weapon: WeaponData, current: AmmoType | null) => {
      const open = unlockedAmmo(registry, weapon, hangar.save.upgradeLevels.weapons[weapon.id]);
      return weapon.ranged!.ammoTypes.map((a) => {
        const patch = slot === 'main' ? { mainAmmoType: a } : { secondaryAmmoType: a };
        const locked = !open.includes(a);
        return this.option(
          `${slot}ammo:${a}`,
          registry.ammo(a).displayName,
          locked ? '🔒 需彈種切換改裝' : '',
          current === a,
          locked ? null : preview(patch),
          () => this.apply(patch),
          locked,
        );
      });
    };

    const secondaries = [
      this.option(
        'secondary:none',
        '無',
        '',
        loadout.secondaryWeaponId === null,
        preview({ secondaryWeaponId: null }),
        () => this.apply({ secondaryWeaponId: null }),
      ),
      ...registry.weapons
        .filter((w) => w.slots.includes('secondary'))
        .map((w) => gear(w, { secondaryWeaponId: w.id }, `secondary:${w.id}`, w.id === loadout.secondaryWeaponId)),
    ];
    const secondary = loadout.secondaryWeaponId ? registry.weapon(loadout.secondaryWeaponId) : null;

    return [
      this.group('角色', ...characters),
      this.group('飛行腳', ...strikers),
      this.group('主武器', ...mains, dual),
      this.group('主武器彈種', ...ammoButtons('main', main, loadout.mainAmmoType)),
      this.group('副武器', ...secondaries),
      ...(secondary?.ranged
        ? [this.group('副武器彈種', ...ammoButtons('secondary', secondary, loadout.secondaryAmmoType))]
        : []),
    ];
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
      if (missing.missionId) lines.push(`需先完成任務：${missing.missionId}`);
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

  private upgradeTab(): Node[] {
    const { registry, hangar } = this;
    const { loadout, save } = hangar;
    const targets: ['striker' | 'weapon', string, string][] = [
      ['striker', loadout.strikerId, registry.striker(loadout.strikerId).displayName],
    ];
    for (const id of new Set([loadout.mainWeaponId, loadout.secondaryWeaponId])) {
      if (id && registry.weapon(id).ranged) targets.push(['weapon', id, registry.weapon(id).displayName]);
    }
    return targets.map(([target, itemId, name]) => {
      const records: Levels = (target === 'striker' ? save.upgradeLevels.strikers : save.upgradeLevels.weapons)[itemId] ?? {};
      const kind = target === 'weapon' ? registry.weapon(itemId).kind : null;
      const rows = registry.upgrades
        .filter((u) => u.target === target && (!kind || u.appliesToKinds.includes(kind)))
        .map((u) => {
          const level = records[u.id] ?? 0;
          const max = level >= u.maxLevel;
          const cost = max ? null : u.costByLevel[level]!;
          const next = max
            ? []
            : [
                `下一級：${effectLines(u, level + 1).join('、')}`,
                ...(u.unlockAmmoByLevel[level] ? [`解鎖 ${registry.ammo(u.unlockAmmoByLevel[level]!).displayName}`] : []),
              ];
          const title = `${u.displayName}  Lv ${level}/${u.maxLevel}`;
          const result = () => upgrade(registry, hangar.save, target, itemId, u.id);
          const button = this.option(
            `up:${itemId}:${u.id}`,
            title,
            [`目前：${effectLines(u, level).join('、')}`, ...next, cost ? costText(cost) : '已達最高等級'].join('\n'),
            false,
            max
              ? null
              : () => {
                  // Shows the effect even when it cannot be paid for yet.
                  const draft = structuredClone(hangar.save);
                  const bucket = target === 'striker' ? draft.upgradeLevels.strikers : draft.upgradeLevels.weapons;
                  bucket[itemId] = { ...bucket[itemId], [u.id]: level + 1 };
                  return this.panelFor(draft);
                },
            () =>
              this.transaction(`升級 ${name}・${u.displayName}`, cost!, result(), next, () =>
                hangar.upgrade(target, itemId, u.id),
              ),
            max,
          );
          button.classList.add('hg-wide');
          return button;
        });
      return this.group(name, ...rows);
    });
  }

  private researchTab(): Node[] {
    const { registry, hangar } = this;
    const nations = [...new Set(registry.strikers.map((s) => s.nationality))];
    const trees = nations.map((nation) =>
      this.group(
        `${NATION[nation]} 科技樹`,
        ...registry.strikers
          .filter((s) => s.nationality === nation)
          .sort((a, b) => a.tier - b.tier)
          .map((s) => {
            const has = isOwned(registry, hangar.save, hangar.characterId, 'striker', s.id);
            const from = s.prerequisiteStrikerIds.map((id) => registry.striker(id).displayName).join('、');
            const note = [
              `階層 ${s.tier}${from ? `・前置 ${from}` : ''}${s.requiresMissionId ? `・任務 ${s.requiresMissionId}` : ''}`,
              has ? '✔ 已研發' : costText(s.unlockCost),
            ].join('\n');
            const button = this.option(
              `tree:${s.id}`,
              s.displayName,
              note,
              false,
              () => this.panelFor(hangar.save, { strikerId: s.id }),
              () => this.askUnlock('striker', s.id, { strikerId: s.id }),
              has,
            );
            button.classList.add('hg-wide');
            return button;
          }),
      ),
    );
    const weapons = this.group(
      '武器',
      ...registry.weapons.map((w) => {
        const has = isOwned(registry, hangar.save, hangar.characterId, 'weapon', w.id);
        const button = this.option(
          `arm:${w.id}`,
          w.displayName,
          `${w.massKg} kg・${has ? '✔ 已擁有' : costText(w.unlockCost)}`,
          false,
          null,
          // The research list has no slot of its own: the main slot when the weapon fits it.
          () => this.askUnlock('weapon', w.id, w.slots.includes('main') ? { mainWeaponId: w.id } : { secondaryWeaponId: w.id }),
          has,
        );
        button.classList.add('hg-wide');
        return button;
      }),
    );
    return [...trees, weapons];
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
    const toggle = (key: 'invertY' | 'holdToShield' | 'reduceFlashes' | 'showTips', label: string, on: string, off: string) =>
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
    this.panelBox.replaceChildren(
      el('div', { class: 'hg-heading', text: heading }),
      ...this.metrics(from, to),
      ...(this.message ? [el('div', { class: 'hg-message', text: this.message })] : []),
      ...errors.map((code) => el('div', { class: 'hg-error', text: `✖ ${ERROR_TEXT[code]}` })),
      ...extra.map((text) => el('div', { class: 'hg-extra', text })),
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
