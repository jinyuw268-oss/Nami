// agent, team, memory, schedule, intervention 23 incidents in five areas (01 Section 3.5; 04 Section 2, 4.6, 4.7, 7, 11); 04b Sections 9, 10, 12, 16)
// A complete sample of eligibility for each type, several examples of non-conformity (paths for asserting the problem), indicating metadata in the description (generator, origin, mandatory connection, association number, large body).
// The logos in the sample are all legal._Add 26 places Crockford Base32;no fonts like keys (CR-14;do not read ModelText Content (in the form of CR-12).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AGENT_EVENTS, LOOP_RULES, MEMORY_AUTHOR_KINDS, MEMORY_OPS, WAIT_OUTCOMES, coreEventCatalog, loopRule, memoryAuthorKind, memoryOp, modelTextPaths,
  roleSlot, scheduleSpec, statusClaim, teamSpec, waitOutcome,
  type EventDraft, type Provenance, type ScopeKey,
} from '../src/index.js';

const AGT = 'agt_01J0000000000000000000000A';
const AGT2 = 'agt_01J0000000000000000000000B';
const TSK = 'tsk_01J0000000000000000000000A';
const ASG = 'asg_01J0000000000000000000000A';
const PLN = 'pln_01J0000000000000000000000A';
const WAI = 'wai_01J0000000000000000000000A';
const MDL = 'mdl_01J0000000000000000000000A';
const TCL = 'tcl_01J0000000000000000000000A';
const TCL2 = 'tcl_01J0000000000000000000000B';
const CPS = 'cps_01J0000000000000000000000A';
const TMP = 'tmp_01J0000000000000000000000A';
const SCH = 'sch_01J0000000000000000000000A';

const BLOB = { hash: 'a'.repeat(64), size: 10, mime: 'text/plain' };
const MODEL = { providerId: 'deepseek', modelId: 'chat' };
const CEILING = { maxMode: 'workspace_auto', layers: ['fs', 'browser'], apps: 'any', mcpServers: 'any' };

const SLOT = { slotId: 'lead', name: '主管', role: { title: '主管', duties: { modelText: '统筹' } }, layers: ['fs'], skills: 'all', mcpServers: [] };
const STEP = {
  stepId: 'w1', title: '查资料', brief: '查 {request}', slotId: 'lead', layers: ['fs'], dependsOn: [],
  expectedOutputs: [{ key: 'notes', name: { modelText: '笔记' }, kind: 'file', pathHint: 'notes.md', origin: 'new', required: true }],
};
const TEAM = { lead: SLOT, members: [{ ...SLOT, slotId: 'm1', bindAgentId: AGT2, memorySeed: '起始笔记', modelRef: MODEL, avatarRef: 'local.me' }], workflow: [STEP] };
const SPEC = {
  name: '日报', request: '整理今日', templateId: TMP, workspace: 'work/daily', rule: { kind: 'daily', at: '09:30' },
  timeZone: 'Asia/Shanghai', missed: 'skip', enabled: true, budget: { limitMicros: 5000000, currency: 'CNY' },
};
const CREATED = {
  agentId: AGT, name: '检索员一', role: { title: '检索员', duties: { modelText: '查资料' } }, modelRef: MODEL, avatarRef: 'builtin.deepseek',
  avatarPinned: false, origin: 'adhoc', layers: ['fs'], skills: 'all', mcpServers: [], providerId: 'builtin', permissionCeiling: CEILING,
  parentAgentId: AGT2, fromPlan: { planId: PLN, slotKey: 'k1' }, template: { templateId: TMP, slotId: 'lead' }, computer: 'local', reasoningEffort: 'high',
};

function without(data: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([name]) => name !== key));
}

interface Meta { producers: string[]; provenance: Provenance[]; scope: ScopeKey[]; blobs: 'none' | 'optional' | 'required' }
interface Case {
  type: string; meta: Meta; data: unknown; actor?: EventDraft['actor']; bad: [path: string, data: unknown][];
}

