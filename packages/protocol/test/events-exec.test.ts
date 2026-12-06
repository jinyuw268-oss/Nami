// Implementation of events in the five environmental areas (E/CN.15/1997/)computer, browser, desktop, helper, sandbox, 23;, 3.8, 06, 10, 06b Section 12)
// (a) Each type: a complete and qualified sample (the type of sample is a data interface, one field more than one can be compiled), an unqualified sample (accusations of problem paths);
// It will fill in the links.blobs, volatile (b) Type-by-type checks; sandbox.denied The third tranche of the World Bank's share of the world's largest resource, resolved Separately.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EXEC_EVENTS, coreEventCatalog, modelTextPaths,
  type BlobRef, type EventDraft, type EventType, type ExecEventData, type Scope,
} from '../src/index.js';

const AGT = 'agt_01J0000000000000000000000A';
const TSK = 'tsk_01J0000000000000000000000A';
const ASG = 'asg_01J0000000000000000000000A';
const CPS = 'cps_01J0000000000000000000000A';
const LSE = 'lse_01J0000000000000000000000A';
const PRC = 'prc_01J0000000000000000000000A';
const TCL = 'tcl_01J0000000000000000000000A';
const RUN = 'run_01J0000000000000000000000A';
const BLK = 'blk_01J0000000000000000000000A';
const DNY = 'dny_01J0000000000000000000000A';
const APR = 'apr_01J0000000000000000000000A';
const OBS = 'obs_01J0000000000000000000000A';
const MCP = 'mcp_01J0000000000000000000000A';
const SHA = 'ab'.repeat(32);
const IMAGE: BlobRef = { hash: SHA, size: 2048, mime: 'image/png' };
const AGENT_SCOPE: Scope = { agentId: AGT, rootTaskId: TSK, taskId: TSK, assignmentId: ASG };

const APP = { id: 'org.example.notes', name: 'Notes', path: '/apps/Notes', signer: 'Example Corp' };
const CAPABILITIES = {
  capture: { window: true, app: true, maxEdge: 4096 },
  windows: { list: true, frontmost: true, hitTest: true },
  input: { click: true, drag: true, scroll: true, key: true, type: ['keys' as const, 'paste' as const], verifyText: true },
  appAuthorization: 'strong' as const, userInputWatch: ['tap' as const], permissions: ['accessibility' as const, 'screen_recording' as const],
};

type Sample<K extends keyof ExecEventData> = { data: ExecEventData[K]; scope?: Scope; blobs?: BlobRef[]; corr?: string };
type Samples = { [K in keyof ExecEventData]: Sample<K> };

