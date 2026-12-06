// tool, mcp, skill Events in three areas (01 Section 3.6;04 Section 5.7, 8.4, 9, 11): Each complete qualifying sample, at least one unsatisfactory example.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  TOOL_EVENTS, canonicalJson, coreEventCatalog, toolCallRequestedData,
  type BlobRef, type EventDraft, type EventType, type McpServerConfig, type McpToolsListedData, type ToolCallFacts,
  type ToolCallFailedData, type ToolCallFinishedData, type ToolCallRejectedData, type ToolCallRequestedData,
  type ToolEventData,
} from '../src/index.js';

const AGENT = 'agt_01J0000000000000000000000A';
const ROOT = 'tsk_01J0000000000000000000000A';
const ASSIGNMENT = 'asg_01J0000000000000000000000A';
const CALL = 'tcl_01J0000000000000000000000A';
const RETRIED = 'tcl_01J0000000000000000000000B';
const MODEL_CALL = 'mdl_01J0000000000000000000000A';
const APPROVAL = 'apr_01J0000000000000000000000A';
const SESSION = 'cps_01J0000000000000000000000A';
const LEASE = 'lse_01J0000000000000000000000A';
const SERVER = 'mcp_01J0000000000000000000000A';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function blob(text: string, mime = 'application/json'): BlobRef {
  return { hash: sha256(text), size: Buffer.byteLength(text, 'utf8'), mime };
}

const ARGS = { path: 'notes.txt', content: '第一行' };
const canonical = canonicalJson(ARGS);
assert.ok(canonical.ok);
// Section 5.7: Parameters for export after completion are regulated by 01 Section 6.3, taken UTF-8 Bytes SHA-256.
const ARGS_HASH = sha256(canonical.value);

const FACTS: ToolCallFacts = {
  tool: 'fs_write', category: 'fs_write', layer: 'fs', readOnly: false,
  paths: [{ path: '/w/notes.txt', access: 'write' }], destructive: false, summary: '写文件：notes.txt',
};

const REQUESTED: ToolCallRequestedData = {
  toolCallId: CALL, agentId: AGENT, modelCallId: MODEL_CALL, tool: 'fs_write', category: 'fs_write', args: ARGS,
  summary: '写文件：notes.txt', batchIndex: 0, batchSize: 1, providerId: 'fs', layer: 'fs', readOnly: false,
  providerTrust: 'builtin', facts: FACTS, argsHash: ARGS_HASH,
};

const RESULT = blob('{"ok":true}');
const FINISHED: ToolCallFinishedData = {
  toolCallId: CALL, ok: true, exitCode: 0, result: RESULT,
  effects: [{ op: 'create', path: '/w/notes.txt', sha256: sha256('第一行'), size: 9 }], effectsComplete: true,
  netHosts: [], durationMs: 12,
};

const FAILED: ToolCallFailedData = {
  toolCallId: CALL, error: { kind: 'policy_held', message: '派发前复核被拒' }, approvalId: APPROVAL, started: true,
  outcome: 'not_done', effects: [], effectsComplete: true,
};

const REJECTED: ToolCallRejectedData = { toolCallId: CALL, by: 'handover', approvalId: APPROVAL, handover: 'user_done' };

const MCP_CONFIG: McpServerConfig = {
  serverId: SERVER, name: 'issues',
  transport: { kind: 'stdio', command: 'npx', args: ['issues-server'], cwd: 'workspace', env: { LEVEL: 'info', TOKEN: { secretSlot: `mcp:${SERVER}` } } },
  readOnlyTools: [{ tool: 'search' }], enabledFor: 'all',
  configHash: sha256('{"transport":{}}'),
};

const DESCRIPTIONS = blob('{"search":"搜索问题"}');
const TOOLS_LISTED: McpToolsListedData = {
  serverId: SERVER, descriptions: DESCRIPTIONS, added: ['search'], removed: [],
  tools: [{ name: 'search', exposedAs: 'mcp__issues__search', readOnlyHint: true, readOnly: true }],
};

interface Sample { type: keyof ToolEventData & EventType; data: unknown; corr?: string; blobs?: BlobRef[] }

