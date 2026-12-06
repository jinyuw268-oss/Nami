import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availableNeeds, selectItems } from '../../accept/select.js';
import type { AcceptanceItem, Need } from '../../accept/types.js';

function item(id: string, stage: number, extra: Partial<AcceptanceItem> = {}): AcceptanceItem {
  return { id, stage, title: id, source: 'test', kind: 'auto', needs: [], verdictBy: ['check'], ...extra };
}

const all: AcceptanceItem[] = [
  item('0-1', 0), item('0-2', 0, { regress: false }), item('0-3', 0, { needs: ['real_model'] }),
  item('1-1', 1), item('1-10', 1), item('1-2', 1), item('1-9', 1, { needs: ['phone'], kind: 'manual' }),
  item('2-1', 2),
];

test('accept 选条目：stage ≤ N、regress 不为 false 的装入，所属阶段本身的一定跑，按阶段和编号的数字顺序排', () => {
  const ids = (n: number): string[] => selectItems(all, { stage: n, full: false }).map((i) => i.id);
  assert.deepEqual(ids(1), ['0-1', '1-1', '1-2', '1-9', '1-10']);
  assert.deepEqual(ids(0), ['0-1', '0-2', '0-3']);
  assert.deepEqual(ids(2), ['0-1', '1-1', '1-2', '1-10', '2-1']);
});

test('accept 选条目：需要真实模型、手机、你的眼睛的条目只在所属阶段和阶段 9 重跑，--full 全部重跑', () => {
  const heavy = (stage: number, full: boolean): string[] => selectItems(all, { stage, full }).map((i) => i.id).filter((id) => id === '0-3' || id === '1-9');
  assert.deepEqual(heavy(1, false), ['1-9']);
  assert.deepEqual(heavy(2, false), []);
  assert.deepEqual(heavy(2, true), ['0-3', '1-9']);
  assert.deepEqual(heavy(9, false), ['0-3', '1-9']);
});

test('accept 选条目：--item 只留指定的一条，不在范围里就是空', () => {
  assert.deepEqual(selectItems(all, { stage: 1, item: '1-2', full: false }).map((i) => i.id), ['1-2']);
  assert.deepEqual(selectItems(all, { stage: 1, item: '2-1', full: false }), []);
});

test('accept 的条件：本机有人在终端前，所以 user_eyes 算有；ci 一个也没有；--have 再补', () => {
  const want = (list: Need[]): string[] => [...list].sort();
  assert.deepEqual(want([...availableNeeds('local', [])]), ['user_eyes']);
  assert.deepEqual(want([...availableNeeds('ci', [])]), []);
  assert.deepEqual(want([...availableNeeds('ci', ['real_model'])]), ['real_model']);
});
