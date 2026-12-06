import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentState, ModelCallState } from '@product/projection';
import type { AgentId, ModelCallId } from '@product/protocol';
import { probeAgents } from '../src/probe/activity.js';
import { approval, assignment, ids, task, toolCall, tracked, world } from './support/chatFixtures.js';

// 07 Section 15.1 ProbeAgent: Activity projection It's...deriveDisplay (01 Section 7.3; interface and service end same extrapolation)
// activity, activityRef, basis as usual;other display"Stands out" when the net is off, and "when you decide to" after restart.G the use of the two-year-olds)
// When disconnected activity All of them.unknown, without reference and basis (07 Section 12.1; acceptance 1-4), display Disconnected (in working groups)unreachable).

const AGENT_B = `agt_${'2'.padStart(26, '0')}` as AgentId;
const CALL = `mcl_${'1'.padStart(26, '0')}` as ModelCallId;
const NOW = 100_000;

function agentState(agentId: AgentId, extra: Partial<AgentState> = {}): AgentState {
  return {
    spec: tracked({ agentId, name: '助手' } as never, 1), archived: false, seat: tracked(null, 1), open: [], waits: {}, takeover: tracked(null, 1),
    memoryHead: tracked(null, 1), memoryChangeCount: 0, ...extra,
  };
}

function failedCall(kind: 'network' | 'auth', seq: number, retryAt?: number): ModelCallState {
  return {
    callId: CALL, agentId: ids.agent, assignmentId: ids.asg(1), purpose: 'work', attempt: 1, seq: seq - 1, ts: (seq - 1) * 1000,
    status: tracked('failed', seq), flowing: tracked(false, seq - 1),
    failure: { kind, stage: 'connect', willRetry: retryAt !== undefined, retryAbandoned: false, basis: [seq], ...(retryAt === undefined ? {} : { retryAt }) },
  };
}

const base = (): ReturnType<typeof world> => world({ tasks: { [ids.root]: task(ids.root, 2) }, assignments: { [ids.asg(1)]: assignment(1, 5, 'running') } });

test('[E-01] 活动取 deriveDisplay：等批准、执行工具、工作中、空闲；activityRef 是审批、工具调用的标识；basis 是依据的序号', () => {
  const w = {
    ...base(),
    agents: { [ids.agent]: agentState(ids.agent), [AGENT_B]: agentState(AGENT_B) },
    toolCalls: { [ids.call(1)]: toolCall(1, 8, 'running', ids.asg(1)), [ids.call(2)]: toolCall(2, 9, 'awaiting_approval', ids.asg(1), ids.apr(1)) },
    approvals: { [ids.apr(1)]: approval(1, 9) },
  };
  const [a, b] = probeAgents(w, NOW);
  assert.deepEqual(a, { agentId: ids.agent, activity: 'awaiting_approval', activityRef: ids.apr(1), basis: [9], display: { kind: 'awaiting_approval', approvalId: ids.apr(1) } });
  assert.deepEqual(b, { agentId: AGENT_B, activity: 'idle', activityRef: null, basis: [1], display: { kind: 'idle' } });
  const runningOnly = { ...w, toolCalls: { [ids.call(1)]: toolCall(1, 8, 'running', ids.asg(1)) }, approvals: {} };
  assert.deepEqual(probeAgents(runningOnly, NOW)[0], {
    agentId: ids.agent, activity: 'running_tool', activityRef: ids.call(1), basis: [8], display: { kind: 'running_tool', toolCallId: ids.call(1), summary: '读取样例文件 1' },
  });
  assert.deepEqual(probeAgents({ ...w, toolCalls: {}, approvals: {} }, NOW)[0], { agentId: ids.agent, activity: 'working', activityRef: null, basis: [1, 5], display: { kind: 'working' } });
});

test('[E-01] 断网（模型连接失败）：活动是出错，display 带“模型连接中断”和失败种类；排了重试的带重试时间', () => {
  const w = { ...base(), agents: { [ids.agent]: agentState(ids.agent) }, modelCalls: { [CALL]: failedCall('network', 12, NOW + 5000) } };
  assert.deepEqual(probeAgents(w, NOW)[0], {
    agentId: ids.agent, activity: 'error', activityRef: null, basis: [12],
    display: { kind: 'error', summary: '模型连接中断', failureKind: 'network', retryAt: NOW + 5000 },
  });
});

test('[E-01] 重启后被中断的委派：活动是等你决定，display 写明原因是 interrupted', () => {
  const w = { ...world({ tasks: { [ids.root]: task(ids.root, 2) }, assignments: { [ids.asg(1)]: assignment(1, 5, 'interrupted') } }), agents: { [ids.agent]: agentState(ids.agent) } };
  assert.deepEqual(probeAgents(w, NOW)[0], {
    agentId: ids.agent, activity: 'waiting', activityRef: null, basis: [5], display: { kind: 'waiting', on: [{ kind: 'user_decision', reason: 'interrupted' }] },
  });
});

test('[E-01] 断开：activity 全是 unknown，不带引用和依据；display 按断开算，在工作的变成 unreachable，出错的照旧', () => {
  const w = {
    ...base(),
    agents: { [ids.agent]: agentState(ids.agent), [AGENT_B]: agentState(AGENT_B) },
    assignments: { [ids.asg(1)]: assignment(1, 5, 'running'), [ids.asg(2)]: { ...assignment(2, 6, 'running'), assigneeAgentId: AGENT_B } },
    modelCalls: { [CALL]: failedCall('auth', 12) },
  };
  assert.deepEqual(probeAgents(w, NOW, { lastUpdateAt: 90_000 }), [
    { agentId: ids.agent, activity: 'unknown', activityRef: null, basis: [], display: { kind: 'error', summary: '密钥无效或没有权限', failureKind: 'auth' } },
    { agentId: AGENT_B, activity: 'unknown', activityRef: null, basis: [], display: { kind: 'unreachable' } },
  ]);
});

test('[E-01] 已归档的不列；按标识排；帧里的 Agent 能原样序列化', () => {
  const w = { ...base(), agents: { [AGENT_B]: agentState(AGENT_B), [ids.agent]: agentState(ids.agent), [`agt_${'3'.padStart(26, '0')}`]: agentState(`agt_${'3'.padStart(26, '0')}` as AgentId, { archived: true }) } };
  const agents = probeAgents(w, NOW);
  assert.deepEqual(agents.map((agent) => agent.agentId), [ids.agent, AGENT_B]);
  assert.deepEqual(structuredClone(agents), agents);
});