const OBSERVED: Provenance[] = ['observed'];
const ORCH: Meta = { producers: ['orchestrator'], provenance: OBSERVED, scope: [], blobs: 'none' };
const RUNTIME: Meta = { producers: ['runtime'], provenance: OBSERVED, scope: [], blobs: 'none' };
const WAITING: Meta = { producers: ['runtime', 'orchestrator'], provenance: OBSERVED, scope: [], blobs: 'none' };
const WITH_TEXT: Meta = { ...ORCH, blobs: 'optional' };
const MEMORY: Meta = { ...RUNTIME, blobs: 'required' };
const SCHEDULE_ACTOR = { kind: 'schedule', scheduleId: SCH } as const;

const CASES: Case[] = [
  { type: 'agent.created', meta: WITH_TEXT, data: CREATED, bad: [
    ['data.avatarRef', { ...CREATED, avatarRef: 'nope' }], ['data.origin', { ...CREATED, origin: 'wild' }], ['data.name', without(CREATED, 'name')],
    ['data.permissionCeiling.maxMode', { ...CREATED, permissionCeiling: { ...CEILING, maxMode: 'root' } }],
    ['data.fromPlan.slotKey', { ...CREATED, fromPlan: { planId: PLN } }],
  ] },
  { type: 'agent.updated', meta: WITH_TEXT, data: { agentId: AGT, changes: { modelRef: MODEL, avatarRef: 'builtin.openai', avatarPinned: false } }, bad: [
    ['data.changes.origin', { agentId: AGT, changes: { origin: 'custom' } }], ['data.changes.agentId', { agentId: AGT, changes: { agentId: AGT2 } }],
    ['data.changes.layers[0]', { agentId: AGT, changes: { layers: ['mars'] } }], ['data.changes', { agentId: AGT }],
  ] },
  { type: 'agent.archived', meta: ORCH, data: { agentId: AGT }, bad: [['data.agentId', {}], ['data.agentId', { agentId: TSK }]] },
  { type: 'agent.waiting_started', meta: WAITING, data: { agentId: AGT, waitId: WAI, on: { kind: 'subtasks', taskIds: [TSK] } }, bad: [
    ['data.on.kind', { agentId: AGT, waitId: WAI, on: { kind: 'sleep' } }], ['data.waitId', { agentId: AGT, on: { kind: 'user_decision', reason: 'budget' } }],
  ] },
  { type: 'agent.waiting_ended', meta: WAITING, data: { agentId: AGT, waitId: WAI, outcome: 'satisfied' }, bad: [
    ['data.outcome', { agentId: AGT, waitId: WAI, outcome: 'done' }], ['data.waitId', { agentId: AGT, outcome: 'closed' }],
  ] },
  { type: 'agent.status_claimed', meta: { ...RUNTIME, provenance: ['model'], blobs: 'optional' },
    data: { agentId: AGT, claims: [{ taskId: TSK, status: 'completed' }], text: { modelText: '三个子任务都完成了' } }, bad: [
      ['data.text', { agentId: AGT, claims: [], text: '三个子任务都完成了' }],
      ['data.claims[0].status', { agentId: AGT, claims: [{ taskId: TSK, status: 'done' }], text: { modelText: 'x' } }],
    ] },
  { type: 'agent.context_compacted', meta: { ...RUNTIME, scope: ['agentId', 'assignmentId'], blobs: 'required' }, data: {
    method: 'summary', summaryCallId: MDL, replacedSteps: { from: 1, to: 8 }, tokensBefore: 9000, tokensAfter: 2000, summary: BLOB, digest: BLOB,
  }, bad: [
    ['data.method', { method: 'trim', replacedSteps: { from: 1, to: 2 }, tokensBefore: 1, tokensAfter: 1, digest: BLOB }],
    ['data.digest', { method: 'truncate', replacedSteps: { from: 1, to: 2 }, tokensBefore: 1, tokensAfter: 1 }],
    ['data.replacedSteps.to', { method: 'truncate', replacedSteps: { from: 1 }, tokensBefore: 1, tokensAfter: 1, digest: BLOB }],
  ] },
  { type: 'agent.loop_detected', meta: { ...RUNTIME, scope: ['agentId', 'assignmentId'] }, data: { level: 'warning', rule: 'repeat', count: 3, toolCallIds: [TCL, TCL2] }, bad: [
    ['data.rule', { level: 'stuck', rule: 'spin', count: 5, toolCallIds: [] }], ['data.toolCallIds[0]', { level: 'warning', rule: 'failing', count: 3, toolCallIds: ['x'] }],
    ['data.count', { level: 'warning', rule: 'text_only', count: 0, toolCallIds: [] }],
  ] },
  { type: 'team.template_saved', meta: WITH_TEXT, data: { templateId: TMP, spec: TEAM, version: 1 }, bad: [
    ['data.spec.lead.layers[0]', { templateId: TMP, spec: { ...TEAM, lead: { ...SLOT, layers: ['x'] } }, version: 1 }],
    ['data.spec.lead.permissionCeiling', { templateId: TMP, spec: { ...TEAM, lead: { ...SLOT, permissionCeiling: CEILING } }, version: 1 }],
    ['data.version', { templateId: TMP, spec: TEAM, version: 0 }],
  ] },
  { type: 'team.template_deleted', meta: ORCH, data: { templateId: TMP }, bad: [['data.templateId', { templateId: 'x' }]] },
  { type: 'memory.updated', meta: MEMORY, data: { agentId: AGT, content: BLOB, by: 'agent', op: 'append', size: 12, toolCallId: TCL }, bad: [
    ['data.op', { agentId: AGT, content: BLOB, by: 'user', op: 'delete', size: 1 }], ['data.by', { agentId: AGT, content: BLOB, by: 'robot', op: 'rewrite', size: 1 }],
    ['data.content', { agentId: AGT, by: 'user', op: 'rewrite', size: 1 }],
  ] },
  { type: 'memory.reverted', meta: MEMORY, data: { agentId: AGT, content: BLOB, by: 'user', size: 5, toSeq: 7 }, bad: [
    ['data.toSeq', { agentId: AGT, content: BLOB, by: 'user', size: 5, toSeq: 0 }], ['data.toSeq', { agentId: AGT, content: BLOB, by: 'user', size: 5 }],
    ['data.by', { agentId: AGT, content: BLOB, by: 'agent', size: 5, toSeq: 3 }],
  ] },
  { type: 'schedule.saved', meta: ORCH, data: { scheduleId: SCH, spec: SPEC, templateId: TMP }, bad: [
    ['data.spec.rule.at', { scheduleId: SCH, spec: { ...SPEC, rule: { kind: 'daily', at: '9:30' } }, templateId: TMP }],
    ['data.spec.rule.minutes', { scheduleId: SCH, spec: { ...SPEC, rule: { kind: 'every', minutes: 5 } }, templateId: TMP }],
    ['data.spec.missed', { scheduleId: SCH, spec: { ...SPEC, missed: 'catch_up' }, templateId: TMP }], ['data.templateId', { scheduleId: SCH, spec: SPEC }],
  ] },
  { type: 'schedule.deleted', meta: ORCH, data: { scheduleId: SCH }, bad: [['data.scheduleId', {}]] },
  { type: 'schedule.fired', meta: ORCH, actor: SCHEDULE_ACTOR, data: { scheduleId: SCH, rootTaskId: TSK, dueAt: 1700000000000, late: false }, bad: [
    ['data.late', { scheduleId: SCH, rootTaskId: TSK, dueAt: 1700000000000, late: 'no' }], ['data.rootTaskId', { scheduleId: SCH, dueAt: 1, late: true }],
  ] },
  { type: 'schedule.missed', meta: ORCH, data: { scheduleId: SCH, dueAt: 1700000000000, handling: 'skipped', count: 2, reason: '应用没在运行' }, bad: [
    ['data.handling', { scheduleId: SCH, dueAt: 1, handling: 'ignored', count: 1 }], ['data.count', { scheduleId: SCH, dueAt: 1, handling: 'failed' }],
  ] },
  { type: 'intervention.instruction_added', meta: { ...ORCH, blobs: 'optional' }, data: { agentId: AGT, text: '改用另一个来源', target: { assignmentId: ASG }, urgent: false }, bad: [
    ['data.text', { agentId: AGT, text: 5, target: { taskId: TSK }, urgent: true }], ['data.urgent', { agentId: AGT, text: 'x', target: { taskId: TSK } }],
    ['data.target.assignmentId', { agentId: AGT, text: 'x', target: { assignmentId: 'bad' }, urgent: false }],
  ] },
  { type: 'intervention.stop_requested', meta: ORCH, data: { target: { kind: 'agent', agentId: AGT, rootTaskId: TSK } }, bad: [
    ['data.target.kind', { target: { kind: 'all' } }], ['data.target', {}],
  ] },
  { type: 'intervention.reassigned', meta: ORCH, data: { taskId: TSK, fromAgentId: AGT, toAgentId: AGT2, carryOver: 'evidence', newAgent: true }, bad: [
    ['data.carryOver', { taskId: TSK, fromAgentId: AGT, toAgentId: AGT2, carryOver: 'some', newAgent: false }],
    ['data.newAgent', { taskId: TSK, fromAgentId: AGT, toAgentId: AGT2, carryOver: 'none' }],
  ] },
  { type: 'intervention.retry_requested', meta: ORCH, data: { taskId: TSK, agentId: AGT, modelRef: MODEL }, bad: [
    ['data.modelRef.modelId', { taskId: TSK, agentId: AGT, modelRef: { providerId: 'deepseek' } }], ['data.agentId', { taskId: TSK }],
  ] },
  { type: 'intervention.resume_requested', meta: ORCH, data: { rootTaskId: TSK }, bad: [['data.rootTaskId', {}]] },
  { type: 'intervention.takeover_started', meta: ORCH, data: { agentId: AGT, computerSessionId: CPS, assignmentId: ASG }, bad: [
    ['data.computerSessionId', { agentId: AGT, computerSessionId: 'x' }], ['data.agentId', { computerSessionId: CPS }],
  ] },
  { type: 'intervention.takeover_released', meta: ORCH, data: { agentId: AGT, computerSessionId: CPS, by: 'service_restart', note: '重启', durationMs: 1200 }, bad: [
    ['data.by', { agentId: AGT, computerSessionId: CPS, by: 'timeout', durationMs: 1 }], ['data.durationMs', { agentId: AGT, computerSessionId: CPS, by: 'user' }],
  ] },
];

