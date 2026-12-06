import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock, SeededIds } from '@product/testkit';
import { ProxyPortPool, type AcquireResult } from '../src/proxy/port-pool.js';
import { waitFor } from './support/proxy-fakes.js';
import { harness, openTunnel, resolverOf, startEcho } from './support/proxy-harness.js';

// 06 Section 4.3 "Recognition by port": Each Agent A dedicated port for each mission, with the mission back; pool not shared; denyPorts It's all the ports in the pool except for yourself.

const ids = new SeededIds({ seed: 5, clock: new FakeClock() });
const agentA = ids.next('agt');
const agentB = ids.next('agt');
const agentC = ids.next('agt');
const task1 = ids.next('tsk');
const task2 = ids.next('tsk');

/** The pool without listening to the real port: open Just counting.*/
function fakePool(sizes: { initial: number; max: number; step: number }): { pool: ProxyPortPool; opened: number[] } {
  const opened: number[] = [];
  const pool = new ProxyPortPool({ ...sizes, open: () => { opened.push(41000 + opened.length); return Promise.resolve(41000 + opened.length - 1); } });
  return { pool, opened };
}

const portOf = (result: AcquireResult): number => {
  if (!result.ok) throw new Error('端口池满了');
  return result.port;
};

test('[06-4.3] ProxyPortPool.open：先预留 initial 个端口；重复调用不再多开', async () => {
  const { pool, opened } = fakePool({ initial: 3, max: 6, step: 2 });
  await pool.open();
  await pool.open();
  assert.deepEqual(opened, [41000, 41001, 41002]);
  assert.deepEqual(pool.ports(), [41000, 41001, 41002]);
});

test('[06-4.3] ProxyPortPool.acquire：不同的（Agent、根任务）各得一个专用端口，同一个再要还是那一个；whoHas 认得出主人', async () => {
  const { pool } = fakePool({ initial: 4, max: 4, step: 1 });
  await pool.open();
  const a1 = portOf(await pool.acquire(agentA, task1));
  const b1 = portOf(await pool.acquire(agentB, task1));
  const a2 = portOf(await pool.acquire(agentA, task2));
  assert.equal(new Set([a1, b1, a2]).size, 3);
  assert.equal(portOf(await pool.acquire(agentA, task1)), a1);
  assert.deepEqual(pool.whoHas(a1), { agentId: agentA, rootTaskId: task1 });
  assert.deepEqual(pool.whoHas(b1), { agentId: agentB, rootTaskId: task1 });
  assert.deepEqual(pool.whoHas(a2), { agentId: agentA, rootTaskId: task2 });
  assert.equal(pool.whoHas(1), undefined, '不是池里的端口');
});

test('[06-4.3] ProxyPortPool.release：收回后不再有主人；收回的端口排到队尾，尽量晚一点才分给别人', async () => {
  const { pool } = fakePool({ initial: 3, max: 3, step: 1 });
  await pool.open();
  const a = portOf(await pool.acquire(agentA, task1));
  portOf(await pool.acquire(agentB, task1));
  pool.release(agentA, task1);
  assert.equal(pool.whoHas(a), undefined);
  const c = portOf(await pool.acquire(agentC, task1));
  assert.notEqual(c, a, '还有从没用过的空闲端口时，先用它们，不立刻把刚收回的分给别人');
  const again = portOf(await pool.acquire(agentA, task2));
  assert.equal(again, a, '从没用过的用完了，才轮到收回的');
  pool.release(agentB, task2);
});

test('[06-4.3] ProxyPortPool.releaseTask：根任务结束，收回它名下所有 Agent 的端口，别的任务不动', async () => {
  const { pool } = fakePool({ initial: 4, max: 4, step: 1 });
  await pool.open();
  const a1 = portOf(await pool.acquire(agentA, task1));
  const b1 = portOf(await pool.acquire(agentB, task1));
  const a2 = portOf(await pool.acquire(agentA, task2));
  pool.releaseTask(task1);
  assert.equal(pool.whoHas(a1), undefined);
  assert.equal(pool.whoHas(b1), undefined);
  assert.deepEqual(pool.whoHas(a2), { agentId: agentA, rootTaskId: task2 });
});

test('[06-4.3] ProxyPortPool：用满再加（一次 step 个），加到 max 为止；到顶了不共用端口，回 pool_exhausted', async () => {
  const { pool, opened } = fakePool({ initial: 2, max: 5, step: 2 });
  await pool.open();
  const ports = [];
  for (const agent of [agentA, agentB]) ports.push(portOf(await pool.acquire(agent, task1)));
  assert.equal(opened.length, 2, '没用满不加');
  ports.push(portOf(await pool.acquire(agentC, task1)));
  assert.equal(opened.length, 4, '用满了，加了 step 个');
  ports.push(portOf(await pool.acquire(agentA, task2)));
  ports.push(portOf(await pool.acquire(agentB, task2)));
  assert.equal(opened.length, 5, '最后一次只加到 max');
  assert.equal(new Set(ports).size, 5);
  assert.deepEqual(await pool.acquire(agentC, task2), { ok: false, reason: 'pool_exhausted' });
  pool.release(agentA, task1);
  assert.equal((await pool.acquire(agentC, task2)).ok, true, '收回以后又有空位');
});

