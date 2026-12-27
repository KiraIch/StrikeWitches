/** Player-facing description of an inherent magic. Every number is read from the data. */
import type { CharacterData, DashData } from '../core/types';

export type GuideDevice = 'all' | 'keyboard' | 'touch' | 'gamepad';

/** The bindings of input/mapping.ts for the cast and for the lock. */
const CAST: Record<Exclude<GuideDevice, 'all'>, string> = { keyboard: '鍵盤 V', gamepad: '手把十字上', touch: '觸控「魔法」鈕' };
const LOCK: Record<Exclude<GuideDevice, 'all'>, string> = { keyboard: '鍵盤 T', gamepad: '手把 R3', touch: '觸控「鎖定」鈕' };

const pct = (v: number): string => `${Math.round(v * 100)}%`;

/** Ability params worth showing, in reading order. */
const PARAMS: [key: string, text: (v: number) => string][] = [
  ['radiusM', (v) => `作用半徑 ${v} m`],
  ['rangeM', (v) => `範圍 ${v} m`],
  ['lockCount', (v) => `最多顯示 ${v} 個目標`],
  ['leadSec', (v) => `預判 ${v} s`],
  ['damage', (v) => `傷害 ${v}`],
  ['damagePerSec', (v) => `每秒傷害 ${v}`],
  ['ap', (v) => `穿甲 ${v}`],
  ['healHpPerSec', (v) => `每秒回復 ${v} HP`],
  ['coreDamageMul', (v) => `核心傷害 ×${v}`],
  ['speedMul', (v) => `速度 ×${v}`],
  ['accelMul', (v) => `加速 ×${v}`],
  ['spreadMul', (v) => `散布 ×${v}`],
  ['apMul', (v) => `穿甲倍率 ×${v}`],
  ['fireRateMul', (v) => `射速 ×${v}`],
  ['strengthOffsetBonus', (v) => `怪力 +${pct(v)}`],
  ['shieldStrengthMul', (v) => `護盾強度 ×${v}`],
  ['damageTakenMul', (v) => `所受傷害 ×${v}`],
  ['worldTimeScale', (v) => `世界時間 ×${v}`],
  ['mpDrainPerSec', (v) => `持續耗魔 ${v}/s`],
  ['selfHpDrainPerSec', (v) => `持續耗損 HP ${v}/s`],
];

export function abilityGuide(ability: CharacterData['ability'], device: GuideDevice = 'all'): string[] {
  const { params } = ability;
  const dash = params['dash'] as DashData | undefined;
  const bind = (keys: typeof CAST) => (device === 'all' ? `${keys.keyboard}／${keys.gamepad}／${keys.touch}` : keys[device]);
  const lines = [`固有魔法「${ability.displayName}」`];
  if (ability.guide) lines.push(`效果：${ability.guide.effect}`);
  lines.push(`操作：按 ${bind(CAST)} 施放（需在飛行中且魔力足夠）。`);
  if (dash) lines.push(`衝刺方向：鎖定的目標（${bind(LOCK)}）在衝刺距離內時追向它；否則朝準星方向，準星附近有敵人時自動追擊。`);
  if (ability.guide) lines.push(`時機：${ability.guide.timing}`);
  lines.push(
    `基礎耗魔 ${ability.mpCost}・持續 ${ability.durationSec} s・冷卻 ${ability.cooldownSec} s（效果結束後起算）`,
  );
  const numbers = PARAMS.flatMap(([key, text]) => (typeof params[key] === 'number' ? [text(params[key])] : []));
  if (numbers.length > 0) lines.push(numbers.join('・'));
  if (dash) {
    lines.push(
      `衝刺 ${dash.speedMps} m/s、最遠 ${dash.maxDistanceM} m・撞擊傷害 ${dash.damage}（穿甲 ${dash.ap}、核心 ×${dash.coreMul}）・正面 ${dash.guardHalfAngleDeg}° 內減傷 ${pct(1 - dash.guardDamageMul)}`,
    );
  }
  return lines;
}
