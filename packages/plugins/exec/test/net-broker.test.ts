import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AgentId, RunId, TaskId, ToolCallId } from '@product/protocol';
import { ExecToolError } from '../src/errors.js';
import { POOL_EXHAUSTED_MESSAGE, ProxyNetBroker, identifyByPort, type NetRunStart } from '../src/net-broker.js';
import { ProxyPortPool, ProxyRuns } from '../src/proxy/index.js';

const A = 'agt_a' as AgentId;
const B = 'agt_b' as AgentId;
const TASK = 'tsk_1' as TaskId;

async function setup(options: { size?: number; product?: number[] } = {}): Promise<{ pool: ProxyPortPool; runs: ProxyRuns; broker: ProxyNetBroker }> {
  let next = 41000;
  const size = options.size ?? 4;
  const pool = new ProxyPortPool({ open: () => { next += 1; return Promise.resolve(next); }, initial: size, max: size });
  await pool.open();
  const runs = new ProxyRuns();
  return { pool, runs, broker: new ProxyNetBroker(pool, runs, () => options.product ?? []) };
}

const start = (agentId: AgentId, runId: string): NetRunStart => ({ agentId, rootTaskId: TASK, runId: runId as RunId, toolCallId: `tcl_${runId}` as ToolCallId });

test('[06-4.3] begin：分专用端口、登记运行；denyPorts 是池里别人的端口加本产品的端口，不含自己的', async () => {
  const { pool, runs, broker } = await setup({ size: 3, product: [8080, 41001] });
  const lease = await broker.begin(start(A, 'run_1'));
  assert.deepEqual(pool.whoHas(lease.proxyPort), { agentId: A, rootTaskId: TASK });
  assert.equal(runs.ownerOf(A, TASK).runs.length, 1);
  assert.ok(!lease.denyPorts.includes(lease.proxyPort));
  assert.deepEqual(lease.denyPorts, [...new Set([...pool.ports().filter((port) => port !== lease.proxyPort), 8080])].sort((a, b) => a - b));
});

test('[06-4.3] 同一个 Agent 同一个根任务的几次运行共用一个端口；换 Agent 换端口', async () => {
  const { broker } = await setup();
  const one = await broker.begin(start(A, 'run_1'));
  const two = await broker.begin(start(A, 'run_2'));
  const other = await broker.begin(start(B, 'run_3'));
  assert.equal(one.proxyPort, two.proxyPort);
  assert.notEqual(one.proxyPort, other.proxyPort);
});

test('[06-4.3] end：这次运行不再出现在 ownerOf 里，hosts 仍可读；重复调用没有副作用', async () => {
  const { runs, broker } = await setup();
  const lease = await broker.begin(start(A, 'run_1'));
  const owner = runs.ownerOf(A, TASK);
  owner.runs[0]?.recordHost('example.com');
  lease.end();
  lease.end();
  assert.equal(runs.ownerOf(A, TASK).runs.length, 0);
  assert.deepEqual(lease.hosts(), ['example.com']);
});

test('[Z-233] 端口池用满：sandbox_setup_failed，说明写“同时干活的 Agent 太多”，不登记运行、不共用端口', async () => {
  const { runs, broker } = await setup({ size: 1 });
  await broker.begin(start(A, 'run_1'));
  await assert.rejects(broker.begin(start(B, 'run_2')), (error) => error instanceof ExecToolError && error.code === 'sandbox_setup_failed' && error.message === POOL_EXHAUSTED_MESSAGE);
  assert.equal(runs.ownerOf(B, TASK).runs.length, 0);
});

test('[06-4.3] identifyByPort：连进来的端口分给了谁就是谁此刻的运行；没分出去或已收回认不出', async () => {
  const { pool, runs, broker } = await setup();
  const lease = await broker.begin(start(A, 'run_1'));
  const identify = identifyByPort(pool, runs);
  const origin = (localPort: number): Parameters<typeof identify>[0] => ({ localPort, remoteAddress: '127.0.0.1', remotePort: 50000 });
  const owner = identify(origin(lease.proxyPort));
  assert.deepEqual([owner?.agentId, owner?.rootTaskId, owner?.runs.length], [A, TASK, 1]);
  assert.equal(identify(origin(1)), undefined);
  pool.release(A, TASK);
  assert.equal(identify(origin(lease.proxyPort)), undefined);
});
