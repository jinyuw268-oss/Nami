// I-06 Confirm and start work (Section 10 of 01; 04b Sections 4, 4.3; 11 Section 6.2: tasks arising from the programme, Article I assignment.started It's later than the first one that contains the item.plan.confirmed (by amendment)
// Good record: p1, p2, p3 After confirmation of Release 2 p3 The first of these is the second edition of the new version of the new version.p4 It's the third edition plus the first edition, and it's always valid.I-06 Report, the serial number was the beginning.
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
