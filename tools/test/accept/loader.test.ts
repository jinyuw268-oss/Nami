import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadItems } from '../../accept/loader.js';
import { makeTempDir, writeFiles } from '../support.js';

const good = (id: string, stage: number, extra = ''): string => `export const item = { id: '${id}', stage: ${stage}, title: '原话 ${id}', source: '立项', kind: 'auto', needs: [], verdictBy: ['journal'], run: () => Promise.reject(new Error('no')), ${extra} };\n`;
const manualItem = (id: string, stage: number, steps = 1): string => `export const item = { id: '${id}', stage: ${stage}, title: 't', source: 's', kind: 'manual', needs: ['user_eyes'], verdictBy: ['human'], manual: { prepare: [], steps: [${Array.from({ length: steps }, () => "{ do: 'd', expect: 'e' }").join(', ')}], pass: 'p', evidence: [] } };\n`;

test('accept 装入条目：按阶段目录读，只读 stage ≤ N 的；编号 1-5 与 ST-1.6 两种写法都认', async () => {
  const dir = makeTempDir('loader-ok');
  writeFiles(dir, {
    'stage-0/0-1.js': good('0-1', 0), 'stage-1/1-1.js': good('1-1', 1), 'stage-1/ST-1.6.js': manualItem('ST-1.6', 1), 'stage-2/2-1.js': good('2-1', 2),
    'stage-1/notes.txt': 'not an item', 'stage-1/1-1.js.map': '{}',
  });
  const items = await loadItems(dir, 1);
  assert.deepEqual(items.map((item) => item.id), ['0-1', '1-1', 'ST-1.6']);
  assert.deepEqual(await loadItems(`${dir}/missing`, 1), []);
});

test('accept 装入条目：形状不对、stage 与目录不符、manual 缺清单、步骤超过 8 步、编号重复，整批报错不悄悄跳过', async () => {
  const dir = makeTempDir('loader-bad');
  writeFiles(dir, {
    'stage-1/1-1.js': good('1-1', 2),
    'stage-1/1-2.js': "export const item = { id: 'x', stage: 1 };\n",
    'stage-1/1-3.js': "export const item = { id: '1-3', stage: 1, title: 't', source: 's', kind: 'manual', needs: [], verdictBy: ['human'] };\n",
    'stage-1/1-4.js': manualItem('1-4', 1, 9),
    'stage-1/1-5.js': good('1-5', 1),
    'stage-1/1-6.js': good('1-5', 1),
    'stage-1/1-7.js': 'export const other = 1;\n',
  });
  await assert.rejects(() => loadItems(dir, 1), (error: unknown) => {
    const text = error instanceof Error ? error.message : '';
    return ['1-1.js：stage 要等于', '1-2.js：id 要写成', '1-3.js：semi、manual 的条目要有 manual', '1-4.js：manual.steps 不超过 8 步', '1-6.js：编号 1-5 重复', '1-7.js：导出的 item 不是对象'].every((part) => text.includes(part));
  });
});