function spec(type: string) {
  const found = AGENT_EVENTS.find((s) => s.type === type);
  assert.ok(found, `${type} 没登记`);
  return found;
}

function draftOf(c: Case, data: unknown, over: Partial<EventDraft> = {}): EventDraft {
  const scope = Object.fromEntries(c.meta.scope.map((key) => [key, key === 'agentId' ? AGT : ASG]));
  const blobs = c.meta.blobs === 'required' ? { blobs: [BLOB] } : {};
  return {
    type: c.type as EventDraft['type'], provenance: c.meta.provenance[0] ?? 'observed', actor: c.actor ?? { kind: 'system', module: 'test' },
    scope, data, ...blobs, ...over,
  };
}

function issuePaths(result: { ok: boolean; issues?: readonly { path: string }[] }): string[] {
  return result.ok ? [] : (result.issues ?? []).map((issue) => issue.path);
}

test('[I-02] 五个领域一共 23 种类型，都归 04，登记在核心目录里', () => {
  assert.equal(AGENT_EVENTS.length, 23);
  assert.deepEqual(AGENT_EVENTS.map((s) => s.type), CASES.map((c) => c.type).sort());
  for (const s of AGENT_EVENTS) {
    assert.equal(s.owner, '04', s.type);
    assert.equal(coreEventCatalog.get(s.type), s);
  }
});

