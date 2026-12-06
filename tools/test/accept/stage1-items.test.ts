import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { repoRoot } from '../../check/lib/files.js';
import { loadItems } from '../../accept/loader.js';
import type { AcceptanceItem, ItemResult } from '../../accept/types.js';

// 12 第 4.5 节表里的编号，去掉 ST-1.2（就是 1-5、1-6、1-7，不另写条目文件）：共 27 个条目文件。
const EXPECTED = [
  '1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8', '1-9', '1-10', '1-11', '1-12', '1-13', '1-14',
  'ST-1.1', 'ST-1.3', 'ST-1.4', 'ST-1.5', 'ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.9', 'ST-1.10', 'ST-1.11', 'ST-1.12', 'ST-1.13', 'ST-1.14',
];
// 现在真的会运行（起本机服务、跑检查）的条目；别的都只报“没运行：等 …”。
// 1-4、ST-1.5、ST-1.9 经 test:ui 跑界面用例，太慢，这里不跑（ST-1.5 的合议在 judge-secret-text.test.ts，其余在 judge-ui-case.test.ts；运行归 npm run accept）。
// 1-8 要杀三次进程再重启，这里也不跑：场景本身由 tools/test/scenarios/1-restart.test.ts 跑，判定有 judge-restart.test.ts。
// 1-6 要系统日志里的沙箱拦截记录（忙时可能整条不来），这里不跑：判定有 judge-outside-cmd.test.ts，运行归 npm run accept。
// ST-1.6 要本机服务和真沙箱，默认档、完全放开各起一次，这里不跑：判定有 judge-security.test.ts，运行归 npm run accept。
// ST-1.7 要真沙箱拦下 exec.denyRead，这里不跑：判定有 judge-security.test.ts，运行归 npm run accept。
// 1-3 要等 30 秒无响应超时，这里不跑：判定有 judge-network-cut.test.ts，运行归 npm run accept。
// ST-1.3 要起本机服务等错误回显和读文件，这里不跑：判定有 judge-secret-echo.test.ts，夹具有 secret-echo-fixture.test.ts，运行归 npm run accept。
// 1-9 要先打 local 包，再起两次本机服务，这里不跑整条：判定有 judge-key-guard.test.ts，没包的一半在下面，运行归 npm run accept。
// ST-1.12 要 local 包和真窗口，只在用户空闲时跑：判定有 judge-security.test.ts，运行归 npm run accept。
const LIVE = new Set(['1-1', '1-2', '1-3', '1-4', '1-5', '1-6', '1-7', '1-8', '1-9', '1-10', '1-11', '1-12', '1-13', 'ST-1.1', 'ST-1.3', 'ST-1.4', 'ST-1.5', 'ST-1.6', 'ST-1.7', 'ST-1.8', 'ST-1.9', 'ST-1.10', 'ST-1.12', 'ST-1.13', 'ST-1.14']);

// loadItems 会把 stage ≤ 1 的都装进来（含阶段 0 的回归条目），这里只看阶段 1 的。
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

// ST-1.5、ST-1.10、1-11、1-4、ST-1.9、1-1、1-2 还要起无窗口 Chrome 跑 G 的界面用例，机器忙时慢而抖（负载上百时 1-11 的停服务超过时限），不放进默认的 verify；
// 它们由 npm run accept 运行。ST-1.5 的合议在 judge-secret-text.test.ts；其余界面判定在 judge-ui-case.test.ts（1-1、1-2 的记录判定另有 judge-chat-record.test.ts）。界面用例本身在 verify --ui 里跑。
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
