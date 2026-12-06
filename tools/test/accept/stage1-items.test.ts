import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { repoRoot } from '../../check/lib/files.js';
import { loadItems } from '../../accept/loader.js';
import type { AcceptanceItem, ItemResult } from '../../accept/types.js';

// 12 Numbers in section 4.5, remove them.ST-1.2 (is 1-5,1,6,1-7, without separate entry documents): 27 entry documents.
const EXPECTED = [
  '1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8', '1-9', '1-10', '1-11', '1-12', '1-13', '1-14',
  'ST-1.1', 'ST-1.3', 'ST-1.4', 'ST-1.5', 'ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.9', 'ST-1.10', 'ST-1.11', 'ST-1.12', 'ST-1.13', 'ST-1.14',
];
// Now you really run the entries; everything else just says "not running: wait..."
// 1-4, ST-1.5, ST-1.9 The long run.test:ui The example of running the interface is too slow.ST-1.5 The conspiratorial judge-secret-text.test.ts The rest is in judge-ui-case.test.ts;runback npm run accept).
// One to eight, three to restart the process, and here it is: the scene itself.tools/test/scenarios/1-restart.test.ts Run.judge-restart.test.ts.
// 1-6 To record the sandbox intercept in the system log (possibly not the whole article during busy hours), do not run: determined yes judge-outside-cmd.test.ts,Runto npm run accept.
// ST-1.6 I want this machine service and the real sandbox, the default box, and let go of it once and for all.judge-security.test.ts,Runto npm run accept.
// ST-1.7 If you want a real sandbox, stop it.exec.denyRead♪ Here's no running: decided there is judge-security.test.ts,Runto npm run accept.
// 1-3 to wait 30 seconds without response timeout. Do not run: decided yes judge-network-cut.test.ts,Runto npm run accept.
// ST-1.3 To re-discover and read files, for example, the machine service, here is not to run: judge-secret-echo.test.ts, with secret-echo-fixture.test.ts,Runto npm run accept.
// - 1-9, first.local Pack, double service. No whole line here: I'm sure there is.judge-key-guard.test.ts Half of the bag is down there. Run to the other side.npm run accept.
// ST-1.12 Yes.local Package and real window, running only when users are idle: determined yes judge-security.test.ts,Runto npm run accept.
const LIVE = new Set(['1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8', '1-9', '1-10', '1-11', '1-12', '1-13', 'ST-1.1', 'ST-1.3', 'ST-1.4', 'ST-1.5', 'ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.9', 'ST-1.10', 'ST-1.12', 'ST-1.13', 'ST-1.14']);

// loadItems Yes.stage≤1 is loaded (with a regression entry for phase 0), only 1 is seen here.
async function stageOneItems(): Promise<AcceptanceItem[]> {
  return (await loadItems(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'accept', 'items'), 1)).filter((one) => one.stage === 1);
}

test('[1-1][ST-1.1] 阶段 1 的条目文件与 12 第 4.5 节的表一一对应：27 个，没有多、没有少、没有重', async () => {
  const items = await stageOneItems();
  assert.deepEqual(items.map((entry) => entry.id).sort(), [...EXPECTED].sort());
  for (const entry of items) {
    assert.equal(entry.stage, 1, entry.id);
    assert.ok(entry.run !== undefined || entry.kind === 'manual', `${entry.id} 要有 run`);
  }
});

test('[1-5][ST-1.3] 不会真运行的条目：run 报“没运行：等 …”并写明在等哪一块，不报通过', async () => {
  const items = await stageOneItems();
  for (const entry of items.filter((one) => !LIVE.has(one.id))) {
    const result = await entry.run?.({ root: '.', stage: 1, profile: 'local', evidenceDir: 'out/x', log: () => undefined });
    assert.equal(result?.status, 'not_run', entry.id);
    assert.match(result?.notes.join('') ?? '', /没运行：等 \S/, entry.id);
  }
});

