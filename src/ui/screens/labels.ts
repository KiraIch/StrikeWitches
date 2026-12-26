/** Player-facing wording of the hangar. */
import type { LoadState, Nationality, RejectReason, UpgradeData } from '../../core/types';
import { isCostEffect } from '../../data/crossCheck';
import type { TwrGrade } from '../../hangar/panel';
import type { LoadoutError } from '../../hangar/rules';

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

export const ERROR_TEXT: Record<LoadoutError, string> = {
  E_NOT_UNLOCKED: '有尚未解鎖的角色、機型、武器或彈種',
  E_RESERVED_CHARACTER: '此角色尚未開放',
  E_SLOT_MISMATCH: '武器裝在不支援的欄位',
  E_DUAL_NOT_ALLOWED: '主武器不可雙持',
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
