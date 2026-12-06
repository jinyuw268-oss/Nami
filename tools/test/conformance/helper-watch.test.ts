// 常驻日志流 sandbox-watch（06b 第 6.5 节）：读真的系统日志，按规则里带的运行标记交 WatchedDenial。
// 只读日志，不需要系统授权（V-06-2）。每条用例结束时核对 sandbox-watch 和它起的 log stream 都不在了。
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before, type TestContext } from 'node:test';
import { repoRoot } from '../../check/lib/files.js';
import { parseJsonObject, type JsonRecord } from '../../check/lib/json.js';
import { deadOrZombie, ensureHelper, isAlive, makeRunId, runWrapCase, until } from '../../conformance/helper.js';
import { denyRead, startWatch, WatchExited, type WatchHandle } from '../../conformance/helper-watch.js';
import { makeTempDir } from '../support.js';

let helper = '';
const started: number[] = [];

before(async () => {
  helper = await ensureHelper(repoRoot);
});

after(() => {
  const left = started.filter(isAlive);
  for (const pid of left) process.kill(pid, 'SIGKILL');
  assert.deepEqual(left, [], '漏下了 sandbox-watch 或 log stream 进程');
});

// 自检记录和别的记录一样会被系统丢掉：sandbox-watch 自检等不到时以 69 退出（06b 第 6.5 节），这时换一个重起。
async function watch(t?: TestContext): Promise<WatchHandle> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const handle = await startWatch(helper);
      started.push(handle.pid, handle.logPid);
      return handle;
    } catch (error) {
      if (!(error instanceof WatchExited) || error.code !== 69 || attempt >= ATTEMPTS) throw error;
      t?.diagnostic(`第 ${attempt} 次起 sandbox-watch 自检没等到：${error.message}`);
    }
  }
}

// 只管起停的用例不等自检：从进程表拿 log stream 的进程号。
async function watchUnready(): Promise<WatchHandle> {
  const handle = await startWatch(helper, false);
  started.push(handle.pid, handle.logPid);
  return handle;
}

const KEYS = ['at', 'op', 'operation', 'pid', 'runId', 'target'];
// 系统日志流会悄悄丢记录（机器忙、别处成批出拒绝时，实测丢整批），所以每次运行后先等栅栏：栅栏到了还没来的就是丢了，
// 换一个运行号再触发一次。交来的每一条都必须认对（认错立刻失败）；四种都至少认对过一次才算过。
const ATTEMPTS = 5;

function assertShape(record: JsonRecord): void {
  assert.deepEqual(Object.keys(record).sort(), KEYS);
  assert.ok(typeof record['pid'] === 'number' && record['pid'] > 0);
  assert.ok(typeof record['at'] === 'number' && Math.abs(record['at'] - Date.now()) < 120_000);
}

test('交来的每条形状同 WatchedDenial，读、写、联网、再启动程序都认得出', async (t) => {
  const handle = await watch(t);
  try {
    const seen = new Set<string>();
    const log: string[] = [];
    for (let attempt = 0; attempt < ATTEMPTS && seen.size < 4; attempt++) {
      const dir = makeTempDir('watch-ops');
      const outcome = await runWrapCase(helper, repoRoot, {
        file: 'inline', id: 'watch.ops',
        doc: {
          launch: {
            policy: { exec: { mode: 'initial_only' } },
            actions: [{ op: 'write', path: '$outside/denied.txt' }, { op: 'read', path: '$data/journal.txt' },
              { op: 'connect', port: '$port.peer' }, { op: 'spawn', program: '/bin/echo' }],
          },
          expect: { exit: 0, target: [{ ok: false, code: 'EPERM' }, { ok: false, code: 'EPERM' }, { ok: false, code: '$any' }, { ok: false, code: '$any' }] },
        },
      }, dir);
      assert.deepEqual(outcome.mismatches, [], outcome.stderr);
      const real = fs.realpathSync(dir);
      const fenceFile = path.join(real, 'fence.txt');
      fs.writeFileSync(fenceFile, 'x');
      assert.ok(await handle.fence(fenceFile), '60 秒内日志流一条栅栏记录都没交来');
      const kinds: [string, string, (r: JsonRecord) => boolean][] = [
        ['write', path.join(real, 'outside', 'denied.txt'), (r) => r['op'] === 'write' && r['operation'] === 'file-write-create'],
        ['read', path.join(real, 'data', 'journal.txt'), (r) => r['op'] === 'read' && String(r['operation']).startsWith('file-read')],
        ['net', `:${String(outcome.ports.peer)}`, (r) => r['op'] === 'net' && r['operation'] === 'network-outbound'],
        ['exec', '/bin/echo', (r) => r['op'] === 'exec' && String(r['operation']).startsWith('process-exec')],
      ];
      const mine = handle.records.filter((r) => r['runId'] === outcome.runId);
      const got: string[] = [];
      for (const record of mine) {
        assertShape(record);
        const target = String(record['target']);
        for (const [what, at, right] of kinds) {
          if (what === 'net' ? !target.endsWith(at) : target !== at) continue;
          assert.ok(right(record), `${what} 那条认错了：${JSON.stringify(record)}`);
          got.push(what);
          seen.add(what);
        }
      }
      log.push(`第 ${attempt + 1} 次交来 ${mine.length} 条，认出 ${got.join('、') || '无'}`);
    }
    t.diagnostic(log.join('；'));
    assert.deepEqual([...seen].sort(), ['exec', 'net', 'read', 'write'], `${ATTEMPTS} 次都过了栅栏仍没收齐（系统日志流丢的）：${log.join('；')}`);
  } finally {
    assert.equal(await handle.stop(), 0);
  }
});

