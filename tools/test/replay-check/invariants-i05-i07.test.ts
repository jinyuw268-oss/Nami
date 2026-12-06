// I-05, I-07 (01 Section 10): Good record is over; each variation only gives it the exact serial number (11 Section 6.3); not to be in violation of the law if the missing in the other part of the export is not visible.
import { test } from 'node:test';
import { assertGoodPasses, assertMutationsCaught, assertTailClean } from './collab-record.js';

const IDS = ['I-01', 'I-03', 'I-05', 'I-07', 'I-21'];

test('[I-05] [I-07] 好记录：都是 pass', async () => {
  await assertGoodPasses(IDS);
});

test('[I-05] 子任务完成不由同一委派完成引起、根任务完成不由 deliver 引起、来源性质不是 observed：只报 I-05，序号准确', async () => {
  await assertMutationsCaught('I-05', IDS);
});

test('[I-07] 第二条 initial、trigger 指向不相干的事件、上一个委派没结束又派：只报 I-07，序号准确', async () => {
  await assertMutationsCaught('I-07', IDS);
});

test('[I-05] [I-07] 不从第 1 条开始的导出：委派的创建、trigger 在范围之前的不算违规', async () => {
  await assertTailClean(21, ['I-05', 'I-07']);
});