test('[I-19] 说明里的产生者、来源性质、必填关联、关联号、大块内容和落盘都照文档', () => {
  for (const c of CASES) {
    const s = spec(c.type);
    assert.deepEqual(
      { v: s.v, producers: s.producers, provenance: s.provenance, scope: s.scope, corr: s.corr, blobs: s.blobs, durable: s.durable },
      { v: 1, producers: c.meta.producers, provenance: c.meta.provenance, scope: c.meta.scope, corr: 'optional', blobs: c.meta.blobs, durable: true },
      c.type,
    );
  }
});

test('[I-02] 每种类型的完整样例过目录校验（产生模块取说明里的第一个）', () => {
  for (const c of CASES) {
    const producer = spec(c.type).producers[0] ?? '';
    const draft = draftOf(c, c.data);
    assert.deepEqual(coreEventCatalog.checkDraft(draft, producer), { ok: true, value: draft }, c.type);
  }
});

test('[I-02] 默认 Agent（Z-421）：modelRef 为 null 表示跟随默认模型，origin 可为 default；agent.updated 可把 modelRef 改回 null', () => {
  const created = { type: 'agent.created', meta: WITH_TEXT, data: { ...CREATED, modelRef: null, origin: 'default' }, bad: [] };
  assert.equal(coreEventCatalog.checkDraft(draftOf(created, created.data), 'orchestrator').ok, true);
  const updated = { type: 'agent.updated', meta: WITH_TEXT, data: { agentId: AGT, changes: { modelRef: null } }, bad: [] };
  assert.equal(coreEventCatalog.checkDraft(draftOf(updated, updated.data), 'orchestrator').ok, true);
  assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(updated, { agentId: AGT, changes: { origin: 'default' } }), 'orchestrator')), ['data.changes.origin']);
});

