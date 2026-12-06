// Permanent Log stream sandbox-watch (06b Section 6.5: Read the real system log and hand over the run tags in the rules WatchedDenial.
// Read only logs without system authorization (%2)V-06-2...and check at the end of each example sandbox-watch And it started.log stream It's gone.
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

// Self-checking records, like other records, can be thrown out of the system: sandbox-watch Exit at 69 when waiting for self-inspection 06b Section 6.5, then replace the reboot.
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

// Only the use of the stoppage does not include self-censorship: take it from the schedule log stream The process number.
async function watchUnready(): Promise<WatchHandle> {
  const handle = await startWatch(helper, false);
  started.push(handle.pid, handle.logPid);
  return handle;
}

const KEYS = ['at', 'op', 'operation', 'pid', 'runId', 'target'];
// The system log stream is silently lost (mechanical, when the machine is busy, when the rejection is done elsewhere, the whole batch is lost), so the fence is first set up every time it runs: the fence is missing before it comes.
// Every one of the lines must be right; all four have been right at least once.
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

// sandbox-watch Take it away before you quit.log stream When it quits, it kills again. When it quits.log stream I'm not here anymore. Don't wait.
test('停下时 log stream 一并结束', async () => {
  const handle = await watchUnready();
  assert.ok(isAlive(handle.logPid));
  assert.equal(await handle.stop(), 0);
  assert.ok(!isAlive(handle.pid), 'sandbox-watch 结束后还在');
  assert.ok(!isAlive(handle.logPid), 'log stream 还在');
});

// When the whole group was killed log stream It was killed at the same time, just waiting for the adoption process to collect the body: the zombies are over.
test('它自己是进程组长：对整组强杀，log stream 一并结束', async () => {
  const handle = await watchUnready();
  process.kill(-handle.pid, 'SIGKILL');
  await handle.exited;
  assert.ok(await until(() => deadOrZombie(handle.logPid)), 'log stream 还在');
});

test('起它的进程（本机服务）不在了，它自己退出，log stream 一并结束', async () => {
  // Intermediate Process Start sandbox-watch From the schedule to the rise.log stream Transfer two process numbers here and exit.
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
