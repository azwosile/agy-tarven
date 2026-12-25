import { randomInt } from 'node:crypto';

/**
 * Deterministic cryptographic dice roller for TRPG/stat mode.
 */
export function rollDice({ skill = '检定', mod = 0, dc = 14, sides = 20, count = 1 } = {}) {
  const safeSides = Math.max(2, Math.min(1000, Math.floor(Number(sides) || 20)));
  const safeCount = Math.max(1, Math.min(20, Math.floor(Number(count) || 1)));
  const safeMod = Math.max(-50, Math.min(50, Math.floor(Number(mod) || 0)));
  const safeDc = Math.max(1, Math.min(100, Math.floor(Number(dc) || 14)));

  const rolls = [];
  for (let i = 0; i < safeCount; i++) {
    rolls.push(randomInt(1, safeSides + 1));
  }
  const sum = rolls.reduce((a, b) => a + b, 0);
  const total = sum + safeMod;

  let verdict = total >= safeDc ? '成功' : '未通过';
  let tier = total >= safeDc ? 'pass' : 'fail';
  if (safeSides === 20 && safeCount === 1) {
    if (rolls[0] === 20) {
      verdict = '大成功';
      tier = 'crit_pass';
    } else if (rolls[0] === 1) {
      verdict = '大失败';
      tier = 'crit_fail';
    } else if (total >= safeDc - 2 && total < safeDc) {
      verdict = '勉强通过';
      tier = 'partial';
    }
  }

  const modStr = safeMod >= 0 ? `+${safeMod}` : `${safeMod}`;
  const summary = `${skill}：${safeCount}d${safeSides}(${rolls.join(',')})${safeMod !== 0 ? modStr : ''} = ${total}（DC ${safeDc}，${verdict}）`;

  return {
    skill: String(skill || '检定'),
    sides: safeSides,
    count: safeCount,
    rolls,
    mod: safeMod,
    dc: safeDc,
    total,
    verdict,
    tier,
    summary,
    timestamp: new Date().toISOString(),
  };
}
