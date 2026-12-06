// Section 4.3: Repossession of the proxy port under its name at the end of the root mission; this Agent Take back his own port when you leave this mission.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock, SeededIds } from '@product/testkit';
import { ProxyPortWatch, type PortEvent } from '../src/proxy/port-release.js';

const ids = new SeededIds({ seed: 8, clock: new FakeClock() });
const agent = ids.next('agt');
const other = ids.next('agt');
const root = ids.next('tsk');
const otherRoot = ids.next('tsk');
const first = ids.next('asg');
const second = ids.next('asg');

function ev(type: string, scope: PortEvent['scope']): PortEvent {
  return { type, scope };
}

test('[06-4.3] 这个 Agent 在这个根任务里的委派都结束了，收回它的端口；还有别的委派就留着', () => {
  const watch = new ProxyPortWatch();
  assert.deepEqual(watch.note(ev('assignment.created', { agentId: agent, rootTaskId: root, assignmentId: first, taskId: root })), {});
  assert.deepEqual(watch.note(ev('assignment.created', { agentId: agent, rootTaskId: root, assignmentId: second, taskId: root })), {});
  assert.deepEqual(watch.note(ev('assignment.completed', { agentId: agent, rootTaskId: root, assignmentId: first, taskId: root })), {});
  assert.deepEqual(
    watch.note(ev('assignment.cancelled', { agentId: agent, rootTaskId: root, assignmentId: second, taskId: root })),
    { releaseAgent: { agentId: agent, rootTaskId: root } },
  );
});

test('[06-4.3] 别的 Agent、别的根任务的委派结束，不收回这个 Agent 的端口', () => {
  const watch = new ProxyPortWatch();
  watch.note(ev('assignment.created', { agentId: agent, rootTaskId: root, assignmentId: first, taskId: root }));
  assert.deepEqual(
    watch.note(ev('assignment.completed', { agentId: other, rootTaskId: otherRoot, assignmentId: second, taskId: otherRoot })),
    {},
  );
  assert.deepEqual(
    watch.note(ev('assignment.completed', { agentId: agent, rootTaskId: root, assignmentId: first, taskId: root })),
    { releaseAgent: { agentId: agent, rootTaskId: root } },
  );
});

test('[06-4.3] 根任务结束收回整个任务的端口；根任务只是停下不收', () => {
  const watch = new ProxyPortWatch();
  assert.deepEqual(watch.note(ev('task.stopped', { rootTaskId: root, taskId: root })), {});
  assert.deepEqual(watch.note(ev('task.cancelled', { rootTaskId: root, taskId: root })), { releaseTask: root });
  assert.deepEqual(watch.note(ev('task.cancelled', { rootTaskId: root, taskId: ids.next('tsk') })), {});
});