// A complete sample of each type.
const SAMPLES: readonly Sample[] = [
  { type: 'tool.call_requested', data: REQUESTED, corr: CALL },
  { type: 'tool.call_started', data: { toolCallId: CALL, computerSessionId: SESSION, summary: '写文件：notes.txt', leaseId: LEASE, sandbox: 'enforce' }, corr: CALL },
  { type: 'tool.output_delta', data: { toolCallId: CALL, stream: 'stdout', offset: 0, text: 'ok\n' }, corr: CALL },
  { type: 'tool.call_finished', data: FINISHED, corr: CALL, blobs: [RESULT] },
  { type: 'tool.call_failed', data: FAILED, corr: CALL },
  { type: 'tool.call_rejected', data: REJECTED, corr: CALL },
  { type: 'tool.call_interrupted', data: { toolCallId: CALL, outcome: 'unknown' }, corr: CALL },
  { type: 'mcp.server_configured', data: MCP_CONFIG },
  { type: 'mcp.server_removed', data: { serverId: SERVER } },
  { type: 'mcp.server_connected', data: { serverId: SERVER, transport: 'stdio', protocolVersion: '2026-07-28', era: 'modern', serverInfo: { name: 'issues', version: '1.2.0' } } },
  { type: 'mcp.server_disconnected', data: { serverId: SERVER, reason: 'crashed', exitCode: 1, message: '进程退出', disabled: true } },
  { type: 'mcp.tools_listed', data: TOOLS_LISTED, blobs: [DESCRIPTIONS] },
  { type: 'skill.installed', data: { skillId: 'pdf-tools', source: 'installed' } },
  { type: 'skill.removed', data: { skillId: 'pdf-tools', source: 'installed' } },
  { type: 'skill.used', data: { agentId: AGENT, skillId: 'pdf-tools', modelCallId: MODEL_CALL, via: 'use_skill' } },
];

type Drop = 'corr' | 'blobs';

function draft(sample: Sample, over: Partial<EventDraft> = {}, drop: readonly Drop[] = []): EventDraft {
  const corr = drop.includes('corr') ? undefined : sample.corr;
  const blobs = drop.includes('blobs') ? undefined : sample.blobs;
  return {
    type: sample.type, provenance: 'observed', actor: { kind: 'agent', agentId: AGENT },
    scope: { rootTaskId: ROOT, agentId: AGENT, assignmentId: ASSIGNMENT }, data: sample.data,
    ...(corr === undefined ? {} : { corr }), ...(blobs === undefined ? {} : { blobs }), ...over,
  };
}

function sampleOf(type: Sample['type']): Sample {
  const found = SAMPLES.find((sample) => sample.type === type);
  assert.ok(found, type);
  return found;
}