test('[I-02] 每种类型的不合格样例都报在对应的字段路径上，一条不多', () => {
  for (const c of CASES) {
    const producer = spec(c.type).producers[0] ?? '';
    for (const [path, data] of c.bad) {
      assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, data), producer)), [path], `${c.type} 应报 ${path}`);
    }
  }
});

test('[I-02] 每种类型的数据里多出不认识的字段、数据不是对象，都不合格', () => {
  for (const c of CASES) {
    const producer = spec(c.type).producers[0] ?? '';
    const base = c.data as Record<string, unknown>;
    assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, { ...base, extra: 1 }), producer)), ['data.extra'], c.type);
    assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, 'text'), producer)), ['data'], c.type);
  }
});

test('[I-02] 有必填关联的类型：去掉任何一个必填关联都要报 scope.<键>', () => {
  const withScope = CASES.filter((c) => c.meta.scope.length > 0);
  assert.deepEqual(withScope.map((c) => c.type), ['agent.context_compacted', 'agent.loop_detected']);
  for (const c of withScope) {
    const producer = spec(c.type).producers[0] ?? '';
    for (const key of c.meta.scope) {
      const scope = Object.fromEntries(c.meta.scope.filter((k) => k !== key).map((k) => [k, k === 'agentId' ? AGT : ASG]));
      assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, c.data, { scope }), producer)), [`scope.${key}`], `${c.type} 缺 ${key}`);
    }
  }
});

test('[I-19] agent.status_claimed 的来源性质只能是 model：写成 observed 或 external 都报 provenance', () => {
  const c = CASES.find((x) => x.type === 'agent.status_claimed');
  assert.ok(c);
  assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, c.data, { provenance: 'observed' }), 'runtime')), ['provenance']);
  assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, c.data, { provenance: 'external' }), 'runtime')), ['provenance']);
  assert.equal(coreEventCatalog.checkDraft(draftOf(c, c.data, { provenance: 'model' }), 'runtime').ok, true);
});

test('[I-19] 其余 22 种类型的来源性质只能是 observed：写成 model 报 provenance', () => {
  for (const c of CASES.filter((x) => x.type !== 'agent.status_claimed')) {
    const producer = spec(c.type).producers[0] ?? '';
    assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(c, c.data, { provenance: 'model' }), producer)), ['provenance'], c.type);
  }
});

test('[I-02] 产生者：agent.waiting_* 允许 runtime 和 orchestrator；agent.context_compacted 不许 orchestrator；其余 orchestrator 的类型不许 runtime', () => {
  for (const type of ['agent.waiting_started', 'agent.waiting_ended']) {
    const c = CASES.find((x) => x.type === type);
    assert.ok(c);
    for (const producer of ['runtime', 'orchestrator']) assert.equal(coreEventCatalog.checkDraft(draftOf(c, c.data), producer).ok, true, `${type} ${producer}`);
    assert.equal(coreEventCatalog.checkDraft(draftOf(c, c.data), 'kernel').ok, false, type);
  }
  const compacted = CASES.find((x) => x.type === 'agent.context_compacted');
  const takeover = CASES.find((x) => x.type === 'intervention.takeover_released');
  assert.ok(compacted && takeover);
  assert.equal(coreEventCatalog.checkDraft(draftOf(compacted, compacted.data), 'orchestrator').ok, false);
  assert.equal(coreEventCatalog.checkDraft(draftOf(takeover, takeover.data), 'runtime').ok, false);
});

