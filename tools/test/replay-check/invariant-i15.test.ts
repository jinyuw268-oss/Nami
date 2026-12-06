// I-15 权限不超过上级（01 第 10 节；05 第 7.2 节；11 第 6.2 节）：重算 effective 须是负责人子集
// 有压回时 ceiling_applied 须存在且与重算一致。好记录存盘可超限；坏记录缺事件或改坏 effective/clipped。
import { test } from 'node:test';
import { assertCeilingMutationsCaught, assertCeilingPasses } from './ceiling-record.js';

const IDS = ['I-15'];

test('[I-15] 好记录：子 Agent 存盘超限但压回写明，effective 与重算一致，全是 pass，命令行退出码 0', async () => {
  await assertCeilingPasses(IDS);
});

test('[I-15] 删压回事件、抬高 effective、改 clipped：只报 I-15，序号准确，退出码 1', async () => {
  await assertCeilingMutationsCaught('I-15', IDS);
});
