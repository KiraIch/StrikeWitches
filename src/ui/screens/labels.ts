/** Player-facing wording of the hangar. */
import type { BonusObjective, LoadState, PilotBonus, StrikerData, MissionData, MissionEndReason, MissionResult, Nationality, RejectReason, StrikerCategory, UpgradeData, WeaponData } from '../../core/types';
import type { NodeStatus, StrikerGroup } from '../../hangar/tree';
import { isCostEffect } from '../../data/crossCheck';
import type { TwrGrade } from '../../hangar/panel';
import type { LoadoutError } from '../../hangar/rules';
import type { MissionError } from '../../hangar/sortieRules';
import type { Loaded } from '../../save/save';

/** What to tell the player about the save after loading; empty when all is well. */
export function loadNoticeLines({ status, repairs, damaged, writable }: Loaded): string[] {
  const kept = '原文保留在瀏覽器儲存鍵 sw.save.corrupt。';
  const locked = ['損毀的存檔無法移到備份，原檔保留不動。', '為避免覆蓋它，這次的進度不會寫入。'];
  const notices: Record<Loaded['status'], string[]> = {
    ok: !damaged ? [] : writable ? [`兩份存檔中有一份已損毀，${kept}`, '已改用另一份。'] : ['兩份存檔中有一份已損毀，已改用另一份。', ...locked],
    new: [],
    corrupt: writable ? [`存檔已損毀，${kept}`, '已建立新存檔。'] : ['存檔已損毀。', ...locked],
    recovered: [...(damaged ? ['目前的存檔已損毀。'] : []), '先前無法讀取的存檔已復原。', kept],
    future: ['存檔來自較新的版本，原檔保留不動。', '這次以臨時資料遊玩，不會寫入。'],
    unavailable: ['瀏覽器不允許使用儲存空間。', '這次的進度不會保留。'],
  };
  return [...notices[status], ...(repairs.length > 0 ? ['已修復存檔：', ...repairs] : [])];
}

export const NATION: Record<Nationality, string> = {
  fuso: '扶桑',
  karlsland: '卡爾斯蘭',
  britannia: '不列顛尼亞',
  liberion: '利比里昂',
  gallia: '高盧',
  orussia: '奧羅希亞',
  suomus: '索穆斯',
  romagna: '羅馬涅',
};

export const CATEGORY: Record<StrikerCategory, string> = {
  carrier: '艦載戰鬥機',
  seaplane_fighter: '水上戰鬥機',
  land_single: '陸基戰鬥機',
  land_twin: '雙發重戰',
  night: '夜間戰鬥機',
  jet: '噴射機',
  rocket: '火箭機',
  recon_land: '陸基偵察機',
  recon_carrier: '艦載偵察機',
  recon_sea: '水上偵察機',
  flying_boat: '飛行艇',
  liaison: '聯絡機',
};

type VariantClass = NonNullable<StrikerData['variantClass']>;

/** Title prefix of a card, so the class never depends on the border alone. */
export const VARIANT_BADGE: Record<VariantClass, string> = { refit: '【改】', unit: '【隊】', ace: '【王】', paper: '【試】' };

export const VARIANT_NOTE: Record<VariantClass, string> = { refit: '改型', unit: '部隊機', ace: '王牌機', paper: '試製／架空機' };

const percent = (mul: number) => {
  const value = Math.round((mul - 1) * 100);
  return `${value < 0 ? '−' : '+'}${Math.abs(value)}%`;
};

/** Every field of a bonus; an optional one that is absent reads as no change. */
export const bonusText = (b: PilotBonus): string =>
  `極速 ${percent(b.speedMul)}・加速 ${percent(b.accelMul)}・迴轉 ${percent(b.turnMul)}・魔力需求 ${percent(b.reqMul)}` +
  `・Boost 耗魔 ${percent(b.boostCostMul ?? 1)}・回魔 ${percent(b.mpRegenMul ?? 1)}・故障率 ${percent(b.faultMul ?? 1)}・索敵距離 ${percent(b.searchMul ?? 1)}`;

export const GROUP: Record<StrikerGroup, string> = {
  carrier: '艦載戰鬥機',
  land: '陸基戰鬥機',
  heavy: '重戰・夜戰',
  jet: '噴射',
  water: '水上機',
  recon: '偵察・聯絡',
};

export const KIND: Record<WeaponData['kind'], string> = {
  machine_gun: '機槍',
  autocannon: '機砲',
  anti_tank_rifle: '對裝甲步槍',
  rocket_launcher: '火箭',
  melee_magic: '近戰',
};

export const STATUS: Record<NodeStatus, string> = {
  equipped: '✔ 裝備中',
  owned: '● 已解鎖',
  researchable: '◆ 可研發',
  poor: '▲ 資源不足',
  prereq: '🔒 前置未滿足',
  mission: '🔒 任務鎖定',
};

/** A tagged item nobody in the squad can use yet. */
export const NO_PILOT = '⚠ 目前無隊員可用';

export const ERROR_TEXT: Record<LoadoutError | MissionError, string> = {
  E_LEADER_RESTRICTED: '此任務限定的角色尚未加入，或目前角色不能出戰',
  E_STRIKER_RESTRICTED: '此任務限定機型，目前機型不能出擊',
  E_NOT_UNLOCKED: '有尚未解鎖的角色、機型、武器或彈種',
  E_RESERVED_CHARACTER: '此角色尚未開放',
  E_SLOT_MISMATCH: '武器裝在不支援的欄位',
  E_DUAL_NOT_ALLOWED: '此角色或主武器不可雙持',
  E_TAG_REQUIRED: '此角色無法使用該武器',
  E_SECONDARY_AMMO: '副武器彈種設定不符',
  E_TWR_TOO_LOW: '推重比不足，裝備太重無法起飛',
};

