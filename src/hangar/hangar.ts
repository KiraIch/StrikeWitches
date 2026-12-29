/** Hangar session over the save data: loadout changes, transactions and the sortie check. */
import type { EventBus } from '../core/eventBus';
import type { MissionResult, SaveData, SavedLoadout, Selection, Settings, TransactionKind } from '../core/types';
import type { Registry } from '../data/registry';
import { joinedIds } from './roster';
import { savedPanel, type Panel } from './panel';
import { defaultSavedLoadout } from '../save/save';
import { applySettlement } from './settlement';
import { loadoutErrors, selectionOf, unlockedAmmo, type LoadoutError } from './rules';
import { flownLoadout, missionErrors, sortieLeader, type MissionError } from './sortieRules';
import { unlock, upgrade, type TransactionResult, type UnlockKind } from './transactions';

export interface SortieCheck {
  /** Restrictions of the mission first, then the loadout rules. */
  errors: (MissionError | LoadoutError)[];
  /** Allowed, but the player confirms it first. */
  overload: boolean;
  selection: Selection | null;
  /** Who flies: the active character, or the one the mission calls for. */
  characterId: string;
  /** Stats of what is flown, lent unit included. */
  panel: Panel | null;
}

/** A loadout with a change applied and the fields that depend on it brought in line. */
export function patchLoadout(
  registry: Registry,
  save: SaveData,
  from: SavedLoadout,
  patch: Partial<SavedLoadout>,
): SavedLoadout {
  const next = { ...from, ...patch };
  const weapon = (id: string) => registry.weapon(id);
  const open = (id: string) => unlockedAmmo(registry, weapon(id), save.upgradeLevels.weapons[id]);
  if (!weapon(next.mainWeaponId).dualWieldable) next.dualWield = false;
  if (!open(next.mainWeaponId).includes(next.mainAmmoType)) next.mainAmmoType = 'ball';
  const secondary = next.secondaryWeaponId;
  if (secondary === null || !weapon(secondary).ranged) next.secondaryAmmoType = null;
  else if (next.secondaryAmmoType === null || !open(secondary).includes(next.secondaryAmmoType)) next.secondaryAmmoType = 'ball';
  return next;
}

export class Hangar {
  constructor(
    private readonly registry: Registry,
    public save: SaveData,
    private readonly bus: EventBus,
    /** Writes the save: at once after a transaction, debounced otherwise (01 §1.8). */
    private readonly persist: (immediate: boolean) => void,
  ) {}

  get characterId(): string {
    return this.save.activeCharacterId;
  }

  get loadout(): SavedLoadout {
    return this.save.loadouts[this.characterId]!;
  }

  panel(): Panel {
    return savedPanel(this.registry, this.save, this.characterId, this.loadout);
  }

  private emitLoadout(): void {
    this.bus.emit('hangar:loadoutChanged', { characterId: this.characterId, loadout: { ...this.loadout }, panel: this.panel() });
    queueMicrotask(() => this.bus.flush());
  }

  selectCharacter(characterId: string): void {
    const character = this.registry.characters.find((c) => c.id === characterId);
    if (!character || character.availability !== 'mvp' || !this.save.unlocked.characterIds.includes(characterId)) return;
    this.save.activeCharacterId = characterId;
    this.emitLoadout();
    this.persist(false);
  }

  setLoadout(patch: Partial<SavedLoadout>): void {
    this.save.loadouts[this.characterId] = patchLoadout(this.registry, this.save, this.loadout, patch);
    this.emitLoadout();
    this.persist(false);
  }

  setSettings(patch: Partial<Settings>): void {
    this.save.settings = { ...this.save.settings, ...patch };
    this.persist(false);
  }

  /** A finished sortie: paid, recorded and written at once (01 §1.8). */
  settle(result: MissionResult): string[] {
    this.save = applySettlement(this.save, result);
    const added = joinedIds(this.registry, this.save).filter((id) => !this.save.unlocked.characterIds.includes(id));
    for (const id of added) {
      this.save.unlocked.characterIds.push(id);
      // A loadout kept from an older save wins over the default one, if it is still legal.
      // Too little thrust only blocks the sortie (02 §2.4).
      const kept = this.save.loadouts[id];
      if (!kept || loadoutErrors(this.registry, this.save, id, kept).some((e) => e !== 'E_TWR_TOO_LOW')) {
        this.save.loadouts[id] = defaultSavedLoadout(this.registry, id);
      }
    }
    this.persist(true);
    return added;
  }

  unlock(kind: UnlockKind, id: string): TransactionResult {
    return this.commit('unlock', id, unlock(this.registry, this.save, kind, id));
  }

  upgrade(target: 'striker' | 'weapon', itemId: string, upgradeId: string): TransactionResult {
    return this.commit('upgrade', `${itemId}/${upgradeId}`, upgrade(this.registry, this.save, target, itemId, upgradeId));
  }

  private commit(kind: TransactionKind, targetId: string, result: TransactionResult): TransactionResult {
    if (result.ok) {
      this.save = result.save;
      this.bus.emit('hangar:transactionCompleted', { kind, targetId, cost: result.cost });
      this.persist(true);
    } else {
      this.bus.emit('hangar:transactionRejected', { kind, targetId, reason: result.reason });
    }
    queueMicrotask(() => this.bus.flush());
    return result;
  }

  /**
   * The check before a sortie. With a mission its restrictions apply: a leader it calls for flies her own
   * saved loadout and a lent unit replaces the saved one, for this sortie only; the save is not changed.
   */
  sortie(missionId?: string): SortieCheck {
    const mission = missionId === undefined ? null : this.registry.mission(missionId);
    const characterId = (mission && sortieLeader(mission, this.save.unlocked.characterIds, this.characterId)) ?? this.characterId;
    const saved = this.save.loadouts[characterId] ?? this.loadout;
    const loadout = mission ? flownLoadout(mission, saved) : saved;
    const lent = mission?.restrictions?.loanStrikerId ?? null;
    const errors = [
      ...(mission ? missionErrors(mission, characterId, loadout.strikerId) : []),
      ...loadoutErrors(this.registry, this.save, characterId, loadout, lent),
    ];
    if (errors.length > 0) return { errors, overload: false, selection: null, characterId, panel: null };
    const panel = savedPanel(this.registry, this.save, characterId, loadout);
    return {
      errors,
      overload: panel.stats.loadState === 'OVERLOAD',
      selection: selectionOf(this.registry, this.save, characterId, loadout),
      characterId,
      panel,
    };
  }
}