test('[06-4.3] ProxyPortPool：同时来要端口又要扩容时，只扩一次，每个人各得各的', async () => {
  const { pool, opened } = fakePool({ initial: 1, max: 4, step: 3 });
  await pool.open();
  const agents = [agentA, agentB, agentC];
  const results = await Promise.all(agents.map((agent) => pool.acquire(agent, task1)));
  const ports = results.map(portOf);
  assert.equal(new Set(ports).size, 3);
  assert.equal(opened.length, 4);
});

test('[06-4.3] ProxyPortPool.denyPortsFor：池里除了自己那个以外的全部端口，含空闲的，升序；扩容后新开的也在里面', async () => {
  const { pool } = fakePool({ initial: 2, max: 4, step: 2 });
  await pool.open();
  const a = portOf(await pool.acquire(agentA, task1));
  assert.deepEqual(pool.denyPortsFor(a), [41000, 41001].filter((port) => port !== a));
  portOf(await pool.acquire(agentB, task1));
  portOf(await pool.acquire(agentC, task1));
  assert.deepEqual(pool.denyPortsFor(a), [41000, 41001, 41002, 41003].filter((port) => port !== a));
});

test('[06-4.3] ProxyPortPool：开端口失败时 acquire 拒绝并带出原因，池里没有多出半个端口；设置不合理的直接抛错', async () => {
  let fail = false;
  const pool = new ProxyPortPool({ initial: 1, max: 3, step: 1, open: () => (fail ? Promise.reject(new Error('EMFILE')) : Promise.resolve(42000)) });
  await pool.open();
  portOf(await pool.acquire(agentA, task1));
  fail = true;
  await assert.rejects(pool.acquire(agentB, task1), /EMFILE/);
  assert.deepEqual(pool.ports(), [42000]);
  assert.throws(() => new ProxyPortPool({ initial: 0, open: () => Promise.resolve(1) }), /端口池的大小/);
  assert.throws(() => new ProxyPortPool({ initial: 5, max: 4, open: () => Promise.resolve(1) }), /端口池的大小/);
});

test('[SR-17] 按端口认人：连进哪个端口就是哪个 Agent 的；任务结束收回后再连原来的端口，认不出，拒绝，不问 05', async () => {
  const upstream = await startEcho();
  let pool: ProxyPortPool | undefined;
  const h = await harness({
    resolve: resolverOf({ 'files.test': ['127.0.0.1'] }),
    identify: (origin, runs) => {
      const who = pool?.whoHas(origin.localPort);
      return who === undefined ? undefined : runs.ownerOf(who.agentId, who.rootTaskId);
    },
  });
  try {
    h.policy.decide = () => 'allow';
    pool = new ProxyPortPool({ initial: 2, max: 2, step: 1, open: () => h.proxy.listen() });
    await pool.open();
    const other = h.ids.next('agt');
    const own = portOf(await pool.acquire(h.agentId, h.rootTaskId));
    const theirs = portOf(await pool.acquire(other, h.rootTaskId));
    h.begin();
    h.runs.begin({ agentId: other, rootTaskId: h.rootTaskId, runId: h.ids.next('run'), toolCallId: h.ids.next('tcl') });
    assert.deepEqual([...h.proxy.ports()].sort(), [h.port, own, theirs].sort(), '池里的端口都是代理真正在听的');
    for (const port of [own, theirs]) {
      const tunnel = await openTunnel(port, `files.test:${upstream.port}`);
      assert.equal(tunnel.status, 200);
      tunnel.socket?.destroy();
    }
    assert.deepEqual(h.policy.queries.map((query) => query.agentId), [h.agentId, other], '连进谁的端口，就按谁判');
    pool.release(h.agentId, h.rootTaskId);
    assert.equal((await openTunnel(own, `files.test:${upstream.port}`)).status, 403, '收回的端口不再认');
    pool.releaseTask(h.rootTaskId);
    assert.equal((await openTunnel(theirs, `files.test:${upstream.port}`)).status, 403);
    assert.equal(h.policy.queries.length, 2, '认不出的连接不问 05');
    await waitFor('上游收到两条连接', () => upstream.connections() === 2);
    assert.deepEqual(pool.denyPortsFor(own), [theirs]);
  } finally {
    await h.close();
    await upstream.close();
  }
});