const SAMPLES: Samples = {
  'computer.session_started': {
    scope: AGENT_SCOPE, corr: TCL,
    data: {
      computerSessionId: CPS, agentId: AGT, kind: 'browser', provider: 'local', computerId: 'local', profileId: 'agent-1',
      browser: { channel: 'stable', version: '140.0', headless: false }, epoch: 1,
    },
  },
  'computer.session_ended': { data: { computerSessionId: CPS, reason: 'user_closed', detail: 'window closed' } },
  'computer.keyframe': {
    blobs: [IMAGE], corr: TCL,
    data: {
      computerSessionId: CPS, toolCallId: TCL, image: IMAGE, phase: 'observe', epoch: 2, width: 1280, height: 800,
      url: 'https://example.test/a', windowId: 'win-7', observationId: OBS,
    },
  },
  'computer.actions_voided': {
    data: { computerSessionId: CPS, epoch: 2, reason: 'takeover', voidedToolCallIds: [TCL], lowLevelDiscarded: 3 },
  },
  'computer.process_started': {
    scope: AGENT_SCOPE, corr: TCL,
    data: { processId: PRC, agentId: AGT, toolCallId: TCL, runId: RUN, name: 'dev-server', command: 'npm run dev', pid: 4242, sandbox: 'enforce' },
  },
  'computer.process_exited': {
    data: { processId: PRC, exitCode: null, signal: 'SIGTERM', reason: 'stopped', output: IMAGE, leftovers: [{ pid: 4250, command: 'node watcher.js' }] },
    blobs: [IMAGE],
  },
  'browser.page_loaded': {
    corr: TCL, data: { computerSessionId: CPS, url: 'https://example.test/', title: 'Example', tabId: 'tab-1', toolCallId: TCL, byUser: false, httpStatus: 200 },
  },
  'browser.request_blocked': {
    corr: TCL,
    data: {
      computerSessionId: CPS, blockId: BLK, url: 'https://files.example.test/a.zip', reason: 'download', held: true, toolCallId: TCL,
      download: { filename: 'a.zip', mime: 'application/zip', size: 1024 },
    },
  },
  'browser.request_resolved': { data: { computerSessionId: CPS, blockId: BLK, outcome: 'allowed', approvalId: APR } },
  'browser.download_completed': { data: { computerSessionId: CPS, blockId: BLK, path: '/work/downloads/a.zip', size: 1024, sha256: SHA } },
  'desktop.lease_requested': {
    scope: AGENT_SCOPE, corr: TCL, data: { leaseId: LSE, agentId: AGT, desktopId: 'local', toolCallId: TCL, queuePosition: 1 },
  },
  'desktop.lease_granted': {
    scope: AGENT_SCOPE, data: { leaseId: LSE, agentId: AGT, desktopId: 'local', computerSessionId: CPS, waitedMs: 1500 },
  },
  'desktop.lease_released': { scope: { agentId: AGT }, data: { leaseId: LSE, agentId: AGT, desktopId: 'local', reason: 'service_restart', heldMs: 60000 } },
  'desktop.permission_missing': {
    corr: TCL, data: { permission: 'screen_recording', detectedBy: 'capture_failed', toolCallId: TCL, howToFix: 'Open the settings page and allow screen recording.' },
  },
  'desktop.permission_restored': { data: { permission: 'accessibility' } },
  'desktop.app_blocked': {
    scope: { agentId: AGT }, corr: TCL,
    data: { agentId: AGT, app: APP, reason: 'not_authorized', leaseId: LSE, toolCallId: TCL, windowId: 'win-9', helperLogSeq: 12 },
  },
  'desktop.user_input_detected': { data: { leaseId: LSE, kind: 'mouse', pauseApplied: true } },
  'helper.connected': {
    data: {
      version: '0.1.0', protocolVersion: 1, commands: ['sys.hello', 'in.lease', 'in.click', 'watch.user_input'], transport: 'loopback', route: 'A2',
      os: { name: 'ExampleOS', version: '26.2', arch: 'arm64' }, capabilities: CAPABILITIES, listenPort: 52144,
    },
  },
  'helper.disconnected': { data: { reason: 'crash', exitCode: 139, willRestart: true, restartInMs: 1000 } },
  'helper.auth_rejected': { data: { transport: 'loopback', stage: 'helper_proof', count: 3, firstAt: 1_760_000_000_000 } },
  'sandbox.denied': {
    scope: { agentId: AGT }, corr: TCL,
    data: {
      denialId: DNY, runId: RUN, subject: { kind: 'tool_call', toolCallId: TCL, agentId: AGT }, op: 'net', target: 'example.test:443',
      resolved: '93.184.216.34', detectedBy: 'proxy', held: true, late: false,
    },
  },
  'sandbox.denial_resolved': { data: { denialId: DNY, outcome: 'denied', approvalId: APR } },
  'sandbox.scratch_cleared': { data: { agentId: AGT, bytes: 4096 } },
};

const TYPES = Object.keys(SAMPLES).sort();

function draftOf(type: string, data: unknown, rest: { scope?: Scope; blobs?: BlobRef[]; corr?: string } = {}): EventDraft {
  const { scope = {}, blobs, corr } = rest;
  return {
    type: type as EventType, provenance: 'observed', actor: { kind: 'system', module: 'exec' }, scope, data,
    ...(blobs === undefined ? {} : { blobs }), ...(corr === undefined ? {} : { corr }),
  };
}

