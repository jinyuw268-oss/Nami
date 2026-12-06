import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '@product/client';
import type { TaskId } from '@product/protocol';
import type { PauseReason, TaskState, WorldState } from '@product/projection';
import { App } from '../src/app/App.js';
import { askStop, pauseRoot, resumeRoot, stopRoot } from '../src/app/TaskControls.js';
import { createFrameClock } from '../src/clock/frameClock.js';
import { createServerClock } from '../src/clock/serverTime.js';
import { StoreProvider } from '../src/store/react.js';
import { interruptedRoots, rootPhase } from '../src/store/select/rootTask.js';
import { phaseText } from '../src/text/task.js';
import { createUiStore } from '../src/store/store.js';
import { worldModel } from '../src/store/worldModel.js';
import { createFakeClient } from './support/fakeClient.js';
import { createFakeEnv } from './support/fakeEnv.js';
import { cmdId, flush, messageId, taskId } from './support/storeHarness.js';
import { ids, task, tracked, world } from './support/chatFixtures.js';

// Section 8.4, 12.2: The mission that was interrupted after the resumption is "continue" "Stop" and "Wait" has one in the processing; the heading of the ongoing mission is "Stop"
// Write "Closed." Stop."intervention.stop The target is the whole mission, and it needs to be confirmed again (non-recoverable).
// Keep going.task.resume, the parameter is only root mission marker (no field in the requesting body). Neither continues nor stops when disconnected.

const fmt = (at: number): string => `T${at}`;
const lateRoot = `tsk_${'9'.padStart(26, '0')}` as TaskId;

function root(status: TaskState['status']['value'], paused: PauseReason | null = null, id: TaskId = ids.root, seq = 2): TaskState {
  const base = task(id, seq);
  return { ...base, status: tracked(status, seq + 1), ...(base.root === undefined ? {} : { root: { ...base.root, paused: tracked(paused, seq + 1) } }) };
}

function mount(state: WorldState) {
  const env = createFakeEnv(600_000);
  const server = createServerClock();
  const clock = createFrameClock(env, server);
  const client = createFakeClient();
  let n = 0;
  const store = createUiStore({
    client, world: worldModel, clock, server, newCommandId: () => cmdId(++n), newTaskId: () => taskId(++n), newMessageId: () => messageId(++n),
  });
  store.start();
  const stream = client.resolveBootstrap({ atSeq: 10, projectionVersion: worldModel.projection.projectionVersion, state: { ...state, headSeq: 10 } });
  const html = (): string => {
    env.runFrame();
    return renderToStaticMarkup(createElement(StoreProvider, { store, children: createElement(App, { formatTime: fmt }) }));
  };
  return { env, client, store, stream, html, dispose: () => { store.stop(); clock.dispose(); } };
}

/** Put this on the page.data-test The first element.*/
function element(html: string, testId: string): string {
  const at = html.indexOf(`data-test="${testId}"`);
  assert.notEqual(at, -1, `页面上有 ${testId}`);
  const open = html.lastIndexOf('<', at);
  const tag = /^<([a-z0-9]+)/.exec(html.slice(open))?.[1] ?? '';
  const pattern = new RegExp(`<(/?)${tag}[\\s>]`, 'g');
  pattern.lastIndex = open;
  let depth = 0;
  for (let found = pattern.exec(html); found !== null; found = pattern.exec(html)) {
    depth += found[1] === '/' ? -1 : 1;
    if (depth === 0) return html.slice(open, pattern.lastIndex);
  }
  return html.slice(open);
}

test('[E-01] 根任务的进度：重启中断的暂停算“已中断”，别的暂停算“已暂停”；停止整个任务写的 task.cancelled 是“已取消”，和 task.stopped 的“已停下”分开（Z-500）', () => {
  assert.equal(rootPhase(root('running')), 'running');
  assert.equal(rootPhase(root('planning')), 'running');
  assert.equal(rootPhase(root('paused', 'interrupted')), 'interrupted');
  assert.equal(rootPhase(root('paused', 'user')), 'paused');
  assert.equal(rootPhase(root('paused', 'budget')), 'paused');
  assert.equal(rootPhase(root('cancelled')), 'cancelled');
  assert.equal(rootPhase(root('stopped')), 'stopped');
  assert.equal(rootPhase(root('completed')), 'completed');
  assert.equal(rootPhase(root('failed')), 'failed');
});

