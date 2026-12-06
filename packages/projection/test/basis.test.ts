import { test } from 'node:test';
import assert from 'node:assert/strict';
import { basisViolations, deepFreeze, sameValue } from '../src/basis.js';
import * as entry from '../src/index.js';
import { track } from '../src/tracked.js';
import { event } from './support/events.js';

const e1 = event(1, 'agent.created');
const e2 = event(2, 'tool.call_started');

test('[I-04] 同一引用、值没变只换了依据、新出现且带这条事件、值变了且带这条事件，都不算违反', () => {
  const idle = track('idle', e1);
  const before = { agents: { agt_a: { activity: idle }, agt_b: { activity: idle } } };
  const after = {
    agents: {
      agt_a: { activity: { value: 'idle', since: 9, basis: [1] } },
      agt_b: { activity: track('working', e2) },
      agt_c: { activity: track('idle', e2, e1) },
    },
  };
  assert.deepEqual(basisViolations(before, before, 2), []);
  assert.deepEqual(basisViolations(before, after, 2), []);
});

test('[I-04] 新出现或值变了，依据里却没有这条事件：按键排好序报出各自的路径', () => {
  const before = { agents: { agt_a: { activity: track('idle', e1) } }, list: [track(1, e1), track(2, e1)] };
  const after = {
    agents: { agt_a: { activity: { value: 'working', since: 2_000, basis: [1] } }, 'agt b': { activity: track('idle', e1) } },
    list: [before.list[0], { value: 3, since: 2_000, basis: [1] }],
  };
  assert.deepEqual(basisViolations(before, after, 2), ['agents["agt b"].activity', 'agents.agt_a.activity', 'list[1]']);
});

test('[I-04] 只比 Tracked 的值，不往值里找；值没变时依据怎么换都行', () => {
  const nested = { value: { inner: { value: 1, since: 0, basis: [1] } }, since: 0, basis: [1] };
  const changedInside = { value: { inner: { value: 2, since: 0, basis: [1] } }, since: 2_000, basis: [1, 2] };
  assert.deepEqual(basisViolations({ x: nested }, { x: changedInside }, 2), []);
  assert.deepEqual(basisViolations({ x: track('a', e1) }, { x: { value: 'a', since: 5, basis: [] } }, 2), []);
});

test('sameValue 比普通对象（与键的顺序无关）、数组（按顺序）、原始值', () => {
  assert.equal(sameValue({ a: 1, b: [1, { c: null }] }, { b: [1, { c: null }], a: 1 }), true);
  assert.equal(sameValue({ a: 1 }, { a: 1, b: undefined }), false);
  assert.equal(sameValue([1, 2], [2, 1]), false);
  assert.equal(sameValue('x', 'x'), true);
  assert.equal(sameValue(Number.NaN, Number.NaN), true);
  assert.equal(sameValue(1, '1'), false);
  assert.equal(sameValue([], {}), false);
});

test('deepFreeze 冻住普通对象和数组的每一层，改不动；已冻结的子树不再进去', () => {
  const state = deepFreeze({ agents: { agt_a: { open: ['asg_1'] } } });
  assert.equal(Object.isFrozen(state.agents.agt_a.open), true);
  assert.throws(() => {
    state.agents.agt_a.open.push('asg_2');
  }, (thrown) => thrown instanceof TypeError);
  const frozenEarlier = Object.freeze({ child: { leaf: 1 } });
  deepFreeze({ frozenEarlier });
  assert.equal(Object.isFrozen(frozenEarlier.child), false);
});

test('[I-04] 依据比较从包入口导出：replay-check 的 I-04 用同一份，不另抄', () => {
  assert.equal(entry.basisViolations, basisViolations);
  assert.equal(entry.sameValue, sameValue);
});