function sampleDraft<K extends keyof ExecEventData>(type: K, data: unknown = SAMPLES[type].data): EventDraft {
  const { scope, blobs, corr } = SAMPLES[type];
  return draftOf(type, data, { ...(scope === undefined ? {} : { scope }), ...(blobs === undefined ? {} : { blobs }), ...(corr === undefined ? {} : { corr }) });
}

function problems(draft: EventDraft): string[] {
  const result = coreEventCatalog.checkDraft(draft, 'exec');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

function patched<K extends keyof ExecEventData>(type: K, patch: Record<string, unknown>): Record<string, unknown> {
  return { ...SAMPLES[type].data, ...patch };
}

function omitted<K extends keyof ExecEventData>(type: K, key: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...SAMPLES[type].data };
  delete copy[key];
  return copy;
}

test('[CR-11] 执行环境：23 种类型都登记在 EXEC_EVENTS 和核心目录里，归 06、产生者 exec、来源性质 observed、要落盘、版本 1', () => {
  assert.deepEqual(EXEC_EVENTS.map((spec) => spec.type), TYPES);
  assert.equal(TYPES.length, 23);
  for (const spec of EXEC_EVENTS) {
    assert.equal(coreEventCatalog.get(spec.type), spec);
    assert.equal(spec.owner, '06', spec.type);
    assert.deepEqual(spec.producers, ['exec'], spec.type);
    assert.deepEqual(spec.provenance, ['observed'], spec.type);
    assert.equal(spec.durable, true, spec.type);
    assert.equal(spec.v, 1, spec.type);
    assert.deepEqual(modelTextPaths(spec.payload), [], spec.type);   // [CR-12 No, I'm not.ModelText Fields (%1)06b Section 12: command, name and tool.call_requested.args (Equal treatment)
  }
});

test('[CR-11] 执行环境：每种类型的必填关联、关联号、大块内容、volatile 与说明一致', () => {
  const expected: Record<string, { scope: string[]; blobs: string; volatile?: string[] }> = {
    'computer.session_started': { scope: ['agentId'], blobs: 'none' },
    'computer.session_ended': { scope: [], blobs: 'none' },
    'computer.keyframe': { scope: [], blobs: 'required' },
    'computer.actions_voided': { scope: [], blobs: 'none' },
    'computer.process_started': { scope: ['agentId'], blobs: 'none', volatile: ['pid'] },
    'computer.process_exited': { scope: [], blobs: 'optional' },
    'browser.page_loaded': { scope: [], blobs: 'none' },
    'browser.request_blocked': { scope: [], blobs: 'none' },
    'browser.request_resolved': { scope: [], blobs: 'none' },
    'browser.download_completed': { scope: [], blobs: 'none' },
    'desktop.lease_requested': { scope: ['agentId'], blobs: 'none' },
    'desktop.lease_granted': { scope: ['agentId'], blobs: 'none' },
    'desktop.lease_released': { scope: ['agentId'], blobs: 'none' },
    'desktop.permission_missing': { scope: [], blobs: 'none' },
    'desktop.permission_restored': { scope: [], blobs: 'none' },
    'desktop.app_blocked': { scope: ['agentId'], blobs: 'none' },
    'desktop.user_input_detected': { scope: [], blobs: 'none' },
    'helper.connected': { scope: [], blobs: 'none', volatile: ['listenPort'] },
    'helper.disconnected': { scope: [], blobs: 'none' },
    'helper.auth_rejected': { scope: [], blobs: 'none' },
    'sandbox.denied': { scope: [], blobs: 'none' },
    'sandbox.denial_resolved': { scope: [], blobs: 'none' },
    'sandbox.scratch_cleared': { scope: [], blobs: 'none' },
  };
  assert.deepEqual(Object.keys(expected).sort(), TYPES);
  for (const spec of EXEC_EVENTS) {
    const want = expected[spec.type];
    assert.ok(want, spec.type);
    assert.deepEqual([...spec.scope], want.scope, spec.type);
    assert.equal(spec.blobs, want.blobs, spec.type);
    assert.equal(spec.corr, 'optional', spec.type);
    assert.deepEqual(spec.volatile === undefined ? undefined : [...spec.volatile], want.volatile, spec.type);
  }
});

