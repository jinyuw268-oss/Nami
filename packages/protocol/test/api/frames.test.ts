import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  componentsReport, liveChannelParam, parseJson, parseLiveChannelParam, pollResponse, streamFrame, STREAM_PROTOCOL,
  type ComponentsReport, type EventEnvelope, type SchemaIssue, type StreamFrame,
} from '../../src/index.js';

const HASH = '0123456789abcdef'.repeat(4);
const DEVICE = 'dev_01ARYZ6S41TSV4RRFFQ69G5FAV';
const BROWSER = 'cps_01ARYZ6S41TSV4RRFFQ69G5FAV';

const components: ComponentsReport = {
  components: [
    { slot: 'journal', plugin: 'builtin.journal', version: '0.1.0', trust: 'builtin', builtin: true, protected: true, state: 'active' },
    { slot: 'gateway', plugin: 'com.example.gw', version: '2.0.0', trust: 'trusted', builtin: false, protected: true, state: 'unavailable' },
  ],
  assembly: { source: 'data_dir', revision: 3, drift: false },
};

function envelope(seq: number): EventEnvelope {
  return {
    seq, id: 'evt_01ARYZ6S41TSV4RRFFQ69G5FAV', ts: 1790000000500, type: 'approval.requested', v: 1, provenance: 'observed',
    source: { plugin: 'builtin.policy', version: '0.1.0' }, actor: { kind: 'system', module: 'policy' }, scope: {}, data: {}, hash: HASH,
  };
}

// 08 Example of section 8.2 (after=1840, at the end of the current period, 1841), with ellipsis mark completed by 01 Section 8.2.
const FRAMES: readonly StreamFrame[] = [
  {
    kind: 'hello', protocol: STREAM_PROTOCOL, serverTime: 1790000000000, headSeq: 1841, projectionVersion: 'p1', transport: 'lan_plain',
    session: { scope: 'device', deviceId: DEVICE }, components, clock: { kind: 'live' }, warnings: [],
  },
  { kind: 'event', event: envelope(1841) },
  { kind: 'caught_up', seq: 1841 },
  { kind: 'heartbeat', serverTime: 1790000001000, headSeq: 1841 },
  { kind: 'live', channel: { kind: 'browser_view', computerSessionId: BROWSER }, afterSeq: 1841, frame: { at: 1790000001500, mime: 'image/jpeg', width: 1280, height: 800, data: 'AAEC/w==' } },
  { kind: 'resync', reason: 'segment_removed' },
];

function issues(value: unknown): readonly SchemaIssue[] {
  const result = streamFrame.check(value);
  return result.ok ? [] : result.issues;
}

test('[CR-03] 推送帧：01 第 8.2 节的六种各一例都合格，原样交出', () => {
  for (const frame of FRAMES) assert.deepEqual(streamFrame.check(frame), { ok: true, value: frame }, frame.kind);
  assert.equal(STREAM_PROTOCOL, 1);
  const desktop = { ...FRAMES[0], session: { scope: 'desktop' }, transport: 'loopback', clock: { kind: 'replay_check', speed: 10 }, warnings: ['data_dir_permissions'] };
  assert.equal(streamFrame.check(desktop).ok, true);
});

test('[CR-03] 帧上多出的字段忽略（响应可以加字段，08 第 2.1 节）；事件信封本身照 01 的规则严格查', () => {
  assert.equal(streamFrame.check({ kind: 'heartbeat', serverTime: 1, headSeq: 0, load: 0.5 }).ok, true);
  assert.equal(streamFrame.check({ kind: 'event', event: { ...envelope(1), extra: true } }).ok, false);
});

test('[CR-03] 不合格的帧：未知的 kind 只报一条；序号、时间、传输、警告、临时帧的数据都按 01 第 8.2 节查', () => {
  assert.deepEqual(issues({ kind: 'bye' }).map((issue) => issue.path), ['kind']);
  const bad: unknown[] = [
    { kind: 'caught_up', seq: -1 }, { kind: 'caught_up', seq: 1.5 }, { kind: 'heartbeat', serverTime: 1, headSeq: '1' },
    { kind: 'resync', reason: 'cursor_ahead' }, { kind: 'event', event: { ...envelope(2), cause: 2 } },
    { ...FRAMES[0], transport: 'wifi' }, { ...FRAMES[0], warnings: ['disk_full'] }, { ...FRAMES[0], clock: { kind: 'replay_check' } },
    { ...FRAMES[0], session: { scope: 'device', deviceId: 'ssn_01ARYZ6S41TSV4RRFFQ69G5FAV' } },
    { ...FRAMES[0], components: { components: [{ ...components.components[0], slot: 'ui' }], assembly: components.assembly } },
    { ...FRAMES[4], frame: { at: 1, mime: 'image/gif', width: 1, height: 1, data: 'AA==' } },
    { ...FRAMES[4], frame: { at: 1, mime: 'image/png', width: 0, height: 1, data: 'AA==' } },
    { ...FRAMES[4], frame: { at: 1, mime: 'image/png', width: 1, height: 1, data: 'not base64!' } },
    { ...FRAMES[4], channel: { kind: 'desktop_view', computerSessionId: BROWSER } },
    'hello', null, [],
  ];
  for (const value of bad) assert.notDeepEqual(issues(value), [], JSON.stringify(value));
});

test('[CR-03] 组件报告照 02 第 9.2 节：八个位置、两种状态、装配的来源与修订号', () => {
  assert.deepEqual(componentsReport.check(components), { ok: true, value: components });
  assert.equal(componentsReport.check({ ...components, assembly: { source: 'network', revision: 1, drift: false } }).ok, false);
  assert.equal(componentsReport.check({ components: [], assembly: { source: 'cli', revision: -1, drift: true } }).ok, false);
  for (const slot of ['journal', 'secrets', 'policy', 'sandbox', 'gateway', 'models', 'runtime', 'orchestrator']) {
    const entry = { ...components.components[0], slot };
    assert.equal(componentsReport.check({ components: [entry], assembly: components.assembly }).ok, true, slot);
  }
});

test('[CR-03] 长轮询的响应体 { frames, cursor }（08 第 8.5 节）经 parseJson 校验', () => {
  const body = { frames: [FRAMES[2], FRAMES[3]], cursor: 1841 };
  assert.deepEqual(parseJson(JSON.stringify(body), pollResponse), { ok: true, value: body });
  assert.equal(parseJson(JSON.stringify({ frames: [{ kind: 'bye' }], cursor: 1 }), pollResponse).ok, false);
  assert.equal(parseJson(JSON.stringify({ frames: [] }), pollResponse).ok, false);
});

test('临时频道在查询串里写成 browser_view:<会话标识>（08 第 8.1 节的 live 参数），往返不变', () => {
  const channel = { kind: 'browser_view', computerSessionId: BROWSER } as const;
  assert.equal(liveChannelParam(channel), `browser_view:${BROWSER}`);
  assert.deepEqual(parseLiveChannelParam(liveChannelParam(channel)), { ok: true, value: channel });
  for (const text of ['browser_view', `desktop_view:${BROWSER}`, 'browser_view:cps_1', `browser_view:${BROWSER}:x`, '']) {
    assert.equal(parseLiveChannelParam(text).ok, false, text);
  }
});