test('[I-02] 大块内容：agent.context_compacted、memory.updated、memory.reverted 不带 blobs 报 blobs；没有大块内容的类型带了也报', () => {
  for (const type of ['agent.context_compacted', 'memory.updated', 'memory.reverted']) {
    const c = CASES.find((x) => x.type === type);
    assert.ok(c);
    const producer = spec(type).producers[0] ?? '';
    const bare = { ...draftOf(c, c.data) };
    delete bare.blobs;
    assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(bare, producer)), ['blobs'], type);
  }
  const archived = CASES.find((x) => x.type === 'agent.archived');
  assert.ok(archived);
  assert.deepEqual(issuePaths(coreEventCatalog.checkDraft(draftOf(archived, archived.data, { blobs: [BLOB] }), 'orchestrator')), ['blobs']);
});

// Path is launched by the checksum (%1)modelTextPaths It's a rule. It's not a description.modelText Fields, and no model text.
test('[CR-12] 模型写的文字字段：名字、岗位、状态自述、团队里的岗位与流程产出名；记忆和压缩摘要走大块内容，不是 ModelText', () => {
  const textPaths = (type: string): string[] => modelTextPaths(spec(type).payload);
  assert.deepEqual(textPaths('agent.created'), ['name', 'role.duties', 'role.title']);
  assert.deepEqual(textPaths('agent.updated'), ['changes.name', 'changes.role.duties', 'changes.role.title']);
  assert.deepEqual(textPaths('agent.status_claimed'), ['text']);
  assert.deepEqual(textPaths('team.template_saved'), [
    'spec.lead.role.duties', 'spec.lead.role.title', 'spec.members[].role.duties', 'spec.members[].role.title', 'spec.workflow[].expectedOutputs[].name',
  ]);
  for (const type of ['agent.context_compacted', 'memory.updated', 'memory.reverted', 'intervention.instruction_added', 'schedule.saved']) {
    assert.deepEqual(textPaths(type), [], type);
  }
});

test('[I-02] TeamSpec、RoleSlot、ScheduleSpec、StatusClaim 单独导出校验：团队模板只带白名单里的字段（04b 第 9.2 节）', () => {
  assert.equal(teamSpec.check(TEAM).ok, true);
  assert.equal(teamSpec.check({ lead: SLOT, members: [] }).ok, true);
  assert.deepEqual(issuePaths(teamSpec.check({ members: [] })), ['lead']);
  assert.deepEqual(issuePaths(teamSpec.check({ lead: { ...SLOT, approvalMode: 'full_access' }, members: [] })), ['lead.approvalMode']);
  assert.deepEqual(issuePaths(roleSlot.check({ ...SLOT, skills: 'some' })), ['skills']);
  assert.equal(roleSlot.check({ ...SLOT, skills: ['pdf'], mcpServers: ['mcp_01J0000000000000000000000A'] }).ok, true);
  assert.deepEqual(
    issuePaths(teamSpec.check({ lead: SLOT, members: [], workflow: [{ ...STEP, expectedOutputs: [{ key: 'k' }] }] })),
    ['workflow[0].expectedOutputs[0].name', 'workflow[0].expectedOutputs[0].kind', 'workflow[0].expectedOutputs[0].origin', 'workflow[0].expectedOutputs[0].required'],
  );
  assert.equal(statusClaim.check({ taskId: TSK, status: 'blocked' }).ok, true);
  assert.deepEqual(issuePaths(statusClaim.check({ taskId: TSK, status: 'stuck' })), ['status']);
});