test('[CR-11] 执行环境：每种类型的完整样例都能通过目录校验', () => {
  for (const type of TYPES) {
    const draft = sampleDraft(type as keyof ExecEventData);
    const result = coreEventCatalog.checkDraft(draft, 'exec');
    assert.ok(result.ok, `${type}：${result.ok ? '' : result.issues.map((i) => `${i.path} ${i.message}`).join('；')}`);
  }
});

test('[CR-11] 执行环境：只有 exec 能写，来源性质只能是 observed', () => {
  for (const type of TYPES) {
    const draft = sampleDraft(type as keyof ExecEventData);
    assert.equal(coreEventCatalog.checkDraft(draft, 'policy').ok, false, type);
    assert.deepEqual(problems({ ...draft, provenance: 'model' }), ['provenance'], type);
  }
});

test('[CR-11] 执行环境：数据里多一个没登记的字段、数据不是对象都不合格', () => {
  for (const type of TYPES) {
    const data = { ...(SAMPLES[type as keyof ExecEventData].data), surprise: 1 };
    assert.deepEqual(problems(sampleDraft(type as keyof ExecEventData, data)), ['data.surprise'], type);
    assert.deepEqual(problems(sampleDraft(type as keyof ExecEventData, 'text')), ['data'], type);
  }
});

test('[CR-11] computer.*：取值或必填字段不对，报出字段路径', () => {
  assert.deepEqual(problems(sampleDraft('computer.session_started', patched('computer.session_started', { kind: 'tablet' }))), ['data.kind']);
  assert.deepEqual(problems(sampleDraft('computer.session_started', patched('computer.session_started', { epoch: 0 }))), ['data.epoch']);
  assert.deepEqual(problems(sampleDraft('computer.session_started', patched('computer.session_started', { browser: { channel: 'stable', version: '1' } }))), ['data.browser.headless']);
  assert.deepEqual(problems(sampleDraft('computer.session_ended', omitted('computer.session_ended', 'computerSessionId'))), ['data.computerSessionId']);
  assert.deepEqual(problems(sampleDraft('computer.keyframe', patched('computer.keyframe', { phase: 'during' }))), ['data.phase']);
  assert.deepEqual(problems(sampleDraft('computer.keyframe', omitted('computer.keyframe', 'image'))), ['data.image']);
  assert.deepEqual(problems(sampleDraft('computer.actions_voided', patched('computer.actions_voided', { voidedToolCallIds: ['x'] }))), ['data.voidedToolCallIds[0]']);
  assert.deepEqual(problems(sampleDraft('computer.actions_voided', patched('computer.actions_voided', { reason: 'boredom' }))), ['data.reason']);
  assert.deepEqual(problems(sampleDraft('computer.process_started', omitted('computer.process_started', 'pid'))), ['data.pid']);
  assert.deepEqual(problems(sampleDraft('computer.process_started', patched('computer.process_started', { processId: 'proc-1' }))), ['data.processId']);
  assert.deepEqual(problems(sampleDraft('computer.process_exited', patched('computer.process_exited', { reason: 'vanished' }))), ['data.reason']);
  assert.deepEqual(problems(sampleDraft('computer.process_exited', omitted('computer.process_exited', 'exitCode'))), ['data.exitCode']);
  for (const sandbox of ['enforce', 'none']) assert.deepEqual(problems(sampleDraft('computer.process_started', patched('computer.process_started', { sandbox }))), [], sandbox);
  assert.deepEqual(problems(sampleDraft('computer.process_started', omitted('computer.process_started', 'sandbox'))), ['data.sandbox']);
  assert.deepEqual(problems(sampleDraft('computer.process_exited', omitted('computer.process_exited', 'leftovers'))), []);
  assert.deepEqual(problems(sampleDraft('computer.process_exited', patched('computer.process_exited', { leftovers: [{ pid: -1, command: 'x' }] }))), ['data.leftovers[0].pid']);
  const exitedWithReaped = patched('computer.process_exited', { reason: 'exited', exitCode: 0, signal: null, reaped: 2 });
  assert.deepEqual(problems(sampleDraft('computer.process_exited', exitedWithReaped)), []);
  for (const reaped of [-1, 1.5]) assert.deepEqual(problems(sampleDraft('computer.process_exited', patched('computer.process_exited', { reaped }))), ['data.reaped'], String(reaped));
});

