// I-15 Competence not exceeding superior (01 § 10; 05 § 7.2; § 6.2): recosting effective If it's the head of the sub-unit,
// When there's pressure back, ceiling_applied Requires existence and is consistent with recosting. Good record memory is beyond limit; bad record missing or corrupted effective/clipped.
import { test } from 'node:test';
import { assertCeilingMutationsCaught, assertCeilingPasses } from './ceiling-record.js';

const IDS = ['I-15'];

test('[I-15] 好记录：子 Agent 存盘超限但压回写明，effective 与重算一致，全是 pass，命令行退出码 0', async () => {
  await assertCeilingPasses(IDS);
});

test('[I-15] 删压回事件、抬高 effective、改 clipped：只报 I-15，序号准确，退出码 1', async () => {
  await assertCeilingMutationsCaught('I-15', IDS);
});
