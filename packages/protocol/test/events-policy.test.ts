// policy, approval, grant Events in three areas (01 Section 3.7; 05 Section 4.1, 6.1, 8.1, 12.2, 13.2, 15): Each complete and one complete and qualified example, at least one unsatisfactory example.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  POLICY_EVENTS, approvalRequestedData, approvalResolvedData, coreEventCatalog,
  type ApprovalRequest, type ApprovalRequestedData, type ApprovalResolvedData, type BlobRef, type ClassifiedAction, type EventDraft,
  type EventType, type Grant, type GrantCreatedData, type PermissionCeiling, type PolicyDecidedData, type PolicyEventData,
} from '../src/index.js';

const AGENT = 'agt_01J0000000000000000000000A';
const ROOT = 'tsk_01J0000000000000000000000A';
const ASSIGNMENT = 'asg_01J0000000000000000000000A';
const CALL = 'tcl_01J0000000000000000000000A';
const APPROVAL = 'apr_01J0000000000000000000000A';
const GRANT = 'grt_01J0000000000000000000000A';
const LEASE = 'lse_01J0000000000000000000000A';
const SERVER = 'mcp_01J0000000000000000000000A';
const DEVICE = 'dev_01J0000000000000000000000A';

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

const ARGS_HASH = sha256('{"content":"x","path":"/x/Desktop/r.md"}');

const OUTSIDE: ClassifiedAction = {
  category: 'fs_outside', target: { kind: 'path', path: '/x/Desktop/r.md', op: 'write' }, recognizedBy: 'fact',
  evidence: ['/x/Desktop/r.md 在工作文件夹外'],
};

const DECIDED: PolicyDecidedData = {
  toolCallId: CALL, category: 'fs_outside', decision: 'ask', rule: 'C-40.1', mode: 'workspace_auto', stage: 'pre', subject: 'tool_call',
  actions: [OUTSIDE], globalMode: 'workspace_auto', approvalId: APPROVAL, rulesVersion: '1',
};

const REQUEST: ApprovalRequest = {
  approvalId: APPROVAL, kind: 'action', agentId: AGENT, rootTaskId: ROOT, toolCallId: CALL,
  call: { tool: 'fs_write', argsHash: ARGS_HASH, assignmentId: ASSIGNMENT },
  subject: { kind: 'tool_call', stage: 'pre' },
  action: {
    summary: '写文件：/x/Desktop/r.md', category: 'fs_outside', target: OUTSIDE.target, items: [OUTSIDE],
    facts: [{ label: '真实路径', value: '/x/Desktop/r.md', recognizedBy: 'fact' }],
  },
  consequence: { text: '会在工作文件夹外新建或改动这个文件；本产品不做文件回滚', reversible: 'no' },
  reason: { modelText: '把报告放到桌面上方便查看' }, rule: 'C-40.1',
  options: {
    answers: ['approve', 'deny'], scopes: ['once', 'task', 'always'],
    objects: [{
      default: { kind: 'path', category: 'fs_outside', root: '/x/Desktop/r.md', subtree: false, ops: ['write'] },
      wider: { kind: 'path', category: 'fs_outside', root: '/x/Desktop', subtree: true, ops: ['write'] },
    }],
  },
  route: 'user', group: `${ROOT} fs_outside /x/Desktop/r.md`,
};

const RESOLVED: ApprovalResolvedData = {
  approvalId: APPROVAL, decision: 'approved', scope: 'task', by: 'user',
  answer: { kind: 'approve', scope: 'task', note: '只这一份' }, grantIds: [GRANT],
};

const GRANTED: Grant = {
  grantId: GRANT, kind: 'action', scope: 'task', rootTaskId: ROOT,
  matcher: { kind: 'path', category: 'fs_outside', root: '/x/Desktop', subtree: true, ops: ['write'] },
  appliesTo: 'team', origin: { kind: 'approval', approvalId: APPROVAL },
};

const FULL: PermissionCeiling = { maxMode: 'full_access', layers: ['fs', 'browser', 'desktop'], apps: 'any', mcpServers: 'any' };
const CLIPPED: PermissionCeiling = { maxMode: 'workspace_auto', layers: ['fs'], apps: [], mcpServers: [SERVER] };

interface Sample { type: keyof PolicyEventData & EventType; data: unknown; corr?: string; blobs?: BlobRef[] }