test('[I-11] computer.session_ended 的原因取 06 第 2.2 节的七种（含重启恢复补的 service_restart）；别的不合格', () => {
  for (const reason of ['agent', 'idle', 'user_closed', 'crashed', 'stopped', 'lease_lost', 'service_restart']) {
    assert.deepEqual(problems(sampleDraft('computer.session_ended', patched('computer.session_ended', { reason }))), [], reason);
  }
  assert.deepEqual(problems(sampleDraft('computer.session_ended', patched('computer.session_ended', { reason: 'timeout' }))), ['data.reason']);
});

test('[I-23] computer.keyframe：五种 phase 都合格；observe 的关键帧必须带大块内容引用', () => {
  for (const phase of ['before', 'after', 'observe', 'takeover_start', 'takeover_end']) {
    assert.deepEqual(problems(sampleDraft('computer.keyframe', patched('computer.keyframe', { phase }))), [], phase);
  }
  const { blobs: _unused, ...withoutBlobs } = SAMPLES['computer.keyframe'];
  assert.deepEqual(problems(draftOf('computer.keyframe', SAMPLES['computer.keyframe'].data, withoutBlobs)), ['blobs']);
});

test('[I-13] computer.actions_voided：接管、你动了键鼠、停止三种原因；纪元与作废的调用数照实记录', () => {
  for (const reason of ['takeover', 'user_input', 'stop']) {
    assert.deepEqual(problems(sampleDraft('computer.actions_voided', patched('computer.actions_voided', { reason }))), [], reason);
  }
  assert.deepEqual(problems(sampleDraft('computer.actions_voided', patched('computer.actions_voided', { lowLevelDiscarded: -1 }))), ['data.lowLevelDiscarded']);
});

test('[I-11] 后台进程：process_started 的 pid 列进 volatile、process_exited 的退出码与信号可以为 null；原因四种', () => {
  const started = coreEventCatalog.get('computer.process_started');
  assert.deepEqual(started?.volatile === undefined ? [] : [...started.volatile], ['pid']);
  for (const reason of ['exited', 'stopped', 'assignment_ended', 'service_restart']) {
    assert.deepEqual(problems(sampleDraft('computer.process_exited', patched('computer.process_exited', { reason, exitCode: 0, signal: null }))), [], reason);
  }
  const { output: _output, ...noOutput } = SAMPLES['computer.process_exited'].data;
  assert.deepEqual(problems(draftOf('computer.process_exited', { ...noOutput, exitCode: 1, signal: null, reason: 'exited' })), []);
});

