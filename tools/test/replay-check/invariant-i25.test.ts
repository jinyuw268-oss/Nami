// I-25 Evidence recalculated (Section 10 of 01; 04b Section 6.3; 11 Section 6.2: assignment.reported.evidence Equal buildEvidence Recalculates the events within this assignment.
// Good record: plan, two jobs, the time when they stopped, four returns, all of which were based on a collaborative approach.I-25 Report. Serial number is the echo.
import { test } from 'node:test';
import { assertPlanMutationsCaught, assertPlanPasses, assertPlanTailClean } from './plan-record.js';

const IDS = ['I-01', 'I-03', 'I-04', 'I-05', 'I-07', 'I-08', 'I-11', 'I-21', 'I-25', 'I-26'];

test('[I-25] 好记录：四次结果回传的证据都与重算一致，全是 pass，命令行退出码 0', async () => {
  await assertPlanPasses(IDS);
});

test('[I-25] 改证据里的一项、删掉值得注意的调用、把窗口截短：只报 I-25，序号是那条回传，退出码 1', async () => {
  await assertPlanMutationsCaught('I-25', IDS);
});

test('[I-25] 不从第 1 条开始的导出：窗口起点在范围之前的回传不查，不报', async () => {
  await assertPlanTailClean(30, ['I-25']);
});