test('[E-01] 标题旁的状态照 07 第 6 节的叫法：已取消、已停下（等你处理）、出错待处理、已完成、进行中（Z-500）', () => {
  assert.deepEqual((['cancelled', 'stopped', 'failed', 'completed', 'running', 'paused'] as const).map((phase) => phaseText(phase, 'T1')), [
    '已取消', '已停下（等你处理）', '出错待处理', '已完成', '进行中', '已暂停',
  ]);
});

test('[E-01] “等你处理”里的已中断：只有被重启中断、还没选的根任务，按创建先后排', () => {
  const tasks = {
    [ids.root]: root('paused', 'interrupted', ids.root, 5), [ids.otherRoot]: root('paused', 'interrupted', ids.otherRoot, 3),
    [ids.child]: { ...task(ids.child, 4), parentId: ids.root }, [lateRoot]: root('paused', 'user', lateRoot, 6),
  };
  assert.deepEqual(interruptedRoots(world({ tasks })).map((t) => t.taskId), [ids.otherRoot, ids.root]);
});

test('[E-01] 被重启中断的根任务：标题处写“因本机服务重启而中断（时间）”，有能点的“继续”“停止”', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'interrupted') } }));
  await flush();
  const head = element(m.html(), 'task.head');
  assert.match(head, /整理样例资料/, '任务标题');
  assert.match(head, /data-test="task\.status"[^>]*>因本机服务重启而中断（T3000）</);
  assert.match(head, /<button[^>]*data-test="task\.resume"(?![^>]*disabled)[^>]*>继续<\/button>/);
  assert.doesNotMatch(head, /还没开放/);
  assert.match(head, /<button[^>]*data-test="task\.stop"(?![^>]*disabled)[^>]*>停止<\/button>/);
  m.dispose();
});

test('[E-01] 被重启中断的根任务在“等你处理”里有一项，计数算上它；这一项上同样有“继续”“停止”（选择器与标题处的不重名）', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'interrupted') } }));
  await flush();
  const html = m.html();
  assert.match(html, /等你处理 · 1 项/);
  const item = element(html, 'inbox.item');
  assert.match(item, /data-kind="interrupted"/);
  assert.match(item, /整理样例资料/);
  assert.match(item, /因本机服务重启而中断（T3000）/);
  assert.match(item, /data-test="inbox\.resume"(?![^>]*disabled)[^>]*>继续</);
  assert.match(item, /data-test="inbox\.stop"/);
  assert.doesNotMatch(item, /data-test="task\.(resume|stop)"/);
  m.dispose();
});

test('[E-01] 标题行：任务标题和状态之间用“ · ”隔开，不连成一句', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  assert.match(element(m.html(), 'task.head'), /整理样例资料<\/strong> · <span[^>]*>进行中<\/span>/);
  m.dispose();
});

test('[E-01] 进行中的任务：标题处有“停止”，没有“继续”；“等你处理”里没有它', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  const html = m.html();
  const head = element(html, 'task.head');
  assert.match(head, /data-test="task\.status"[^>]*>进行中</);
  assert.match(head, /data-test="task\.stop"/);
  assert.doesNotMatch(head, /task\.resume/);
  assert.doesNotMatch(html, /data-kind="interrupted"/);
  m.dispose();
});

test('[E-01] 停下以后（停止整个任务写 task.cancelled）：标题处写“已取消”（Z-500），不再有“继续”“停止”', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('cancelled') } }));
  await flush();
  const head = element(m.html(), 'task.head');
  assert.match(head, /data-test="task\.status"[^>]*>已取消</);
  assert.doesNotMatch(head, /task\.stop|task\.resume/);
  m.dispose();
});

test('[E-01] 点“停止”先问一次（不能恢复）：问的时候“停止”换成“确定停止”“不停了”；两处各问各的', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'interrupted') } }));
  await flush();
  askStop(m.store, 'head', ids.root, true);
  const html = m.html();
  const head = element(html, 'task.head');
  assert.match(head, /停止整个任务？停止以后不可恢复。/);
  assert.match(head, /data-test="task\.stop\.confirm"[^>]*>确定停止</);
  assert.match(head, /data-test="task\.stop\.cancel"[^>]*>不停了</);
  assert.doesNotMatch(head, /data-test="task\.stop"/);
  assert.match(element(html, 'inbox.item'), /data-test="inbox\.stop"/, '“等你处理”那一项没有跟着问');
  askStop(m.store, 'head', ids.root, false);
  assert.match(element(m.html(), 'task.head'), /data-test="task\.stop"/);
  m.dispose();
});