test('[I-02] ScheduleSpec 的四种规则：每天、每周、每隔、一次；时刻、星期、间隔不合格都报在规则里', () => {
  const rules = [
    { kind: 'daily', at: '23:59' }, { kind: 'weekly', at: '00:00', weekdays: [1, 7] }, { kind: 'every', minutes: 15 }, { kind: 'once', at: 1700000000000 },
  ];
  for (const rule of rules) assert.equal(scheduleSpec.check({ ...SPEC, rule }).ok, true, rule.kind);
  assert.equal(scheduleSpec.check(without(SPEC, 'budget')).ok, true);
  assert.equal(scheduleSpec.check({ ...SPEC, budget: 'unlimited' }).ok, true);
  assert.notDeepEqual(issuePaths(scheduleSpec.check({ ...SPEC, budget: 'none' })), []);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, rule: { kind: 'daily', at: '24:00' } })), ['rule.at']);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, rule: { kind: 'weekly', at: '08:00', weekdays: [0] } })), ['rule.weekdays[0]']);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, rule: { kind: 'every', minutes: 14 } })), ['rule.minutes']);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, rule: { kind: 'once', at: -1 } })), ['rule.at']);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, rule: { kind: 'monthly', at: '08:00' } })), ['rule.kind']);
  assert.deepEqual(issuePaths(scheduleSpec.check({ ...SPEC, budget: { limitMicros: 1.5, currency: 'CNY' } })), ['budget.limitMicros']);
  assert.deepEqual(issuePaths(scheduleSpec.check(without(SPEC, 'enabled'))), ['enabled']);
});

test('[I-02] 取值表：LoopRule、记忆改动的种类、记忆改动者的种类、等待的结束方式，表与校验一致', () => {
  assert.deepEqual([...WAIT_OUTCOMES], ['satisfied', 'instruction', 'woken', 'closed', 'cancelled', 'timeout', 'interrupted']);
  for (const value of WAIT_OUTCOMES) assert.equal(waitOutcome.check(value).ok, true, value);
  assert.equal(waitOutcome.check('done').ok, false);
  assert.deepEqual([...LOOP_RULES], ['repeat', 'failing', 'text_only']);
  assert.deepEqual([...MEMORY_OPS], ['append', 'replace', 'rewrite']);
  assert.deepEqual([...MEMORY_AUTHOR_KINDS], ['agent', 'user', 'template']);
  for (const value of LOOP_RULES) assert.equal(loopRule.check(value).ok, true, value);
  for (const value of MEMORY_OPS) assert.equal(memoryOp.check(value).ok, true, value);
  for (const value of MEMORY_AUTHOR_KINDS) assert.equal(memoryAuthorKind.check(value).ok, true, value);
  assert.equal(loopRule.check('spin').ok, false);
  assert.equal(memoryOp.check('delete').ok, false);
  assert.equal(memoryAuthorKind.check('robot').ok, false);
});

test('[I-11] 成对结束：waiting_started 与 waiting_ended 用同一个 waitId；takeover_started 与 takeover_released 用同一个会话，两种结束写法都合格', () => {
  const started = CASES.find((x) => x.type === 'agent.waiting_started');
  const ended = CASES.find((x) => x.type === 'agent.waiting_ended');
  const taken = CASES.find((x) => x.type === 'intervention.takeover_started');
  const released = CASES.find((x) => x.type === 'intervention.takeover_released');
  assert.ok(started && ended && taken && released);
  for (const outcome of ['satisfied', 'instruction', 'woken', 'closed', 'cancelled', 'timeout', 'interrupted']) {
    assert.equal(coreEventCatalog.checkDraft(draftOf(ended, { agentId: AGT, waitId: WAI, outcome }), 'runtime').ok, true, outcome);
  }
  for (const by of ['user', 'service_restart']) {
    const data = { agentId: AGT, computerSessionId: CPS, by, durationMs: 0 };
    assert.equal(coreEventCatalog.checkDraft(draftOf(released, data), 'orchestrator').ok, true, by);
  }
  assert.equal(coreEventCatalog.checkDraft(draftOf(started, { agentId: AGT, waitId: WAI, on: { kind: 'reply', messageId: 'msg_01J0000000000000000000000A', fromAgentId: 'user' } }), 'runtime').ok, true);
  assert.equal(coreEventCatalog.checkDraft(draftOf(taken, { agentId: AGT, computerSessionId: CPS }), 'orchestrator').ok, true);
});