test('标记不是运行号的记录丢弃，别的运行号的照交', async (t) => {
  const handle = await watch(t);
  try {
    const dir = fs.realpathSync(makeTempDir('watch-tags'));
    const fenceFile = path.join(dir, 'fence.txt');
    fs.writeFileSync(fenceFile, 'x');
    const untagged: string[] = [];
    let delivered: JsonRecord | undefined;
    for (let attempt = 0; attempt < ATTEMPTS && delivered === undefined; attempt++) {
      const [plain, tagged] = [`untagged-${attempt}.txt`, `tagged-${attempt}.txt`].map((name) => path.join(dir, name));
      for (const file of [plain ?? '', tagged ?? '']) fs.writeFileSync(file, 'x');
      untagged.push(plain ?? '');
      const runId = makeRunId();
      denyRead('f2-not-a-run-id', plain ?? '');
      denyRead(runId, tagged ?? '');
      assert.ok(await handle.fence(fenceFile), '60 秒内日志流一条栅栏记录都没交来');
      delivered = handle.records.find((r) => r['runId'] === runId);
      if (delivered !== undefined) assert.equal(delivered['target'], tagged);
    }
    assert.ok(delivered !== undefined, `${ATTEMPTS} 次都过了栅栏仍没收到带运行号的那条（系统日志流丢的）`);
    assert.ok(!handle.records.some((r) => untagged.includes(String(r['target']))), '没有运行标记的记录不该交出来');
  } finally {
    assert.equal(await handle.stop(), 0);
  }
});

// sandbox-watch 退出前先收掉 log stream（等它退出，不等就强杀再等）：自己退出时 log stream 已经不在，不用再等。
test('停下时 log stream 一并结束', async () => {
  const handle = await watchUnready();
  assert.ok(isAlive(handle.logPid));
  assert.equal(await handle.stop(), 0);
  assert.ok(!isAlive(handle.pid), 'sandbox-watch 结束后还在');
  assert.ok(!isAlive(handle.logPid), 'log stream 还在');
});

// 整组强杀时 log stream 和它同时被杀，只是要等收养它的进程收尸：僵尸算已经结束。
test('它自己是进程组长：对整组强杀，log stream 一并结束', async () => {
  const handle = await watchUnready();
  process.kill(-handle.pid, 'SIGKILL');
  await handle.exited;
  assert.ok(await until(() => deadOrZombie(handle.logPid)), 'log stream 还在');
});

test('起它的进程（本机服务）不在了，它自己退出，log stream 一并结束', async () => {
  // 中间进程起 sandbox-watch，从进程表等到它起了 log stream，把两个进程号转给这里，然后自己退出。
  const relay = `const { spawn, spawnSync } = require('node:child_process');
const w = spawn(process.argv[1], ['sandbox-watch'], { stdio: 'ignore' });
const look = () => {
  const rows = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).stdout.split('\\n').map((l) => l.trim().split(/\\s+/).map(Number));
  const log = rows.find(([, ppid]) => ppid === w.pid);
  if (log === undefined && w.exitCode === null) { setTimeout(look, 50); return; }
  process.stdout.write(JSON.stringify({ pid: w.pid, logPid: log?.[0] ?? null, exited: w.exitCode }) + '\\n', () => process.exit(0));
};
look();`;
  const parent = spawn(process.execPath, ['-e', relay, helper], { stdio: ['ignore', 'pipe', 'inherit'] });
  let text = '';
  parent.stdout.on('data', (chunk: Buffer) => { text += chunk.toString('utf8'); });
  await new Promise((resolve) => { parent.once('exit', resolve); });
  const relayed = parseJsonObject('relay', text.trim());
  assert.ok(relayed.ok, text);
  const { pid: watchPid, logPid } = relayed.doc.value;
  assert.ok(typeof watchPid === 'number' && typeof logPid === 'number');
  started.push(watchPid, logPid);
  assert.ok(await until(() => deadOrZombie(watchPid)), 'sandbox-watch 还在');
  assert.ok(!isAlive(logPid), 'log stream 还在');
});
