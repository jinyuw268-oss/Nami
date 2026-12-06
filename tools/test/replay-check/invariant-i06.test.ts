// I-06 先确认后开工（01 第 10 节；04b 第 4、4.3 节；11 第 6.2 节）：由方案项产生的任务，第一条 assignment.started 晚于第一次包含该项的 plan.confirmed（按修订号）。
// 好记录：p1、p2、p3 在第 2 版确认后开工（p3 是第 2 版加的），p4 是开工后主管第 3 版加的、随写随生效。变异各只让 I-06 报出，序号是那次开工。
import { test } from 'node:test';
import { assertPlanMutationsCaught, assertPlanPasses, assertPlanTailClean } from './plan-record.js';

const IDS = ['I-01', 'I-03', 'I-04', 'I-05', 'I-06', 'I-07', 'I-08', 'I-11', 'I-21', 'I-25', 'I-26'];

test('[I-06] 好记录：四个方案项产生的任务都在包含它的确认之后开工，全是 pass，命令行退出码 0', async () => {
  await assertPlanPasses(IDS);
});

test('[I-06] 确认的是不含该项的旧版、包含该项的那次确认没写出来：只报 I-06，序号是那次开工，退出码 1', async () => {
  await assertPlanMutationsCaught('I-06', IDS);
});

test('[I-06] 不从第 1 条开始的导出：看不到方案提出的不查，不报', async () => {
  await assertPlanTailClean(10, ['I-06']);
});
