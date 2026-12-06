// I-14 Do not move after stopping (01 § 10; 04b Section 10.3;11 Section 6.2: intervention.stop_requested or assignment.cancelled After that, there was no new assignment.
// model.call_started, tool.call_started Good record: by author p2 You stop at times, and then there's only another assignment to adjust models and tools.I-14 Report, the serial number was the call.
import { test } from 'node:test';
import { assertPlanMutationsCaught, assertPlanPasses, assertPlanTailClean } from './plan-record.js';

const IDS = ['I-01', 'I-03', 'I-04', 'I-05', 'I-06', 'I-07', 'I-08', 'I-11', 'I-14', 'I-21', 'I-25', 'I-26'];

test('[I-14] 好记录：停下的委派之后没有它的调用，全是 pass，命令行退出码 0', async () => {
  await assertPlanPasses(IDS);
});

test('[I-14] 取消之后又开始模型调用、工具调用；停止请求之后委派没取消照样调用：只报 I-14，序号是那次调用，退出码 1', async () => {
  await assertPlanMutationsCaught('I-14', IDS);
});

test('[I-14] 不从第 1 条开始的导出：停止在范围之前的看不到，不报', async () => {
  await assertPlanTailClean(43, ['I-14']);
});
