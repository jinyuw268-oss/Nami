import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseJson, type EventEnvelope } from '@product/protocol';
import { createProjection, type Projected, type Projection, type Projector } from '../src/projection.js';
import { event } from './support/events.js';
import { rng } from './support/random.js';
import { counts, latest, randomEvents, recognize, toySchema, type Toy } from './support/toy.js';

const AGENT = 'agt_01ARYZ6S41TSV4RRFFQ69G5FAA';
const SEEDS = Array.from({ length: 25 }, (_, i) => 1_000 + i);

function run<S>(projection: Projection<S>, events: readonly EventEnvelope[], from: Projected<S> = projection.initial()): Projected<S> {
  return events.reduce((state, e) => projection.apply(state, e), from);
}

test('initial() 有三个头字段和各领域的初值；projectionVersion 按字段名排序拼出', () => {
  const projection = createProjection<Toy>({ parts: { latest, counts }, recognize });
  assert.equal(projection.projectionVersion, 'counts@1,latest@1');
  assert.deepEqual(projection.initial(), { headSeq: 0, projectionVersion: 'counts@1,latest@1', unknownEventCount: 0, counts: {}, latest: {} });
});

test('任何一个领域改版，projectionVersion 跟着变，旧快照据此作废（01 第 7.5 节第 6 条）', () => {
  const v2 = createProjection<Toy>({ parts: { counts: { ...counts, version: 2 }, latest }, recognize });
  assert.equal(v2.projectionVersion, 'counts@2,latest@1');
});

test('领域名与三个头字段重名是装配错误，建的时候就抛错', () => {
  const clash: Projector<number> = { name: 'clash', version: 1, initial: () => 0, apply: (state) => state };
  assert.throws(() => createProjection<{ headSeq: number }>({ parts: { headSeq: clash }, recognize }), /headSeq/);
});

test('各领域的第三个参数是这条事件之前的整份状态：读得到别的领域，读不到本条事件的效果', () => {
  const seen: Projector<number[], Projected<Toy>> = {
    name: 'seen', version: 1, initial: () => [],
    apply: (state, e, before) => (e.type === 'toy.a' ? [...state, before.counts['toy.a@1'] ?? 0] : state),
  };
  const projection = createProjection<Toy & { seen: number[] }>({ parts: { counts, latest, seen }, recognize });
  const state = run(projection, [event(1, 'toy.a'), event(2, 'toy.a')]);
  assert.deepEqual(state.seen, [0, 1]);
});

test('[E-11] 不认识的事件跳过、计数，headSeq 照样前进；交给各领域的是升好版本的那一份', () => {
  const projection = createProjection<Toy>({ parts: { counts, latest }, recognize });
  const state = run(projection, [event(1, 'toy.renamed'), event(3, 'later.thing', {}, AGENT), event(4, 'toy.a')]);
  assert.equal(state.headSeq, 4);
  assert.equal(state.unknownEventCount, 1);
  assert.deepEqual(state.counts, { 'toy.renamed@2': 1, 'toy.a@1': 1 });
  assert.deepEqual(state.latest, {});
});

test('事件的序号不大于 headSeq 时抛错：同一条推了两次，或者顺序乱了', () => {
  const projection = createProjection<Toy>({ parts: { counts, latest }, recognize });
  const state = run(projection, [event(5, 'toy.a')]);
  assert.throws(() => projection.apply(state, event(5, 'toy.a')), /5/);
  assert.throws(() => projection.apply(state, event(2, 'toy.b')), /2/);
});

test('没变的领域保持原来的引用', () => {
  const projection = createProjection<Toy>({ parts: { counts, latest }, recognize });
  const before = run(projection, [event(1, 'toy.a', {}, AGENT)]);
  const after = projection.apply(before, event(2, 'service.started', {}, AGENT));
  assert.equal(after.counts, before.counts);
  assert.notEqual(after.latest, before.latest);
});

const sloppy: Projector<Record<string, { activity: { value: string; since: number; basis: number[] } }>> = {
  name: 'sloppy', version: 1,
  initial: () => ({}),
  apply: (state, e) => ({ ...state, [AGENT]: { activity: { value: e.type, since: e.ts, basis: [1] } } }),
};

test('[I-04] checkBasis 下，值变了的 Tracked 字段依据里没有这条事件：抛错，报出推算规则的名字和字段路径', () => {
  const projection = createProjection({ parts: { agents: sloppy }, recognize }, { checkBasis: true });
  const state = projection.apply(projection.initial(), event(1, 'toy.a'));
  assert.throws(() => projection.apply(state, event(2, 'toy.b')), /I-04.*sloppy.*agents\.agt_01ARYZ6S41TSV4RRFFQ69G5FAA\.activity.*2/);
  const unchecked = createProjection({ parts: { agents: sloppy }, recognize });
  assert.equal(unchecked.apply(state, event(2, 'toy.b')).headSeq, 2);
});

test('[I-04] checkBasis 下，推算规则原地修改上一份状态会抛错，改不动', () => {
  const mutating: Projector<{ n: number }> = {
    name: 'mutating', version: 1,
    initial: () => ({ n: 0 }),
    apply(state) {
      state.n += 1;
      return state;
    },
  };
  const projection = createProjection({ parts: { tally: mutating }, recognize }, { checkBasis: true });
  assert.throws(() => projection.apply(projection.initial(), event(1, 'toy.a')), (thrown) => thrown instanceof TypeError);
});

test('[I-04] checkBasis 下合规的规则照常通过，结果与不检查时相同', () => {
  const checked = createProjection<Toy>({ parts: { counts, latest }, recognize }, { checkBasis: true });
  const plain = createProjection<Toy>({ parts: { counts, latest }, recognize });
  for (const seed of SEEDS) {
    const events = randomEvents(rng(seed), 60);
    assert.deepEqual(run(checked, events), run(plain, events), `种子 ${seed}`);
  }
});

test('[E-11] 同一串事件从头推算两次，结果相同：两次各建各的推算、各生成一份事件，不共用任何对象（性质测试，25 个种子）', () => {
  for (const seed of SEEDS) {
    const first = run(createProjection<Toy>({ parts: { counts, latest }, recognize }), randomEvents(rng(seed), 60));
    const second = run(createProjection<Toy>({ parts: { counts, latest }, recognize }), randomEvents(rng(seed), 60));
    assert.deepEqual(second, first, `种子 ${seed}`);
  }
});

test('[E-11] 推到第 k 条、JSON 往返存成快照、再从快照推到最后，与一次推到最后相同（性质测试，25 个种子）', () => {
  const projection = createProjection<Toy>({ parts: { counts, latest }, recognize });
  for (const seed of SEEDS) {
    const r = rng(seed);
    const events = randomEvents(r, 60);
    const k = r.int(events.length + 1);
    const restored = parseJson(JSON.stringify(run(projection, events.slice(0, k))), toySchema);
    if (!restored.ok) assert.fail(`种子 ${seed}：快照读不回来 ${restored.issues.map((issue) => issue.message).join('；')}`);
    assert.deepEqual(run(projection, events.slice(k), restored.value), run(projection, events), `种子 ${seed}，k = ${k}`);
  }
});
