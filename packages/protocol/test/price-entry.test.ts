// Price of a model (03 Section 11.3): prices.setManual Requesting entity {entries: PriceEntry[] }(08 I'm sorry 6 Section)Check it out..
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { priceEntry, type PriceEntry } from '../src/index.js';

const MANUAL: PriceEntry = {
  model: { providerId: 'deepseek', modelId: 'deepseek-chat' }, currency: 'CNY',
  perMTok: { input: 2_000_000, output: 8_000_000, cacheRead: 500_000 },
  tiers: [{ aboveInputTokens: 128_000, perMTok: { input: 4_000_000 } }],
  timeOfDay: { utcOffset: '+08:00', basePermille: 500, windows: [{ weekdays: [1, 2, 3, 4, 5], from: '09:00', to: '12:00', permille: 1000 }] },
  source: { kind: 'manual', sourceId: 'manual', version: '1', enteredAt: 1_762_000_000_000 },
};

test('[I-02] PriceEntry：手填与目录两种 model 写法都收，tiers、timeOfDay 可省；单价是非负整数', () => {
  assert.equal(priceEntry.check(MANUAL).ok, true);
  const { tiers: _tiers, timeOfDay: _time, ...plain } = MANUAL;
  assert.equal(priceEntry.check({ ...plain, model: { catalogProvider: 'deepseek', modelId: 'deepseek-chat' }, source: { kind: 'catalog', sourceId: 'models.dev', version: '2026-11-10' } }).ok, true);
  assert.equal(priceEntry.check({ ...MANUAL, perMTok: { input: 1.5, output: 1 } }).ok, false);
  assert.equal(priceEntry.check({ ...MANUAL, perMTok: { input: 1 } }).ok, false);
  assert.equal(priceEntry.check({ ...MANUAL, tiers: [{ aboveInputTokens: -1, perMTok: {} }] }).ok, false);
  for (const weekdays of [[0], [8]]) {
    assert.equal(priceEntry.check({ ...MANUAL, timeOfDay: { ...MANUAL.timeOfDay, windows: [{ weekdays, from: '09:00', to: '12:00', permille: 1000 }] } }).ok, false, String(weekdays));
  }
  assert.equal(priceEntry.check({ ...MANUAL, timeOfDay: { ...MANUAL.timeOfDay, windows: [{ weekdays: [7], from: '09:00', to: '12:00', permille: 1000 }] } }).ok, true);
  assert.equal(priceEntry.check({ ...MANUAL, currency: '' }).ok, false);
  assert.equal(priceEntry.check({ ...MANUAL, extra: 1 }).ok, false);
});

test('[I-02] PriceEntry 的时段照 Z-420：weekdays 1 至 7 不空不重复；utcOffset ±HH:MM 在 -12:00 至 +14:00；时段 [from, to)，to 可为 24:00，from 必须早于 to', () => {
  const at = (utcOffset: string, window: { weekdays: number[]; from: string; to: string }): boolean =>
    priceEntry.check({ ...MANUAL, timeOfDay: { utcOffset, basePermille: 1000, windows: [{ ...window, permille: 500 }] } }).ok;
  const day = { weekdays: [1, 7], from: '00:00', to: '24:00' };
  for (const offset of ['+08:00', '-12:00', '+14:00', '+00:00', '-03:30', '+05:45']) assert.equal(at(offset, day), true, offset);
  for (const offset of ['08:00', '+8:00', '+0800', '-12:30', '+14:01', '+15:00', '+08:60', 'UTC+8']) assert.equal(at(offset, day), false, offset);
  for (const weekdays of [[], [1, 1], [1.5]]) assert.equal(at('+08:00', { ...day, weekdays }), false, JSON.stringify(weekdays));
  for (const [from, to] of [['09:00', '12:00'], ['23:59', '24:00'], ['00:00', '00:01']] as const) assert.equal(at('+08:00', { ...day, from, to }), true, `${from}-${to}`);
  for (const [from, to] of [['12:00', '09:00'], ['09:00', '09:00'], ['22:00', '02:00'], ['24:00', '24:00'], ['00:00', '00:00'], ['9:00', '12:00'], ['09:00', '24:01'], ['23:60', '24:00']] as const) {
    assert.equal(at('+08:00', { ...day, from, to }), false, `${from}-${to}`);
  }
  assert.equal(priceEntry.check({ ...MANUAL, timeOfDay: { utcOffset: '+08:00', basePermille: -1, windows: [] } }).ok, false);
  assert.equal(priceEntry.check({ ...MANUAL, timeOfDay: { utcOffset: '+08:00', basePermille: 1000, windows: [{ ...day, permille: 1.5 }] } }).ok, false);
});