function check(type: Sample['type'], data: unknown, over: Partial<EventDraft> = {}, drop: readonly Drop[] = []): string[] {
  const spec = coreEventCatalog.get(type);
  assert.ok(spec, type);
  const result = coreEventCatalog.checkDraft(draft({ ...sampleOf(type), data }, over, drop), spec.producers[0] ?? '');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

test('[CR-11] tool、mcp、skill：15 种都已登记，归 04，产生者照 01 第 3.6 节，只有 tool.output_delta 不等落盘', () => {
  const byType = new Map(TOOL_EVENTS.map((spec) => [spec.type, spec]));
  assert.deepEqual([...byType.keys()].sort(), SAMPLES.map((sample) => sample.type).sort());
  for (const spec of TOOL_EVENTS) {
    assert.equal(spec.owner, '04', spec.type);
    assert.deepEqual(spec.provenance, ['observed'], spec.type);
    const producer = spec.type.startsWith('mcp.') ? 'mcp' : spec.type === 'skill.installed' || spec.type === 'skill.removed' ? 'skills' : 'runtime';
    assert.deepEqual(spec.producers, [producer], spec.type);
    assert.equal(spec.durable, spec.type !== 'tool.output_delta', spec.type);
  }
});

// It means the whole match. It's not a single reading.spec.modelText (check:modeltext).
test('[CR-11] [CR-12] tool.call_requested 的说明：一次调用的事件用 toolCallId 作关联号，参数可存成大块内容，没有模型文字字段', () => {
  assert.deepEqual(coreEventCatalog.get('tool.call_requested'), {
    type: 'tool.call_requested', v: 1, owner: '04', producers: ['runtime'], provenance: ['observed'], scope: [], corr: 'required',
    payload: toolCallRequestedData, modelText: [], blobs: 'optional', durable: true,
  });
  assert.deepEqual(coreEventCatalog.get('tool.call_finished')?.volatile, ['durationMs']);
});

test('[I-02] 每种类型的完整样例都合乎目录', () => {
  for (const sample of SAMPLES) {
    const spec = coreEventCatalog.get(sample.type);
    assert.ok(spec, sample.type);
    const ok = draft(sample);
    assert.deepEqual(coreEventCatalog.checkDraft(ok, spec.producers[0] ?? ''), { ok: true, value: ok }, sample.type);
  }
});

test('[I-02] 可选字段不写也合格：调用请求不带 layer、retryOf，失败不带 approvalId 等', () => {
  const { layer: _layer, ...noLayer } = REQUESTED;
  assert.deepEqual(check('tool.call_requested', { ...noLayer, retryOf: RETRIED, providerTrust: 'third_party' }), []);
  assert.deepEqual(check('tool.call_started', { toolCallId: CALL, summary: '运行命令：npm test' }), []);
  assert.deepEqual(check('tool.call_failed', { toolCallId: CALL, error: { kind: 'browser_closed', message: '浏览器已关闭' }, started: false }), []);
  assert.deepEqual(check('tool.call_rejected', { toolCallId: CALL, by: 'skipped' }), []);
  assert.deepEqual(check('mcp.server_configured', {
    ...MCP_CONFIG, transport: { kind: 'http', url: 'https://mcp.example.com/', headers: { Authorization: { secretSlot: `mcp:${SERVER}` } } },
    enabledFor: [AGENT],
  }), []);
});

test('[I-02] Z-212、Z-253、Z-258：外接工具没有 sandbox、描述摘要；命令开始带 sandbox 取 enforce 或 none；信任等级 sandboxed 已改名', () => {
  assert.deepEqual(check('mcp.server_configured', { ...MCP_CONFIG, sandbox: { network: { mode: 'none' }, readPaths: [], writePaths: [] } }), ['data.sandbox']);
  assert.deepEqual(check('mcp.server_configured', { ...MCP_CONFIG, readOnlyTools: [{ tool: 'search', descriptionHash: sha256('搜索问题') }] }), ['data.readOnlyTools[0].descriptionHash']);
  const hashed = TOOLS_LISTED.tools.map((tool) => ({ ...tool, descriptionHash: sha256('搜索问题') }));
  assert.deepEqual(check('mcp.tools_listed', { ...TOOLS_LISTED, tools: hashed }), ['data.tools[0].descriptionHash']);
  for (const sandbox of ['enforce', 'none']) assert.deepEqual(check('tool.call_started', { toolCallId: CALL, summary: '运行命令：npm test', sandbox }), [], sandbox);
  assert.deepEqual(check('tool.call_started', { toolCallId: CALL, summary: '运行命令：npm test', sandbox: 'full' }), ['data.sandbox']);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, providerTrust: 'sandboxed' }), ['data.providerTrust']);
});

test('[I-02] Z-305：认不出的工具名照常写请求，providerId、providerTrust 都不写，类别 unknown，事实是空对象；空串和半截事实不合格', () => {
  const { providerId: _provider, providerTrust: _trust, layer: _layer, ...known } = REQUESTED;
  const unknownTool = { ...known, tool: 'fs_wirte', summary: 'fs_wirte', category: 'unknown', readOnly: false, facts: {} };
  assert.deepEqual(check('tool.call_requested', unknownTool), []);
  assert.deepEqual(check('tool.call_requested', { ...unknownTool, providerId: '' }), ['data.providerId']);
  assert.notDeepEqual(check('tool.call_requested', { ...unknownTool, facts: { tool: 'fs_wirte' } }), []);
});