const SAMPLES: readonly Sample[] = [
  { type: 'policy.decided', data: DECIDED, corr: CALL },
  { type: 'policy.mode_changed', data: { from: 'workspace_auto', to: 'full_access' } },
  { type: 'policy.ceiling_applied', data: { agentId: AGENT, requested: FULL, effective: CLIPPED, rootTaskId: ROOT, clipped: ['maxMode', 'layers', 'mcpServers'] } },
  {
    type: 'policy.settings_changed',
    data: { changes: { timeouts: { reviewerMs: 60000 }, reviewer: { enabled: false }, readOnlyPluginTools: [{ providerId: 'com.example.crm', tool: 'lookup' }] } },
  },
  { type: 'approval.requested', data: REQUEST, corr: CALL },
  { type: 'approval.resolved', data: RESOLVED, corr: CALL },
  { type: 'approval.escalated', data: { approvalId: APPROVAL, reason: 'repeated_blocks' }, corr: CALL },
  { type: 'grant.created', data: GRANTED, corr: APPROVAL },
  { type: 'grant.revoked', data: { grantId: GRANT, reason: 'task_ended' } },
];

type Drop = 'corr' | 'blobs';

function draft(sample: Sample, over: Partial<EventDraft> = {}, drop: readonly Drop[] = []): EventDraft {
  const corr = drop.includes('corr') ? undefined : sample.corr;
  const blobs = drop.includes('blobs') ? undefined : sample.blobs;
  return {
    type: sample.type, provenance: 'observed', actor: { kind: 'user', deviceId: DEVICE },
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
  const result = coreEventCatalog.checkDraft(draft({ ...sampleOf(type), data }, over, drop), 'policy');
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

test('[CR-11] policy、approval、grant：9 种都已登记，归 05，产生者 policy，observed，都等落盘', () => {
  assert.deepEqual(POLICY_EVENTS.map((spec) => spec.type), SAMPLES.map((sample) => sample.type).sort());
  for (const spec of POLICY_EVENTS) {
    assert.equal(spec.owner, '05', spec.type);
    assert.deepEqual(spec.producers, ['policy'], spec.type);
    assert.deepEqual(spec.provenance, ['observed'], spec.type);
    assert.equal(spec.durable, true, spec.type);
  }
});

// It means the whole match. It's not a single reading.spec.modelText (check:modeltext).
test('[CR-11] [CR-12] approval.requested、approval.resolved 的说明：模型文字只有 reason、reviewer.rationale', () => {
  assert.deepEqual(coreEventCatalog.get('approval.requested'), {
    type: 'approval.requested', v: 1, owner: '05', producers: ['policy'], provenance: ['observed'], scope: [], corr: 'required',
    payload: approvalRequestedData, modelText: ['reason'], blobs: 'optional', durable: true,
  });
  assert.deepEqual(coreEventCatalog.get('approval.resolved'), {
    type: 'approval.resolved', v: 1, owner: '05', producers: ['policy'], provenance: ['observed'], scope: [], corr: 'required',
    payload: approvalResolvedData, modelText: ['reviewer.rationale'], blobs: 'optional', durable: true,
  });
});

test('[I-02] 每种类型的完整样例都合乎目录', () => {
  for (const sample of SAMPLES) {
    const ok = draft(sample);
    assert.deepEqual(coreEventCatalog.checkDraft(ok, 'policy'), { ok: true, value: ok }, sample.type);
  }
});

test('[I-08] policy.decided：判定只取四种，规则代码照 05 第 4.1 节，stage、subject 取值不对报错', () => {
  assert.deepEqual(check('policy.decided', { ...DECIDED, decision: 'approve' }), ['data.decision']);
  assert.deepEqual(check('policy.decided', { ...DECIDED, rule: 'C-40.7' }), ['data.rule']);
  for (const rule of ['allow.net_all', 'design.sandbox_escape', 'design.local_address']) assert.deepEqual(check('policy.decided', { ...DECIDED, rule }), [], rule);
  for (const rule of ['design.sensitive_read', 'design.process_kill']) assert.deepEqual(check('policy.decided', { ...DECIDED, rule }), ['data.rule'], rule);
  assert.deepEqual(check('policy.decided', { ...DECIDED, rule: 'budget' }), ['data']);   // The verdict is not.budget
  assert.deepEqual(check('policy.decided', { ...DECIDED, stage: 'post' }), ['data.stage']);
  assert.deepEqual(check('policy.decided', { ...DECIDED, subject: 'site' }), ['data.subject']);
  const { rulesVersion: _version, ...noVersion } = DECIDED;
  assert.deepEqual(check('policy.decided', noVersion), ['data.rulesVersion']);
  assert.deepEqual(check('policy.decided', { ...DECIDED, actions: [{ ...OUTSIDE, recognizedBy: 'guess' }] }), ['data.actions[0].recognizedBy']);
  assert.deepEqual(check('policy.decided', { ...DECIDED, actions: [{ ...OUTSIDE, target: { kind: 'path', path: '/x', op: 'append' } }] }), ['data.actions[0].target.op']);
});

test('[I-08] policy.decided：不是工具调用的判定（首次连接）不带 toolCallId、关联号也可以不带', () => {
  const { toolCallId: _call, approvalId: _approval, ...mcp } = DECIDED;
  const connect = {
    ...mcp, category: 'mcp_connect', subject: 'mcp_connect', decision: 'allow', rule: 'allow.full_access',
    actions: [{ category: 'mcp_connect', target: { kind: 'mcp', serverId: SERVER }, recognizedBy: 'fact', evidence: [] }],
  };
  assert.deepEqual(check('policy.decided', connect, {}, ['corr']), []);
});

test('[I-09] policy.decided：付款、抹盘的判定写得出 handover、deny，类别和判定都能被离线检查读到', () => {
  const payment = { ...DECIDED, category: 'payment', decision: 'handover', rule: 'C-41.payment', approvalId: APPROVAL, actions: [] };
  assert.deepEqual(check('policy.decided', payment), []);
  const wipe = { ...DECIDED, category: 'catastrophic', decision: 'deny', rule: 'C-41.catastrophic', mode: 'full_access', globalMode: 'full_access', actions: [] };
  assert.deepEqual(check('policy.decided', wipe), []);
  assert.deepEqual(check('policy.decided', { ...payment, category: 'pay' }), ['data.category']);
});

test('[I-10] policy.decided 必填 agentId、rootTaskId：去掉一个就报 scope 上', () => {
  assert.deepEqual(check('policy.decided', DECIDED, { scope: { rootTaskId: ROOT } }), ['scope.agentId']);
  assert.deepEqual(check('policy.decided', DECIDED, { scope: { agentId: AGENT } }), ['scope.rootTaskId']);
  assert.deepEqual(check('policy.ceiling_applied', sampleOf('policy.ceiling_applied').data, { scope: { agentId: AGENT } }), ['scope.rootTaskId']);
});

test('[I-02] policy.mode_changed、ceiling_applied、settings_changed：取值不对各报在对应字段', () => {
  assert.deepEqual(check('policy.mode_changed', { from: 'workspace_auto', to: 'all' }), ['data.to']);
  assert.deepEqual(check('policy.mode_changed', { from: 'full_access', to: 'read_only', confirmation: 'owner_channel' }), ['data.confirmation']);
  assert.deepEqual(check('policy.mode_changed', { from: 'workspace_auto', to: 'full_access', approvedPending: [APPROVAL] }), ['data.approvedPending']);
  const descriptionHash = sha256('查客户');
  assert.deepEqual(check('policy.settings_changed', { changes: { readOnlyPluginTools: [{ providerId: 'com.example.crm', tool: 'lookup', descriptionHash }] } }), ['data.changes.readOnlyPluginTools[0].descriptionHash']);
  assert.deepEqual(check('policy.ceiling_applied', { agentId: AGENT, requested: FULL, effective: CLIPPED, rootTaskId: ROOT, clipped: ['budget'] }), ['data.clipped[0]']);
  assert.deepEqual(check('policy.settings_changed', { changes: {} }), []);
  assert.deepEqual(check('policy.settings_changed', { changes: { timeouts: { reviewerMs: 60000, actionMs: 600000 } } }), ['data.changes.timeouts.actionMs']);
  assert.deepEqual(check('policy.settings_changed', { changes: { timeouts: { reviewerMs: 60000, handoverMs: 1800000 } } }), ['data.changes.timeouts.handoverMs']);
  assert.deepEqual(check('policy.settings_changed', { changes: { pauseOnUserInput: 'yes' } }), ['data.changes.pauseOnUserInput']);
  assert.deepEqual(check('policy.settings_changed', { changes: { reviewer: {} } }), ['data.changes.reviewer.enabled']);
});

test('[I-08] Z-185：approval.requested 有 toolCallId 时必带 call，没有 toolCallId 时不带 call', () => {
  const { call: _call, ...noCall } = REQUEST;
  assert.deepEqual(check('approval.requested', noCall), ['data']);
  const { toolCallId: _toolCallId, ...noToolCall } = REQUEST;
  assert.deepEqual(check('approval.requested', { ...noToolCall, subject: { kind: 'mcp_connect', serverId: SERVER, configHash: ARGS_HASH } }, { corr: APPROVAL }), ['data']);
  const { call: _c, toolCallId: _t, agentId: _a, reason: _r, ...base } = REQUEST;
  const budget: ApprovalRequestedData = {
    ...base, kind: 'budget', subject: { kind: 'budget' }, rule: 'budget',
    action: { summary: '预算到上限', category: 'internal', target: { kind: 'none' }, items: [], facts: [{ label: '上限', value: '5.00 USD', recognizedBy: 'fact' }] },
    options: { answers: ['raise_budget', 'keep_paused'], scopes: [], objects: [] },
  };
  assert.deepEqual(check('approval.requested', budget, { corr: APPROVAL }), []);
  assert.deepEqual(check('approval.requested', { ...REQUEST, call: { tool: 'fs_write', argsHash: 'ABC' } }), ['data.call.argsHash']);
});

test('[I-02] approval.requested：种类、对象、回答选项取值不对各报在对应字段；没有期限（C-97、Z-313）；关联号必填', () => {
  assert.deepEqual(check('approval.requested', { ...REQUEST, kind: 'question' }), ['data.kind']);
  assert.deepEqual(check('approval.requested', { ...REQUEST, route: 'phone' }), ['data.route']);
  for (const deadline of [600000, null]) assert.deepEqual(check('approval.requested', { ...REQUEST, deadline }), ['data.deadline'], String(deadline));
  assert.deepEqual(check('approval.requested', { ...REQUEST, reason: '把报告放到桌面' }), ['data.reason']);
  assert.deepEqual(check('approval.requested', { ...REQUEST, options: { ...REQUEST.options, answers: ['maybe'] } }), ['data.options.answers[0]']);
  assert.deepEqual(check('approval.requested', { ...REQUEST, consequence: { text: '', reversible: 'sometimes' } }), ['data.consequence.reversible']);
  assert.deepEqual(check('approval.requested', REQUEST, {}, ['corr']), ['corr']);
});

test('[I-08] approval.resolved：决定、发起者取值照 05 第 13.2 节（没有 timeout，C-97）；作废的要带原因，重启补写的原因是 service_restart；回答的种类不认识报错', () => {
  assert.deepEqual(check('approval.resolved', { ...RESOLVED, decision: 'expired' }), ['data.decision']);
  assert.deepEqual(check('approval.resolved', { ...RESOLVED, by: 'phone' }), ['data.by']);
  assert.deepEqual(check('approval.resolved', { approvalId: APPROVAL, decision: 'aborted', by: 'system' }), ['data']);
  assert.deepEqual(check('approval.resolved', { approvalId: APPROVAL, decision: 'aborted', by: 'system', abortReason: 'stopped' }), []);
  assert.deepEqual(check('approval.resolved', { approvalId: APPROVAL, decision: 'aborted', by: 'service_restart', abortReason: 'service_restart' }), []);
  assert.deepEqual(check('approval.resolved', { approvalId: APPROVAL, decision: 'denied', by: 'timeout' }), ['data.by']);
  assert.deepEqual(check('approval.resolved', { ...RESOLVED, answer: { kind: 'later' } }), ['data.answer.kind']);
  assert.notDeepEqual(check('approval.resolved', { ...RESOLVED, answer: { kind: 'approve', scope: 'task', appliesTo: 'team' } }), []);
  assert.deepEqual(check('approval.resolved', { ...RESOLVED, abortReason: 'cancelled' }), ['data.abortReason']);
  const reviewed = { approvalId: APPROVAL, decision: 'approved', scope: 'once', by: 'reviewer', reviewer: { id: 'fake', rationale: { modelText: '同一路径' } } };
  assert.deepEqual(check('approval.resolved', reviewed), []);
  assert.deepEqual(check('approval.resolved', { ...reviewed, reviewer: { id: 'fake', rationale: '同一路径' } }), ['data.reviewer.rationale']);
  const failed = { approvalId: APPROVAL, decision: 'denied', by: 'reviewer' };
  for (const reason of ['timeout', 'error']) assert.deepEqual(check('approval.resolved', { ...failed, reviewer: { id: 'fake', failed: reason } }), [], reason);
  assert.deepEqual(check('approval.resolved', { ...failed, reviewer: { id: 'fake', failed: 'crash' } }), ['data.reviewer.failed']);
  assert.deepEqual(check('approval.resolved', RESOLVED, {}, ['corr']), ['corr']);
});

test('[I-02] approval.escalated：原因只有 escalate、repeated_blocks（代审超时、出错按不执行，不再交回）；没有期限（C-97）；关联号必填', () => {
  assert.deepEqual(check('approval.escalated', { approvalId: APPROVAL, reason: 'escalate' }), []);
  for (const reason of ['busy', 'timeout', 'error']) assert.deepEqual(check('approval.escalated', { approvalId: APPROVAL, reason }), ['data.reason'], reason);
  for (const deadline of [1, null]) assert.deepEqual(check('approval.escalated', { approvalId: APPROVAL, reason: 'escalate', deadline }), ['data.deadline'], String(deadline));
  assert.deepEqual(check('approval.escalated', sampleOf('approval.escalated').data, {}, ['corr']), ['corr']);
});

test('[I-02] grant.created：本次任务内与只这一次必带 rootTaskId；只这一次只给桌面软件、绑定租约、只对那个 Agent，其余对整个团队', () => {
  const { rootTaskId: _root, ...noRoot } = GRANTED;
  assert.deepEqual(check('grant.created', noRoot), ['data']);
  assert.deepEqual(check('grant.created', { ...GRANTED, scope: 'once' }), ['data']);
  const app: GrantCreatedData = {
    grantId: GRANT, kind: 'desktop_app', scope: 'once', rootTaskId: ROOT, leaseId: LEASE, strictness: 'outward',
    matcher: { kind: 'app', app: { id: 'com.example.mail', name: 'Mail' }, matchSigner: true }, appliesTo: { agentId: AGENT },
    origin: { kind: 'plan', planId: 'pln_01J0000000000000000000000A', revision: 2 },
  };
  assert.deepEqual(check('grant.created', app), []);
  assert.deepEqual(check('grant.created', { ...app, appliesTo: 'team' }), ['data']);
  assert.deepEqual(check('grant.created', { ...GRANTED, appliesTo: { agentId: AGENT } }), ['data']);
  const always = { ...noRoot, kind: 'site', scope: 'always', appliesTo: 'team', origin: { kind: 'settings' }, matcher: { kind: 'site', rule: { host: 'github.com', subdomains: true, ports: [443] } } };
  assert.deepEqual(check('grant.created', always, {}, ['corr']), []);
  assert.deepEqual(check('grant.created', { ...GRANTED, matcher: { kind: 'mcp', category: 'mcp_read', serverId: SERVER } }), ['data.matcher.category']);
  assert.deepEqual(check('grant.created', { ...GRANTED, matcher: { kind: 'any_site', channel: 'proxy' } }), ['data.matcher.channel']);
  assert.deepEqual(check('grant.created', { ...GRANTED, appliesTo: 'proposer' }), ['data.appliesTo']);
  const escape = { kind: 'path', category: 'sandbox_escape', root: '/x/secret', subtree: true, ops: ['read'] };
  assert.deepEqual(check('grant.created', { ...GRANTED, matcher: escape }), []);
  assert.deepEqual(check('grant.created', { ...GRANTED, matcher: { ...escape, category: 'fs_read_sensitive' } }), ['data.matcher.category']);
});

test('[I-02] grant.revoked：原因只有 user、task_ended、lease_ended、superseded', () => {
  assert.deepEqual(check('grant.revoked', { grantId: GRANT, reason: 'expired' }), ['data.reason']);
  assert.deepEqual(check('grant.revoked', { grantId: 'grt_1', reason: 'user' }), ['data.grantId']);
});
