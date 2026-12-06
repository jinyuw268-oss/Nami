// I-26 (i) Consistency of the transposition fields (01 § 10; 04b Section 6.7;11 Section 6.2: handoff.delivered.fromStillBusy Equals the value to be revalued by pre-writing status (to the previous event).
// Good record: Retrievals hand over p1 Time p3 Queue in line.true Give it up.p3 There was no other assignment.false..variation only allows I-26 Report, the serial number is correct.
import { test } from 'node:test';
import { assertPlanMutationsCaught, assertPlanPasses, assertPlanTailClean } from './plan-record.js';

const IDS = ['I-01', 'I-03', 'I-04', 'I-05', 'I-07', 'I-08', 'I-11', 'I-21', 'I-26'];

test('[I-26] 好记录：两次交接的 fromStillBusy 都与重算一致，全是 pass，命令行退出码 0', async () => {
  await assertPlanPasses(IDS);
});

test('[I-26] fromStillBusy 翻过来（true 改 false、false 改 true）：只报 I-26，序号是那条交接，退出码 1', async () => {
  await assertPlanMutationsCaught('I-26', IDS);
});

test('[I-26] 不从第 1 条开始的导出：写入前的委派看不全，不报', async () => {
  await assertPlanTailClean(20, ['I-26']);
});