test('[CR-11] browser.*：取值或必填字段不对，报出字段路径', () => {
  assert.deepEqual(problems(sampleDraft('browser.page_loaded', patched('browser.page_loaded', { byUser: 'yes' }))), ['data.byUser']);
  assert.deepEqual(problems(sampleDraft('browser.page_loaded', omitted('browser.page_loaded', 'tabId'))), ['data.tabId']);
  assert.deepEqual(problems(sampleDraft('browser.request_blocked', patched('browser.request_blocked', { reason: 'whim' }))), ['data.reason']);
  assert.deepEqual(problems(sampleDraft('browser.request_blocked', omitted('browser.request_blocked', 'held'))), ['data.held']);
  assert.deepEqual(problems(sampleDraft('browser.request_blocked', patched('browser.request_blocked', { download: { mime: 'text/plain' } }))), ['data.download.filename']);
  assert.deepEqual(problems(sampleDraft('browser.request_resolved', patched('browser.request_resolved', { outcome: 'maybe' }))), ['data.outcome']);
  assert.deepEqual(problems(sampleDraft('browser.download_completed', patched('browser.download_completed', { sha256: 'short' }))), ['data.sha256']);
});

test('[CR-11] browser.request_blocked：六种拦截原因（含 product_address）都合格；request_resolved 的三种结果都合格', () => {
  for (const reason of ['not_listed', 'download', 'undeclared_submit', 'scheme', 'popup', 'product_address']) {
    assert.deepEqual(problems(sampleDraft('browser.request_blocked', patched('browser.request_blocked', { reason }))), [], reason);
  }
  for (const outcome of ['allowed', 'denied', 'abandoned']) {
    assert.deepEqual(problems(sampleDraft('browser.request_resolved', patched('browser.request_resolved', { outcome }))), [], outcome);
  }
});

test('[I-12] desktop.lease_*：三种租约事件必带 scope.agentId；缺了报 scope.agentId', () => {
  for (const type of ['desktop.lease_requested', 'desktop.lease_granted', 'desktop.lease_released'] as const) {
    assert.deepEqual(problems(draftOf(type, SAMPLES[type].data, {})), ['scope.agentId'], type);
  }
});

test('[I-12] desktop.lease_*：必填字段与取值不对，报出字段路径', () => {
  assert.deepEqual(problems(sampleDraft('desktop.lease_requested', omitted('desktop.lease_requested', 'toolCallId'))), ['data.toolCallId']);
  assert.deepEqual(problems(sampleDraft('desktop.lease_requested', patched('desktop.lease_requested', { leaseId: 'lease-1' }))), ['data.leaseId']);
  assert.deepEqual(problems(sampleDraft('desktop.lease_granted', patched('desktop.lease_granted', { waitedMs: -1 }))), ['data.waitedMs']);
  assert.deepEqual(problems(sampleDraft('desktop.lease_granted', omitted('desktop.lease_granted', 'computerSessionId'))), ['data.computerSessionId']);
  assert.deepEqual(problems(sampleDraft('desktop.lease_released', patched('desktop.lease_released', { reason: 'bored' }))), ['data.reason']);
});

test('[I-12] 租约释放的八种原因（06 第 6.4 节 LeaseReleaseReason）都合格；heldMs 可以不写', () => {
  for (const reason of ['done', 'idle', 'yield', 'stopped', 'cancelled', 'assignment_ended', 'error', 'service_restart']) {
    assert.deepEqual(problems(sampleDraft('desktop.lease_released', patched('desktop.lease_released', { reason }))), [], reason);
  }
  assert.deepEqual(problems(sampleDraft('desktop.lease_released', omitted('desktop.lease_released', 'heldMs'))), []);
});

test('[I-24] desktop.permission_*、app_blocked、user_input_detected：取值与必填字段', () => {
  assert.deepEqual(problems(sampleDraft('desktop.permission_missing', patched('desktop.permission_missing', { permission: 'camera' }))), ['data.permission']);
  assert.deepEqual(problems(sampleDraft('desktop.permission_missing', patched('desktop.permission_missing', { detectedBy: 'guess' }))), ['data.detectedBy']);
  assert.deepEqual(problems(sampleDraft('desktop.permission_missing', omitted('desktop.permission_missing', 'howToFix'))), ['data.howToFix']);
  assert.deepEqual(problems(sampleDraft('desktop.permission_restored', patched('desktop.permission_restored', { permission: 'camera' }))), ['data.permission']);
  assert.deepEqual(problems(sampleDraft('desktop.app_blocked', patched('desktop.app_blocked', { app: { id: '', name: 'Notes' } }))), ['data.app.id']);
  assert.deepEqual(problems(sampleDraft('desktop.app_blocked', patched('desktop.app_blocked', { reason: 'rude' }))), ['data.reason']);
  assert.deepEqual(problems(sampleDraft('desktop.user_input_detected', patched('desktop.user_input_detected', { kind: 'voice' }))), ['data.kind']);
});

