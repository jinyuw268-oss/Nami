import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  eventType, id, ID_PREFIXES, makeId, pluginId,
  type EventType, type IdPrefix, type PluginId, type SessionId, type TaskId,
} from '../src/index.js';
import { rng } from './support/random.js';

const zeros = { next: (): number => 0 };

test('[CR-03] 标识：01 第 2.1 节的 30 个前缀，每个都能生成并通过自己的校验', () => {
  assert.equal(ID_PREFIXES.length, 30);
  assert.equal(new Set(ID_PREFIXES).size, 30);
  for (const prefix of ID_PREFIXES) {
    const value = makeId(prefix, 1469918176385, rng(7));
    assert.match(value, new RegExp(`^${prefix}_01ARYZ6S41[0-9A-HJKMNP-TV-Z]{16}$`));
    assert.equal(id(prefix).check(value).ok, true, prefix);
  }
  assert.equal(id('tsk').name, 'TaskId');
  assert.equal(id('blk').name, 'blockId');
  const sample: TaskId = 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAV';
  assert.deepEqual(id('tsk').check(sample), { ok: true, value: sample });
});

test('[CR-03] 标识：大小写、长度、字母表外的字母、别的前缀都不合格', () => {
  const session: SessionId = 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV';
  const bad = [
    'tsk_01aryz6s41tsv4rrffq69g5fav', 'tsk_01ARYZ6S41TSV4RRFFQ69G5FA', 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAVX',
    'tsk_01ARYZ6S41TSV4RRFFQ69G5FAI', 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAL', 'tsk_01ARYZ6S41TSV4RRFFQ69G5FAO',
    'tsk_01ARYZ6S41TSV4RRFFQ69G5FAU', 'tsk01ARYZ6S41TSV4RRFFQ69G5FAV', 'TSK_01ARYZ6S41TSV4RRFFQ69G5FAV', session, 7,
  ];
  for (const value of bad) assert.equal(id('tsk').check(value).ok, false, String(value));
  assert.deepEqual(id('tsk').check(session), {
    ok: false, issues: [{ path: '', message: '不符合：tsk_ 加 26 位 Crockford Base32（01 第 2.1 节）' }],
  });
  assert.equal(id('ssn').check(session).ok, true);
});

test('makeId：前 10 位是毫秒时间（大端），后 16 位取自随机源', () => {
  assert.equal(makeId('evt', 0, zeros), `evt_${'0'.repeat(26)}`);
  assert.equal(makeId('evt', 2 ** 50 - 1, { next: () => 0.999999 }), `evt_${'Z'.repeat(26)}`);
  assert.equal(makeId('run', 1469918176385, zeros), 'run_01ARYZ6S410000000000000000');
});

test('[CR-06] makeId：时间不是 [0, 2^50) 里的整数、随机数不在 [0, 1)、前缀不认识，都是程序缺陷，抛错', () => {
  for (const time of [-1, 1.5, 2 ** 50, Number.NaN]) assert.throws(() => makeId('evt', time, zeros), /makeId 的时间/);
  for (const r of [1, -0.1, Number.NaN]) assert.throws(() => makeId('evt', 0, { next: () => r }), /random\.next/);
  const notAPrefix: string = 'xyz';
  assert.throws(() => makeId(notAPrefix as IdPrefix, 0, zeros), /前缀/);
});

test('性质：同一前缀下，时间早的标识排在前面；生成的标识总能通过校验', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = rng(seed);
    const prefix = r.pick(ID_PREFIXES);
    const a = Math.floor(r.next() * 2 ** 50);
    const b = Math.floor(r.next() * 2 ** 50);
    const [early, late] = a < b ? [a, b] : [b, a];
    if (early === late) continue;
    const first = makeId(prefix, early, r);
    const second = makeId(prefix, late, r);
    assert.ok(first < second, `种子 ${seed}`);
    assert.equal(id(prefix).check(first).ok && id(prefix).check(second).ok, true, `种子 ${seed}`);
  }
});

test('[CR-03] 插件标识：builtin.<名字>、test.<名字> 或 2 至 6 段的倒写域名（02 第 2.1 节）', () => {
  const good: PluginId[] = ['builtin.journal', 'test.fake-model', 'com.example.crm', 'a.b', 'a.b.c.d.e.f', 'io.x1-y'];
  for (const value of good) assert.equal(pluginId.check(value).ok, true, value);
  const bad = [
    'builtin', 'builtin.a.b', 'test.a.b', 'ext.foo', 'product.x', 'Com.example', 'com.1x', 'com..x', 'a.b.c.d.e.f.g',
    `com.${'a'.repeat(61)}`, 'com.example_crm', '-a.b', 'com.example.',
  ];
  for (const value of bad) assert.equal(pluginId.check(value).ok, false, value);
  assert.equal(pluginId.name, 'PluginId');
});

test('[CR-03] 事件类型：核心是“领域.事情”；第三方是 ext.<第三方插件标识>.<事情>（01 第 5.1 节）', () => {
  const good: EventType[] = ['task.created', 'model.output_delta', 'journal.segment_opened', 'ext.com.example.crm.ticket_synced', 'ext.a.b.c2_x'];
  for (const value of good) assert.equal(eventType.check(value).ok, true, value);
  const bad = [
    'task', 'Task.created', 'task.created.extra', 'task.', '.created', 'task-x.created', 'task.Created',
    'ext.builtin.journal.x', 'ext.test.x.y', 'ext.com.example.Bad', 'ext.com.example.a-b', 'ext.com', 'ext.product.x.y',
  ];
  for (const value of bad) assert.equal(eventType.check(value).ok, false, value);
  assert.equal(eventType.name, 'EventType');
});
