import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runSt05 } from '../../security/st-0.5/probe.js';
import { DATA, LOGIN_CODE, SESSION, sample } from './lib/st05-sample.js';

test('[ST-0.5] 探针：干净的样本：值只在数据目录的非日志文件里，通过；数据目录里的命中只作记录', async () => {
  const { input } = sample({ [`${DATA}/state.db`]: `session=${SESSION}` });
  const result = await runSt05(input);
  assert.deepEqual(result.failures, []);
  assert.equal(result.pass, true);
  assert.equal(result.outside.hits.length, 0);
  assert.equal(result.dataDirLogs.hits.length, 0);
  assert.deepEqual(result.dataDirOther.hits.map((hit) => hit.path), [`$HOME/${DATA}/state.db`]);
  assert.equal(result.selfCheck.ok, true);
});

test('[ST-0.5] 探针：值出现在数据目录之外（Caches 里的明文）：不通过，报告写 $HOME 开头的路径和标签', async () => {
  const { input } = sample({ 'Library/Caches/Product/leak.json': `{"code":"${LOGIN_CODE}"}` });
  const result = await runSt05(input);
  assert.equal(result.pass, false);
  assert.deepEqual(result.outside.hits, [{ path: '$HOME/Library/Caches/Product/leak.json', labels: ['loginCode/utf8'] }]);
  assert.match(result.failures.join('\n'), /数据目录之外/);
});

test('[ST-0.5] 探针：值被 base64 或 UTF-16 编过落在临时目录：照样找得到', async () => {
  const { input } = sample();
  fs.writeFileSync(path.join(input.canaryDir, 'b64.txt'), Buffer.from(`x${SESSION}`).toString('base64'));
  fs.writeFileSync(path.join(input.canaryDir, 'u16.bin'), Buffer.from(LOGIN_CODE, 'utf16le'));
  const result = await runSt05(input);
  assert.equal(result.pass, false);
  assert.deepEqual(result.outside.hits.map((hit) => path.basename(hit.path)), ['b64.txt', 'u16.bin']);
});

test('[ST-0.5] 探针：值出现在数据目录的 logs/ 里：不通过（SR-43）', async () => {
  const { input } = sample({ [`${DATA}/logs/service.log`]: `登录 ${LOGIN_CODE}` });
  const result = await runSt05(input);
  assert.equal(result.pass, false);
  assert.equal(result.outside.hits.length, 0);
  assert.deepEqual(result.dataDirLogs.hits.map((hit) => hit.path), [`$HOME/${DATA}/logs/service.log`]);
  assert.match(result.failures.join('\n'), /logs\//);
});

test('[ST-0.5] 探针：自检：新探针文件读不到（since 在未来）时，整体不通过，不会把“没读到”当成“0 处”', async () => {
  const { input } = sample();
  const result = await runSt05({ ...input, since: Date.now() + 3_600_000 });
  assert.equal(result.selfCheck.ok, false);
  assert.equal(result.pass, false);
  assert.match(result.failures.join('\n'), /自检失败/);
});

test('[ST-0.5] 探针：自检：旧文件也被读到（since 没起作用）时不通过', async () => {
  const { input } = sample();
  // since Two days ago: the old probe file one day was later than it was, and it was read, which means the time line cannot prove that the old file was skipped.
  const result = await runSt05({ ...input, since: Date.now() - 2 * 86_400_000 });
  assert.equal(result.selfCheck.skippedOld, false);
  assert.equal(result.pass, false);
});

test('[ST-0.5] 探针：自检用过的探针文件都清掉；报告里没有被检索的值', async () => {
  const { input } = sample({ 'Library/Caches/Product/leak.json': LOGIN_CODE, [`${DATA}/state.db`]: SESSION });
  const result = await runSt05(input);
  assert.deepEqual(fs.readdirSync(input.canaryDir).filter((name) => name.startsWith('st05-canary')), []);
  const text = JSON.stringify(result);
  assert.equal(text.includes(LOGIN_CODE) || text.includes(SESSION), false);
});

test('[ST-0.5] 探针：位置都不存在、数据目录不存在：不通过', async () => {
  const { input } = sample();
  const result = await runSt05({ ...input, roots: { 没有: path.join(input.home, '没有这个目录') }, dataDir: path.join(input.home, '没有数据目录') });
  assert.equal(result.pass, false);
  assert.match(result.failures.join('\n'), /没有读到任何文件/);
  assert.match(result.failures.join('\n'), /数据目录不存在/);
});