test('[I-24] desktop.permission_missing：四种权限都合格；可带 scope.agentId 也可以不带；app_blocked 必带 scope.agentId', () => {
  for (const permission of ['accessibility', 'screen_recording', 'post_events', 'input_monitoring']) {
    assert.deepEqual(problems(sampleDraft('desktop.permission_missing', patched('desktop.permission_missing', { permission }))), [], permission);
  }
  const base = SAMPLES['desktop.permission_missing'];
  assert.deepEqual(problems(draftOf('desktop.permission_missing', base.data, { scope: { agentId: AGT }, corr: TCL })), []);
  assert.deepEqual(problems(draftOf('desktop.permission_missing', base.data, {})), []);
  assert.deepEqual(problems(draftOf('desktop.app_blocked', SAMPLES['desktop.app_blocked'].data, {})), ['scope.agentId']);
});

test('[CR-11] helper.*：取值与必填字段不对，报出字段路径', () => {
  assert.deepEqual(problems(sampleDraft('helper.connected', patched('helper.connected', { transport: 'carrier_pigeon' }))), ['data.transport']);
  assert.deepEqual(problems(sampleDraft('helper.connected', patched('helper.connected', { route: 'C' }))), ['data.route']);
  assert.deepEqual(problems(sampleDraft('helper.connected', patched('helper.connected', { commands: ['sys.hello', 'sys.explode'] }))), ['data.commands[1]']);
  assert.deepEqual(problems(sampleDraft('helper.connected', omitted('helper.connected', 'capabilities'))), ['data.capabilities']);
  assert.deepEqual(problems(sampleDraft('helper.connected', patched('helper.connected', { capabilities: { ...CAPABILITIES, appAuthorization: 'maybe' } }))), ['data.capabilities.appAuthorization']);
  assert.deepEqual(problems(sampleDraft('helper.disconnected', patched('helper.disconnected', { reason: 'sulk' }))), ['data.reason']);
  assert.deepEqual(problems(sampleDraft('helper.disconnected', omitted('helper.disconnected', 'willRestart'))), ['data.willRestart']);
  assert.deepEqual(problems(sampleDraft('helper.auth_rejected', patched('helper.auth_rejected', { stage: 'vibes' }))), ['data.stage']);
});

test('[I-24] helper.connected：listenPort 列进 volatile 且可以不写（传输为 stdio 时没有）；三种传输都合格；断开的五种原因都合格', () => {
  const connected = coreEventCatalog.get('helper.connected');
  assert.deepEqual(connected?.volatile === undefined ? [] : [...connected.volatile], ['listenPort']);
  for (const transport of ['stdio', 'loopback', 'remote']) {
    assert.deepEqual(problems(sampleDraft('helper.connected', { ...omitted('helper.connected', 'listenPort'), transport })), [], transport);
  }
  for (const reason of ['exit', 'crash', 'protocol_error', 'timeout', 'service_stopping']) {
    assert.deepEqual(problems(sampleDraft('helper.disconnected', patched('helper.disconnected', { reason }))), [], reason);
  }
  assert.deepEqual(problems(sampleDraft('helper.auth_rejected', patched('helper.auth_rejected', { transport: 'remote', stage: 'peer_closed' }))), []);
});

