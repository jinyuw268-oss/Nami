// Base (architect 2026-12-03): Tested subprocesses, normal end, failure, time out.
// Finish the process. We'll be there after we're done.SIGKILL Here's proof that the process number is no longer in place after the closure.
import assert from 'node:assert/strict';
import { SeededRandom } from '../../src/core/seeded.js';
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { test } from 'node:test';
import { reapPids } from '../../src/core/reap.js';

const tokens = new SeededRandom(542);

function marked(label: string, body: string): string {
  const token = `reap-${label}-${process.pid}-${tokens.int(0, 2 ** 32).toString(36)}`;
  return `process.title=${JSON.stringify(token)}; ${body}`;
}

const STUBBORN = 'process.on("SIGTERM",()=>{}); process.on("SIGHUP",()=>{}); setInterval(()=>{},1000)';
const POLITE = 'process.on("SIGTERM",()=>process.exit(0)); setInterval(()=>{},1000)';

function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function alive(pid: number): boolean {
  try {
    // The separation process will be closed and turn into a zombie; the signal to the zombies is still successful, so the ps The status of the event is in line.
    const stat = execFileSync('/bin/ps', ['-p', String(pid), '-o', 'stat='], { encoding: 'utf8' }).trim();
    return stat !== '' && !stat.includes('Z') && !stat.includes('E');
  } catch (error) {
    // The process is no longer in place, and the process is not in place.ps Quit as Not 0
    if (error instanceof Error && 'status' in error && typeof error.status === 'number') return false;
    throw error;
  }
}

function untilDead(pid: number): boolean {
  for (let i = 0; i < 20; i += 1) {
    if (!alive(pid)) return true;
    pause(100);
  }
  return !alive(pid);
}

function ownGroup(label: string, script: string): ChildProcess {
  return spawn(process.execPath, ['-e', marked(label, script)], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
}

test('[Z-542] 收到 SIGTERM 就退的进程，收尾用终止信号，不用强杀', async () => {
  const child = ownGroup('polite', POLITE);
  const pid = child.pid;
  assert.ok(pid !== undefined && pid > 1);
  const exited = once(child, 'exit');
  await reapPids([pid], 'polite');
  const [code, signal] = await exited;
  assert.equal(alive(pid), false);
  assert.deepEqual([code, signal], [0, null]);
});

test('[Z-542] 不理 SIGTERM 的进程，宽限过后强杀，进程号不在了', async () => {
  const child = ownGroup('stubborn', STUBBORN);
  const pid = child.pid;
  assert.ok(pid !== undefined && pid > 1);
  const exited = once(child, 'exit');
  await reapPids([pid], 'stubborn');
  const [, signal] = await exited;
  assert.equal(alive(pid), false);
  assert.equal(signal, 'SIGKILL');
});

test('[Z-542] 进程组长被收掉时，同组里不理 SIGTERM 的后代也没了', async () => {
  const leaderCode = [
    'process.on("SIGTERM",()=>{});',
    'const {spawn}=require("node:child_process");',
    `const g=spawn(process.execPath,["-e",${JSON.stringify(marked('grand', STUBBORN))}],{stdio:"ignore"});`,
    'process.stdout.write(String(g.pid)+"\\n");',
    'setInterval(()=>{},1000);',
  ].join('');
  const leader = ownGroup('leader', leaderCode);
  const leaderPid = leader.pid;
  assert.ok(leaderPid !== undefined && leaderPid > 1);
  const stdout = leader.stdout;
  assert.ok(stdout !== null);
  const chunk = await once(stdout, 'data');
  const grand = Number(Buffer.concat(chunk).toString('utf8').trim());
  assert.ok(Number.isInteger(grand) && grand > 1);
  await reapPids([leaderPid], 'leader');
  assert.equal(alive(leaderPid), false);
  assert.equal(alive(grand), false);
});

test('[Z-542] 测试进程失败退出后，已经记下的进程号也不在了', () => {
  const reapHref = new URL('../../src/core/reap.js', import.meta.url).href;
  const script = [
    `import { closeReaper, trackPid, reaperPid } from ${JSON.stringify(reapHref)};`,
    'import { spawn } from "node:child_process";',
    `const child = spawn(process.execPath, ["-e", ${JSON.stringify(marked('orphan', STUBBORN))}], { detached: true, stdio: "ignore" });`,
    'child.unref();',
    'await Promise.race([trackPid(child.pid, "stubborn"), new Promise((resolve) => process.once("beforeExit", resolve))]);',
    'const side = reaperPid(); console.log(child.pid + " " + side); closeReaper(); process.exit(1);',
  ].join('\n');
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(result.status, 1, result.stderr);
  const [childText, sideText] = result.stdout.trim().split(' ');
  const childPid = Number(childText);
  const sidePid = Number(sideText);
  assert.ok(Number.isInteger(childPid) && childPid > 1);
  assert.ok(Number.isInteger(sidePid) && sidePid > 1);
  assert.equal(untilDead(childPid), true, `目标还在：${childPid}`);
  assert.equal(untilDead(sidePid), true, `收尾进程还在：${sidePid}`);
});
