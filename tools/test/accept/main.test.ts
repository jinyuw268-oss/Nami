import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderChecklist } from '../../accept/prepare.js';
import { runProcess } from '../../verify/proc.js';
import { repoRoot } from '../../check/lib/files.js';
import type { AcceptanceItem } from '../../accept/types.js';

test('npm run accept：没写 --stage 是脚本用法错，退出码 2，不写报告', async () => {
  const result = await runProcess(process.execPath, ['tools/dist/accept/main.js'], { cwd: repoRoot });
  assert.equal(result.code, 2);
  assert.match(result.output, /^ERROR /mu);
});

test('accept:prepare 的清单：准备、带序号的步骤、通过的判定、证据，全自动的条目说明没有清单', () => {
  const base = { id: '7-4', stage: 7, title: '换一台没装过的机器', source: 's', needs: [], verdictBy: ['human'] satisfies AcceptanceItem['verdictBy'] };
  const withList: AcceptanceItem = { ...base, kind: 'manual', manual: { prepare: ['干净的账号'], steps: [{ do: '装', expect: '装好' }], pass: '一次装好', evidence: ['截图'] } };
  const text = renderChecklist(withList).join('\n');
  for (const part of ['7-4　换一台没装过的机器', '  - 干净的账号', '  1. 装', '应该看到：装好', '通过的判定：一次装好', '  - 截图']) assert.ok(text.includes(part), part);
  assert.match(renderChecklist({ ...base, kind: 'auto' }).join('\n'), /没有人工清单/);
});