test('[1-6] sandbox.denied：detectedBy 三档（os_report、exit_status、proxy）都合格，别的不合格', () => {
  for (const detectedBy of ['os_report', 'exit_status', 'proxy']) {
    assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { detectedBy }))), [], detectedBy);
  }
  for (const detectedBy of ['guess', 'log', '', 'PROXY']) {
    assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { detectedBy }))), ['data.detectedBy'], detectedBy);
  }
  assert.deepEqual(problems(sampleDraft('sandbox.denied', omitted('sandbox.denied', 'detectedBy'))), ['data.detectedBy']);
});

test('[1-6] sandbox.denied：resolved 带与不带都合格（06b 第 12 节 Z-184）；runId 可以不写；op 四种', () => {
  assert.deepEqual(problems(sampleDraft('sandbox.denied')), []);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', omitted('sandbox.denied', 'resolved'))), []);
  const { runId: _runId, resolved: _resolved, ...bare } = SAMPLES['sandbox.denied'].data;
  assert.deepEqual(problems(sampleDraft('sandbox.denied', { ...bare, op: 'write', target: '/outside/file.txt', detectedBy: 'os_report', held: false })), []);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { resolved: 80 }))), ['data.resolved']);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { late: true }))), []);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { late: 'yes' }))), ['data.late']);
  for (const op of ['read', 'write', 'net', 'exec']) assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { op }))), [], op);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { op: 'delete' }))), ['data.op']);
});

test('[1-6] sandbox.denied：subject 四种写法都合格；种类不认识、缺必填字段不合格；插件、MCP 服务器没有 Agent，不设必填关联（01 Z-271）', () => {
  const subjects = [
    { kind: 'tool_call', toolCallId: TCL, agentId: AGT },
    { kind: 'fs_worker', agentId: AGT },
    { kind: 'fs_worker', agentId: AGT, toolCallId: TCL },
    { kind: 'plugin', pluginId: 'builtin.exec' },
    { kind: 'mcp_server', serverId: MCP },
  ];
  for (const subject of subjects) assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { subject }))), [], subject.kind);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { subject: { kind: 'robot' } }))), ['data.subject.kind']);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { subject: { kind: 'tool_call', agentId: AGT } }))), ['data.subject.toolCallId']);
  assert.deepEqual(problems(sampleDraft('sandbox.denied', patched('sandbox.denied', { target: '' }))), ['data.target']);
  assert.deepEqual(problems(draftOf('sandbox.denied', patched('sandbox.denied', { subject: { kind: 'mcp_server', serverId: MCP } }), {})), []);
});

test('[1-6] sandbox.denial_resolved、sandbox.scratch_cleared：取值与必填字段', () => {
  for (const outcome of ['allowed', 'denied', 'abandoned']) {
    assert.deepEqual(problems(sampleDraft('sandbox.denial_resolved', patched('sandbox.denial_resolved', { outcome }))), [], outcome);
  }
  assert.deepEqual(problems(sampleDraft('sandbox.denial_resolved', patched('sandbox.denial_resolved', { outcome: 'maybe' }))), ['data.outcome']);
  assert.deepEqual(problems(sampleDraft('sandbox.denial_resolved', patched('sandbox.denial_resolved', { denialId: 'd1' }))), ['data.denialId']);
  assert.deepEqual(problems(sampleDraft('sandbox.scratch_cleared', patched('sandbox.scratch_cleared', { bytes: -1 }))), ['data.bytes']);
});

test('[I-11] 必填关联：数据里带 agentId 的开始类事件，去掉 scope.agentId 报 scope.agentId；其余类型没有必填关联', () => {
  for (const type of ['computer.session_started', 'computer.process_started', 'desktop.lease_requested', 'desktop.lease_granted', 'desktop.lease_released', 'desktop.app_blocked'] as const) {
    assert.deepEqual(problems(draftOf(type, SAMPLES[type].data, { corr: TCL })), ['scope.agentId'], type);
  }
  for (const type of ['computer.session_ended', 'browser.page_loaded', 'helper.connected', 'sandbox.scratch_cleared'] as const) {
    assert.deepEqual(problems(draftOf(type, SAMPLES[type].data, {})), [], type);
  }
});
