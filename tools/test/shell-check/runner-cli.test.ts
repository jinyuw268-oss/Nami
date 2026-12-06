import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { acquireLock, parseRunnerArgs, releaseLock, runnerPaths, statusLines } from '../../shell-check/runner-cli.js';
import { makeTempDir } from '../support.js';

test('[Z-473] 锁文件：同一时间只许一个；主人还活着就拿不到；主人没了接手；只有主人能放', () => {
  const lock = path.join(makeTempDir('lock'), 'runner.lock');
  assert.deepEqual(acquireLock(lock, 111, () => true), { ok: true });
  assert.deepEqual(acquireLock(lock, 222, () => true), { ok: false, holder: 111 });
  assert.equal(fs.readFileSync(lock, 'utf8').trim(), '111');
  assert.deepEqual(acquireLock(lock, 222, () => false), { ok: true }, '主人没了：接手');
  assert.equal(fs.readFileSync(lock, 'utf8').trim(), '222');
  releaseLock(lock, 111);
  assert.ok(fs.existsSync(lock), '不是主人放不掉');
  releaseLock(lock, 222);
  assert.ok(!fs.existsSync(lock));
});

test('[Z-473] 路径都在 out/shell-check/ 下；命令行：start 要 --app，命令不对报错', () => {
  const root = makeTempDir('root');
  const paths = runnerPaths(root);
  for (const file of [paths.pid, paths.lock, paths.log, paths.status]) assert.ok(file.startsWith(path.join(root, 'out', 'shell-check')), file);
  assert.deepEqual([path.basename(paths.pid), path.basename(paths.lock), path.basename(paths.log), path.basename(paths.status)], ['runner.pid', 'runner.lock', 'runner.log', 'status.json']);
  assert.equal(typeof parseRunnerArgs(['start']), 'string');
  assert.equal(typeof parseRunnerArgs(['跑']), 'string');
  const ok = parseRunnerArgs(['start', '--app', path.join(root, 'Product.app'), '--driver', path.join(root, 'driver')]);
  assert.ok(typeof ok !== 'string' && ok.command === 'start' && ok.app?.endsWith('Product.app') === true && ok.driver?.endsWith('driver') === true);
  const stop = parseRunnerArgs(['stop']);
  assert.ok(typeof stop !== 'string' && stop.command === 'stop');
});

test('[Z-473] status：按字段读状态文件给人看（不强转类型）；缺字段不出错', () => {
  const lines = statusLines({
    runnerPid: 42, phase: 'waiting', waiting: '用户 12 秒前还在动键盘或鼠标', updatedAt: 'U', deadlineAt: 'D', monitor: '监看中',
    entries: [{ id: 'smoke', state: 'pass', attempts: 1, lastExit: 0, summary: 'smoke pass' }, { id: 'page', state: 'pending', attempts: 0, lastExit: null }],
    notPlanned: [{ id: 'native-owner-confirm', reason: '等 K' }],
  });
  assert.equal(lines[0], '进程号 42，阶段 waiting（等：用户 12 秒前还在动键盘或鼠标）');
  assert.equal(lines[1], '更新于 U，最晚 D；监看中');
  assert.ok(lines.includes('  smoke：pass（1 次，退出码 0） smoke pass'));
  assert.ok(lines.includes('  page：pending（0 次，退出码 null）'));
  assert.ok(lines.includes('  native-owner-confirm：没排进来：等 K'));
  assert.equal(statusLines({ ended: { reason: 'halt', detail: '要密码的框' } })[2], '已结束：halt：要密码的框');
  assert.equal(statusLines({}).length, 2);
});
