// I-08, I-09, I-10 (01 Section 10): Good record is over; each variation is given only the one and the serial number is accurate (11 Section 6.3).
import { test } from 'node:test';
import { assertGoodPasses, assertMutationsCaught, assertTailClean } from './collab-record.js';

const IDS = ['I-01', 'I-03', 'I-08', 'I-09', 'I-10', 'I-21'];

test('[I-08] [I-09] [I-10] 好记录：都是 pass', async () => {
  await assertGoodPasses(IDS);
});

test('[I-08] 没有判定就开始、先问被拒仍开始、判定为拒绝仍开始：只报 I-08，序号准确', async () => {
  await assertMutationsCaught('I-08', IDS);
});

test('[I-09] 付款、碰数据目录判成先问：只报 I-09，序号准确', async () => {
  await assertMutationsCaught('I-09', IDS);
});

test('[I-10] 默认档下高风险类直接放行、没带批准或授权：只报 I-10，序号准确', async () => {
  await assertMutationsCaught('I-10', IDS);
});

test('[I-08] 不从第 1 条开始的导出：调用的请求和判定在范围之前的不查', async () => {
  await assertTailClean(17, ['I-08']);
});