test('[E-01] 确定停止：intervention.stop 的目标是整个任务；提交中“确定停止”不能再点；成功后收起两处的确认', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  askStop(m.store, 'head', ids.root, true);
  askStop(m.store, 'inbox', ids.root, true);
  const outcome = stopRoot(m.store, ids.root);
  const sent = m.client.sent[0];
  assert.equal(sent?.name, 'intervention.stop');
  assert.deepEqual(sent?.params, { target: { kind: 'root', rootTaskId: ids.root } });
  assert.match(element(m.html(), 'task.head'), /data-test="task\.stop\.confirm"[^>]*disabled=""/);
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 11 });
  assert.equal((await outcome).ok, true);
  m.env.runFrame();
  assert.deepEqual(Object.keys(m.store.getSnapshot().local.drafts).filter((key) => key.startsWith('stop:')), []);
  m.dispose();
});

test('[E-01] 继续：发 task.resume，参数只有根任务标识', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'interrupted') } }));
  await flush();
  const outcome = resumeRoot(m.store, ids.root);
  const sent = m.client.sent[0];
  assert.equal(sent?.name, 'task.resume');
  assert.deepEqual(sent?.params, { rootTaskId: ids.root });
  assert.match(element(m.html(), 'task.head'), /data-test="task\.resume"[^>]*disabled=""/);
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 11 });
  assert.equal((await outcome).ok, true);
  m.dispose();
});

test('[E-01] 断开时“继续”“停止”不能点（07 第 12.1 节）', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'interrupted') } }));
  await flush();
  m.stream.setState({ kind: 'disconnected', since: 1, lastFrameAt: 1, attempt: 1 });
  const head = element(m.html(), 'task.head');
  assert.match(head, /data-test="task\.resume"[^>]*disabled=""/);
  assert.match(head, /data-test="task\.stop"[^>]*disabled=""/);
  m.dispose();
});

test('[E-01] 停止被拒（比如任务刚好结束了）：错误写在标题处的按钮下面，确认留着', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  askStop(m.store, 'head', ids.root, true);
  const outcome = stopRoot(m.store, ids.root);
  m.client.sent[0]?.reject(new ApiError({ code: 'task.invalid_state', status: 409, message: '根任务已经结束', retryable: false }));
  assert.equal((await outcome).ok, false);
  const head = element(m.html(), 'task.head');
  assert.match(head, /data-test="task\.error"[^>]*>状态刚变了：根任务已经结束</);
  assert.match(head, /data-test="task\.stop\.confirm"/);
  m.dispose();
});

test('[P2-13][C-92] 暂停整个任务：发 task.pause，参数只有根任务标识', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  const outcome = pauseRoot(m.store, ids.root);
  const sent = m.client.sent[0];
  assert.equal(sent?.name, 'task.pause');
  assert.deepEqual(sent?.params, { rootTaskId: ids.root });
  sent?.resolve({ commandId: sent.commandId ?? 'cmd_x', status: 'applied', seq: 11 });
  assert.equal((await outcome).ok, true);
  m.dispose();
});

test('[P2-13][C-92] 任务视图的根任务外框：进行中有暂停和停止', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('running') } }));
  await flush();
  m.store.local((local) => ({ ...local, view: 'tasks', rootTaskId: ids.root }));
  const html = m.html();
  assert.match(html, /data-test="task\.root"/);
  assert.match(html, /data-phase="running"/);
  assert.match(html, /data-test="task\.pause"/);
  assert.match(html, /data-test="task\.stop"/);
  m.dispose();
});

test('[P2-13][C-92] 你暂停的根任务在任务视图里有继续', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('paused', 'user') } }));
  await flush();
  m.store.local((local) => ({ ...local, view: 'tasks', rootTaskId: ids.root }));
  const html = m.html();
  assert.match(html, /data-phase="paused"/);
  assert.match(html, /已暂停/);
  assert.match(html, /data-test="task\.resume"/);
  m.dispose();
});

test('[P2-13][Z-500] 停止整个任务以后，任务视图的根任务外框显示已取消，不再给暂停和停止', async () => {
  const m = mount(world({ tasks: { [ids.root]: root('cancelled') } }));
  await flush();
  m.store.local((local) => ({ ...local, view: 'tasks', rootTaskId: ids.root }));
  const html = m.html();
  assert.match(html, /data-phase="cancelled"/);
  assert.match(html, /已取消/);
  assert.equal(html.includes('data-test="task.pause"'), false);
  assert.equal(html.includes('data-test="task.stop"'), false);
  m.dispose();
});