export const REJECT_TEXT: Record<RejectReason, string> = {
  not_found: '找不到項目',
  prerequisite: '前置條件不足',
  already_owned: '已經擁有',
  max_level: '已達最高等級',
  insufficient: '資源不足',
};

export const TWR_TEXT: Record<TwrGrade, string> = { blocked: '✖ 禁止出擊', heavy: '▲ 沉重', normal: '● 標準', agile: '◆ 輕快' };
export const LOAD_TEXT: Record<LoadState, string> = { SAFE: '● 安全', WARNING: '▲ 警告', OVERLOAD: '✖ 過載' };

const STAT: Record<string, string> = {
  thrustN: '推力',
  massKg: '重量',
  maxSpeedMps: '極速',
  turnRateDegPerSec: '迴轉',
  boostMpPerSec: 'Boost 耗魔',
  reqMagic: '魔力門檻',
  shieldStrength: '護盾強度',
  mpRegenPerSec: '回魔',
  magSize: '彈匣',
  reloadSec: '換彈時間',
  heatPerShot: '每發熱量',
  coolPerSec: '冷卻',
};

/** One line per effect at a level, marked as gain or price. */
export function effectLines(upgrade: UpgradeData, level: number): string[] {
  if (level <= 0) return ['未改裝'];
  const lines = upgrade.effects.map((e) => {
    const value = e.valueByLevel[level - 1]!;
    const change =
      e.op === 'add'
        ? `${value >= 0 ? '+' : ''}${value} kg`
        : `${value >= 1 ? '+' : ''}${Math.round((value - 1) * 1000) / 10}%`;
    return `${isCostEffect(upgrade.target, e.stat, e.op, value) ? '代價' : '效益'} ${STAT[e.stat] ?? e.stat} ${change}`;
  });
  return lines;
}

export const END_TEXT: Record<MissionEndReason, string> = {
  cleared: '目標達成',
  defeated: '體力耗盡，撤退',
  time_limit: '超過作戰時限',
  convoy_lost: '船團損失過大',
  rival_won: '對手率先抵達終點',
};

export const clock = (sec: number): string =>
  `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function objectiveText(mission: MissionData): string {
  const { type } = mission.objective;
  if (type === 'endless') return '無限波次防守・挑戰最高分數與波次';
  if (type === 'protect_convoy') return `護衛船團：全滅敵機，且至少 ${mission.convoy!.minSurvivors} 艘存活`;
  if (type === 'survive') return `生存 ${mission.objective.surviveSec} 秒`;
  if (type === 'recon') return `偵察 ${mission.objective.reconPoints!.length} 處空域，各停留 ${mission.objective.reconDwellSec} 秒`;
  if (type === 'hunt') return `擊落指定敵種 ${mission.objective.targetCount} 架`;
  if (type === 'race') return `競速對決：率先通過全部 ${mission.objective.checkpoints!.length} 個檢查點`;
  return type === 'destroy_core' ? '摧毀巢體核心' : '擊破所有敵機';
}

const DIFFICULTY_TEXT = { relaxed: '輕鬆', normal: '標準', hard: '困難', ace: '王牌' };
const BONUS_TEXT: Record<BonusObjective['type'], (v: number) => string> = {
  time_under: (v) => `${v} 秒內完成`,
  hp_above: (v) => `結束時 HP ≥ ${Math.round(v * 100)}%`,
  chain_at_least: (v) => `最高連擊 ≥ ${v}`,
  convoy_intact: () => '船團無損',
  perfect_evades: (v) => `完美閃避 ≥ ${v}`,
};

/** The four parts of the rank and each bonus objective. */
function performanceLines(result: MissionResult, mission: MissionData): string[] {
  const p = result.performance;
  if (!p || !result.success) return [];
  const n = Math.round;
  return [
    `難度 ${DIFFICULTY_TEXT[result.difficulty ?? 'normal']}・分數 ${p.points}・最高連擊 ${p.maxChain}`,
    `時間 ${n(p.time)}＋連擊 ${n(p.chain)}＋生存 ${n(p.survival)}＋附加 ${n(p.bonus)}＝${n(p.total)}`,
    ...(mission.bonusObjectives ?? []).map((b, i) => `${p.bonusResults[i] ? '達成' : '未達'}：${BONUS_TEXT[b.type](b.value)}`),
  ];
}

/** Settlement lines of one finished sortie; balances are after the fee. */
export function debriefLines(
  result: MissionResult,
  mission: MissionData,
  balance: { supplyPoints: number; coreSalvage: number },
  joined: readonly string[] = [],
): string[] {
  return [
    `${mission.displayName}：${result.success ? '任務成功' : '任務失敗'}（${END_TEXT[result.reason]}）`,
    `時間 ${clock(result.timeSec)}${result.rank ? `・評價 ${result.rank}` : ''}`,
    ...(result.endlessWave !== undefined ? [`無限模式：抵達第 ${result.endlessWave} 波・最終分數 ${result.endlessScore ?? 0}`] : []),
    ...performanceLines(result, mission),
    ...(result.convoySurvivors === null ? [] : [`存活船隻 ${result.convoySurvivors}/${mission.convoy!.count}`]),
    `擊墜收入 補給 ${result.killRewards.supplyPoints}・殘骸 ${result.killRewards.coreSalvage}`,
    `結算收入 補給 +${result.gain.supplyPoints}・殘骸 +${result.gain.coreSalvage}`,
    ...(result.ammoCost > 0 ? [`彈藥費 −${result.ammoCost}`] : []),
    `持有 補給 ${balance.supplyPoints}・殘骸 ${balance.coreSalvage}`,
    ...(joined.length > 0 ? [`新加入：${joined.join('、')}`] : []),
  ];
}