test('[I-02] Z-306：前台命令的 reaped、leftovers 在 tool.call_finished、tool.call_failed 都可写，可省；数目和进程号不能为负', () => {
  const leftovers = [{ pid: 4250, command: 'node watcher.js' }];
  for (const type of ['tool.call_finished', 'tool.call_failed'] as const) {
    const base = type === 'tool.call_finished' ? FINISHED : { toolCallId: CALL, error: { kind: 'timeout', message: '超时' }, started: true, cause: 'timeout' };
    assert.deepEqual(check(type, { ...base, reaped: 2, leftovers }), [], type);
    assert.deepEqual(check(type, { ...base, reaped: -1 }), ['data.reaped'], type);
    assert.deepEqual(check(type, { ...base, reaped: 1.5 }), ['data.reaped'], type);
    assert.deepEqual(check(type, { ...base, leftovers: [{ pid: -1, command: 'x' }] }), ['data.leftovers[0].pid'], type);
  }
});

test('[I-02] Z-207：argsHash 是 64 位小写十六进制，大写、长度不对都不合格', () => {
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, argsHash: ARGS_HASH.toUpperCase() }), ['data.argsHash']);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, argsHash: ARGS_HASH.slice(1) }), ['data.argsHash']);
  const { argsHash: _hash, ...noHash } = REQUESTED;
  assert.deepEqual(check('tool.call_requested', noHash), ['data.argsHash']);
});

test('[I-02] tool.call_requested：类别不在 05 第 3.3 节、信任等级不对、事实缺 summary、批内序号为负，各报在对应字段', () => {
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, category: 'write_files' }), ['data.category']);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, providerTrust: 'unknown' }), ['data.providerTrust']);
  const { summary: _summary, ...factsNoSummary } = FACTS;
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, facts: factsNoSummary }), ['data.facts.summary']);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, facts: { ...FACTS, paths: [{ path: '/w/a', access: 'append' }] } }), ['data.facts.paths[0].access']);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, batchIndex: -1 }), ['data.batchIndex']);
});

test('[I-08] 一次工具调用的事件都要带关联号（01 第 2.3 节：toolCallId）', () => {
  for (const sample of SAMPLES.filter((s) => s.type.startsWith('tool.'))) {
    assert.deepEqual(check(sample.type, sample.data, {}, ['corr']), ['corr'], sample.type);
  }
});

test('[I-08] tool.call_rejected：by 只取 04 第 5.7 节的八种（没有 timeout，加了重启补写的 interrupted，C-97、Z-318）；交给你本人的要写明做完了没有', () => {
  for (const by of ['policy', 'user', 'takeover', 'stop', 'skipped', 'paused', 'interrupted']) assert.deepEqual(check('tool.call_rejected', { toolCallId: CALL, by }), [], by);
  for (const by of ['cancelled', 'timeout']) assert.deepEqual(check('tool.call_rejected', { toolCallId: CALL, by }), ['data.by'], by);
  assert.deepEqual(check('tool.call_rejected', { toolCallId: CALL, by: 'handover' }), ['data']);
  assert.deepEqual(check('tool.call_rejected', { ...REJECTED, handover: 'later' }), ['data.handover']);
});

test('[I-08] tool.call_failed：policy_held 必带 approvalId、结果为 not_done；started 必填；outcome 取值不对报错', () => {
  const { approvalId: _approval, ...noApproval } = FAILED;
  assert.deepEqual(check('tool.call_failed', noApproval), ['data']);
  assert.deepEqual(check('tool.call_failed', { ...FAILED, outcome: 'partial' }), ['data']);
  const { started: _started, ...noStarted } = FAILED;
  assert.deepEqual(check('tool.call_failed', noStarted), ['data.started']);
  assert.deepEqual(check('tool.call_failed', { ...FAILED, outcome: 'maybe' }), ['data.outcome']);
  assert.deepEqual(check('tool.call_failed', { ...FAILED, cause: 'stopped' }), ['data.cause']);
});

test('[I-02] tool.call_finished：结果必须是大块内容引用，durationMs 必填，文件改动的摘要要是 64 位小写十六进制', () => {
  assert.deepEqual(check('tool.call_finished', FINISHED, {}, ['blobs']), ['blobs']);
  assert.deepEqual(check('tool.call_finished', { ...FINISHED, result: 'ok' }), ['data.result']);
  const { durationMs: _duration, ...noDuration } = FINISHED;
  assert.deepEqual(check('tool.call_finished', noDuration), ['data.durationMs']);
  assert.deepEqual(check('tool.call_finished', { ...FINISHED, effects: [{ op: 'create', path: '/w/a', sha256: 'abc' }] }), ['data.effects[0].sha256']);
});