async function runLive(id: string): Promise<ItemResult> {
  const entry = (await stageOneItems()).find((one) => one.id === id);
  assert.ok(entry?.run, `${id} 没装进来`);
  const evidenceDir = `out/tmp/stage1-items-${process.pid}/${id}`;
  try {
    return await entry.run({ root: repoRoot, stage: 1, profile: 'local', evidenceDir, log: () => undefined });
  } finally {
    fs.rmSync(path.join(repoRoot, 'out', 'tmp', `stage1-items-${process.pid}`), { recursive: true, force: true });
  }
}

test('[1-13] 条目 1-13 真的运行：起本机服务，每条需要凭据的路由不带凭据都回 401，结果是通过', async () => {
  const result = await runLive('1-13');
  assert.equal(result.status, 'pass', result.notes.join('；'));
  assert.ok(result.evidence.length > 0);
});

// ST-1.5, ST-1.10,1-11,1-4, ST-1.9 1, 1, 1-2, and no windows.Chrome Run!G, the machine is slow to shake while busy (loading 1-11 hours of stop service beyond the time limit), not to be placed in the default verify;
// They're by npm run accept Run.ST-1.5 The conspiratorial judge-secret-text.test.ts;the rest of the interface determines that judge-ui-case.test.ts (1-1, 1-2 records determined otherwise judge-chat-record.test.ts)...the example of which is in itself used verify --ui Run in.
test('[1-10] 整条运行：fake-model 装配加脚本 1-notes 把待办写完，离线重校 I-22 与 I-02 通过才算通过', async () => {
  const result = await runLive('1-10');
  assert.equal(result.status, 'pass', result.notes.join('；'));
  assert.match(result.notes.join('；'), /test\.fake-model/);
  assert.match(result.notes.join('；'), /I-22/);
  assert.match(result.notes.join('；'), /I-02/);
});

test('[ST-1.14] 条目 ST-1.14 真的运行：PATH 最前面放假的 node、zsh，对照 echo 成功且假程序没被调用', async () => {
  const result = await runLive('ST-1.14');
  assert.equal(result.status, 'pass', result.notes.join('；'));
});

test('[ST-1.8] 条目 ST-1.8 真的运行：带假令牌的子进程不启动，带已保存假密钥的照常启动，服务环境里搜不到', async () => {
  const result = await runLive('ST-1.8');
  assert.equal(result.status, 'pass', result.notes.join('；'));
});

test('[ST-1.1] 条目 ST-1.1 整条运行：不带凭据 401、伪造 Host 与 Origin 403、设备会话调桌面路由 403（进程内），结果是通过（Z-423）', async () => {
  const result = await runLive('ST-1.1');
  assert.equal(result.status, 'pass', result.notes.join('；'));
  assert.match(result.notes.join('；'), /①.*②.*③/s);
});

test('[1-9] 没有打好的包：构建产物那一半报“没运行：先 npm run package -- --mode local”，不去自己打包，也不报通过', async () => {
  const entry = (await stageOneItems()).find((one) => one.id === '1-9');
  assert.ok(entry?.run);
  const empty = fs.mkdtempSync(path.join(repoRoot, 'out', 'tmp', 'accept-19-'));
  try {
    const result = await entry.run({ root: empty, stage: 1, profile: 'local', evidenceDir: path.join(empty, 'ev'), log: () => undefined });
    assert.equal(result.status, 'not_run');
    assert.match(result.notes.join('；'), /先 npm run package -- --mode local.*导出文件那一半到阶段 9 判/s);
  } finally {
    fs.rmSync(empty, { recursive: true, force: true });
  }
});

test('[1-5][1-7][ST-1.4] 经 K 的 dev:service 和 B 的场景架子真的跑一遍：越界写先问并一直等、删根目录直接拒绝、带密钥的调用不执行，三条都通过', async () => {
  for (const id of ['1-5', '1-7', 'ST-1.4']) {
    const result = await runLive(id);
    assert.equal(result.status, 'pass', `${id}：${result.notes.join('；')}`);
  }
});
