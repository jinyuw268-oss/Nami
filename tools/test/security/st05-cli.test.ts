import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runCli } from '../../security/st-0.5/main.js';
import { makeTempDir } from '../support.js';
import { LOGIN_CODE, SESSION, sample } from './lib/st05-sample.js';

function cliSample(files: Record<string, string> = {}): { home: string; dataDir: string; needles: string; env: Record<string, string> } {
  const s = sample(files);
  const outside = makeTempDir('st05-cli');
  const needles = path.join(outside, 'needles.json');
  fs.writeFileSync(needles, JSON.stringify({ loginCode: LOGIN_CODE, sessionToken: SESSION }));
  return { home: s.home, dataDir: s.dataDir, needles, env: { HOME: s.home, TMPDIR: path.join(s.home, 'tmp') } };
}

test('[ST-0.5] 探针：命令行：干净样本退出码 0，另存的 JSON 报告里没有值', async () => {
  const c = cliSample();
  const json = path.join(path.dirname(c.needles), 'report.json');
  const outcome = await runCli(['--data-dir', c.dataDir, '--needles', c.needles, '--json', json], c.env, () => 0);
  assert.equal(outcome.exit, 0, outcome.lines.join('\n'));
  assert.ok(outcome.lines.includes('ST-0.5 PASS'));
  const text = fs.readFileSync(json, 'utf8');
  assert.equal(text.includes(LOGIN_CODE) || text.includes(SESSION), false);
  assert.match(text, /"generatedAt": "1970-01-01T00:00:00.000Z"/);
});

test('[ST-0.5] 探针：命令行：有泄漏退出码 1，输出里有路径没有值；--root 能加位置', async () => {
  const c = cliSample();
  const extra = makeTempDir('st05-extra');
  fs.writeFileSync(path.join(extra, 'leak.txt'), SESSION);
  const outcome = await runCli(['--data-dir', c.dataDir, '--needles', c.needles, '--root', extra], c.env);
  assert.equal(outcome.exit, 1);
  assert.ok(outcome.lines.includes('ST-0.5 FAIL'));
  const text = outcome.lines.join('\n');
  assert.match(text, /leak\.txt {2}sessionToken\/utf8/);
  assert.equal(text.includes(SESSION), false);
});

test('[ST-0.5] 探针：命令行：参数不对、检索值文件放在被查位置里、值太短，都是退出码 2', async () => {
  const c = cliSample();
  assert.equal((await runCli(['--needles', c.needles], c.env)).exit, 2);
  assert.equal((await runCli(['--data-dir', c.dataDir, '--needles', c.needles, '--since', '昨天'], c.env)).exit, 2);
  const inside = path.join(c.home, 'Library', 'Caches', 'needles.json');
  fs.copyFileSync(c.needles, inside);
  const covered = await runCli(['--data-dir', c.dataDir, '--needles', inside], c.env);
  assert.equal(covered.exit, 2);
  assert.match(covered.lines[0] ?? '', /会把自己查出来/);
  const short = path.join(path.dirname(c.needles), 'short.json');
  fs.writeFileSync(short, '{"loginCode":"abc"}');
  assert.equal((await runCli(['--data-dir', c.dataDir, '--needles', short], c.env)).exit, 2);
});