test('[I-11] tool.call_interrupted 的结果只能是 unknown；tool.output_delta 的流只有 stdout、stderr', () => {
  assert.deepEqual(check('tool.call_interrupted', { toolCallId: CALL, outcome: 'not_done' }), ['data.outcome']);
  assert.deepEqual(check('tool.output_delta', { toolCallId: CALL, stream: 'stdin', offset: 0, text: '' }), ['data.stream']);
  assert.deepEqual(check('tool.output_delta', { toolCallId: CALL, stream: 'stdout', offset: -1, text: '' }), ['data.offset']);
});

test('[I-02] mcp.*：配置摘要、传输种类、断开原因、对外名的写法不对都不合格；工具清单的描述必须是大块内容', () => {
  assert.deepEqual(check('mcp.server_configured', { ...MCP_CONFIG, configHash: 'x' }), ['data.configHash']);
  assert.deepEqual(check('mcp.server_configured', { ...MCP_CONFIG, transport: { kind: 'ws', url: 'wss://x' } }), ['data.transport.kind']);
  assert.deepEqual(check('mcp.server_removed', { serverId: 'srv_1' }), ['data.serverId']);
  assert.deepEqual(check('mcp.server_connected', { serverId: SERVER, transport: 'stdio', protocolVersion: '2025-06-18', era: 'old' }), ['data.era']);
  assert.deepEqual(check('mcp.server_disconnected', { serverId: SERVER, reason: 'killed' }), ['data.reason']);
  const badTool = { ...TOOLS_LISTED.tools[0], exposedAs: 'MCP-issues.search' };
  assert.deepEqual(check('mcp.tools_listed', { ...TOOLS_LISTED, tools: [badTool] }), ['data.tools[0].exposedAs']);
  assert.deepEqual(check('mcp.tools_listed', TOOLS_LISTED, {}, ['blobs']), ['blobs']);
  assert.deepEqual(check('mcp.server_removed', { serverId: SERVER }, { blobs: [RESULT] }), ['blobs']);
});

test('[I-02] skill.*：技能名照 04 第 9 节的规范，via 目前只有 use_skill', () => {
  assert.deepEqual(check('skill.installed', { skillId: 'PDF_Tools', source: 'installed' }), ['data.skillId']);
  assert.deepEqual(check('skill.removed', { skillId: 'pdf--tools', source: 'installed' }), ['data.skillId']);
  assert.deepEqual(check('skill.used', { agentId: AGENT, skillId: 'pdf-tools', modelCallId: MODEL_CALL, via: 'auto' }), ['data.via']);
  assert.deepEqual(check('skill.used', { agentId: AGENT, skillId: 'pdf-tools', via: 'use_skill' }), ['data.modelCallId']);
});

test('[I-19] tool.* 的来源性质只能是 observed，产生者只能是 runtime', () => {
  assert.deepEqual(check('tool.call_started', sampleOf('tool.call_started').data, { provenance: 'model' }), ['provenance']);
  const byMcp = coreEventCatalog.checkDraft(draft(sampleOf('tool.call_started')), 'mcp');
  assert.equal(byMcp.ok, false);
});

test('[I-02] tool.call_requested.declaredEffect：模型在参数里自报的作用单列出来，取值是 DeclaredEffect 的八种，可以不带（05 第 4.1 节，Z-392）', () => {
  const effects: NonNullable<ToolCallRequestedData['declaredEffect']>[] = ['none', 'navigate', 'submit', 'send', 'publish', 'purchase', 'delete', 'upload'];
  for (const declaredEffect of effects) assert.deepEqual(check('tool.call_requested', { ...REQUESTED, declaredEffect }), [], declaredEffect);
  assert.deepEqual(check('tool.call_requested', { ...REQUESTED, declaredEffect: 'click' }), ['data.declaredEffect']);
});
