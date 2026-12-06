// sandbox-watch Substitute: One node Script, press `sandbox-watch`The agreement for the sub-order is a standard error-playing cycle, a record-keeping in the standard output.
// The records are placed in the queue file and then sent to the double.SIGUSR2 Let it hit the line, so the test will decide when to arrive, not the timing.
import fs from 'node:fs';
import path from 'node:path';
import type { WatchedDenial } from '@product/contracts';
import { tempDir } from './fixtures.js';

export type FakeWatchMode = 'ok' | 'fail69' | 'fail69-once' | 'silent' | 'exit-after-ready';

export interface FakeWatch {
  /** It's a script path that can be started by the Auxiliary Program.*/
  helper: string;
  /** It was activated several times.*/
  starts(): number;
  /** Put a record in the queue; then send it SIGUSR2 I'm just calling.*/
  queue(record: WatchedDenial): void;
  cleanup(): void;
}

export function fakeWatch(mode: FakeWatchMode): FakeWatch {
  const scratch = tempDir('watch');
  const dir = scratch.dir;
  const helper = path.join(dir, 'fake-helper');
  const script = `#!${process.execPath}
const fs = process.getBuiltinModule('node:fs');
const dir = ${JSON.stringify(dir)};
const mode = ${JSON.stringify(mode)};
if (process.argv[2] !== 'sandbox-watch') process.exit(2);
fs.appendFileSync(dir + '/starts.log', 'x\\n');
const n = fs.readFileSync(dir + '/starts.log', 'utf8').split('\\n').length - 1;
const say = (value) => process.stderr.write(JSON.stringify(value) + '\\n');
if (mode === 'fail69' || (mode === 'fail69-once' && n === 1)) { say({ watch: 'error', message: '日志流不可用' }); process.exit(69); }
process.on('SIGTERM', () => process.exit(0));
process.on('SIGUSR2', () => {
  const queue = dir + '/queue.ndjson';
  const lines = fs.readFileSync(queue, 'utf8').split('\\n').filter((line) => line !== '');
  fs.writeFileSync(queue, '');
  for (const one of lines) process.stdout.write(one + '\\n');
});
// 信号处理都装好以后才报就绪：测试收到就绪就会发信号
if (mode !== 'silent') say({ watch: 'ready', logPid: 1, ms: 5 });
if (mode === 'exit-after-ready' && n === 1) setTimeout(() => process.exit(1), 50);
setTimeout(() => {}, 1e9);
`;
  fs.writeFileSync(helper, script, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, 'starts.log'), '');
  fs.writeFileSync(path.join(dir, 'queue.ndjson'), '');
  return {
    helper,
    starts: () => fs.readFileSync(path.join(dir, 'starts.log'), 'utf8').split('\n').length - 1,
    queue: (record) => { fs.appendFileSync(path.join(dir, 'queue.ndjson'), `${JSON.stringify(record)}\n`); },
    cleanup: scratch.cleanup,
  };
}
