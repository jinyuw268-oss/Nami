// I-11 (01 Section 10): Good record is over; every variation is only reported I-11; running allows no end, and the beginning of the restart must be completed. The end of the line B3 and I-01, I-03, I-21 All right, let's go.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reseal } from '../../replay-check/mutate.js';
import { assertGoodPasses, assertMutationsCaught, assertTailClean, collabRecord, verify } from './collab-record.js';

const IDS = ['I-01', 'I-03', 'I-11', 'I-21'];

test('[I-11] 好记录：pass', async () => {
  await assertGoodPasses(IDS);
});

test('[I-11] 结束换了对象、多出一个结束、排定的重试没收尾：只报 I-11，序号准确', async () => {
  await assertMutationsCaught('I-11', IDS);
});

test('[I-11] 运行中（live）允许还没结束；最近一次重启恢复之前开始的必须已补齐', async () => {
  const open = collabRecord().slice(0, 11);
  assert.deepEqual((await verify(open, ['I-11'], 'live')).invariants.map((i) => i.status), ['pass']);
  assert.deepEqual((await verify(open, ['I-11'])).invariants[0]?.violations.map((v) => v.seq), [11]);
  const last = open.at(-1);
  assert.ok(last);
  const recovered = reseal([...open, { ...last, seq: 12, id: `evt_${'12'.padStart(26, '0')}`, ts: 12_000, type: 'service.recovered', cause: 11, data: { interrupted: [] } }]);
  assert.deepEqual((await verify(recovered, ['I-11'], 'live')).invariants[0]?.violations.map((v) => v.seq), [11]);
});

test('[I-11] 不从第 1 条开始的导出：结束在范围里、开始在范围之前的不报', async () => {
  await assertTailClean(18, ['I-11']);
});

test('[I-04] [I-05] [I-07] [I-08] [I-09] [I-10] [I-11] 合起来跑：好记录全是 pass', async () => {
  await assertGoodPasses(['I-01', 'I-03', 'I-04', 'I-05', 'I-07', 'I-08', 'I-09', 'I-10', 'I-11', 'I-21']);
});
