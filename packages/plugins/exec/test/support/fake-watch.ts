// sandbox-watch 的替身：一个 node 脚本，按 `sandbox-watch` 子命令的约定在标准错误打生命周期行、在标准输出打记录。
// 记录由测试往队列文件里放、再给替身发 SIGUSR2 让它把队列里的都打出来（信号不排队，所以一次放够再发一次），所以“什么时候到”由测试说了算，不靠计时。
import fs from 'node:fs';
import path from 'node:path';
import type { WatchedDenial } from '@product/contracts';
import { tempDir } from './fixtures.js';

export type FakeWatchMode = 'ok' | 'fail69' | 'fail69-once' | 'silent' | 'exit-after-ready';

export interface FakeWatch {
  /** 可以当“辅助程序”启动的脚本路径。 */
  helper: string;
  /** 它被启动过几次。 */
  starts(): number;
  /** 往队列里放一条记录；之后给它发 SIGUSR2 才打出来。 */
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
