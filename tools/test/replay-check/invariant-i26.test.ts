// I-26 交接字段一致（01 第 10 节；04b 第 6.7 节；11 第 6.2 节）：handoff.delivered.fromStillBusy 等于按写入前状态（推到前一条事件）重算的值。
// 好记录：检索员交出 p1 时 p3 还在排队（true），交出 p3 时手上没有别的委派（false）。变异各只让 I-26 报出，序号准确。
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
