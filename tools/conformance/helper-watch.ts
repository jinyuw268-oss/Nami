// 常驻日志流 sandbox-watch 的驱动（06b 第 6.5 节）：起它、等它报好、收它打到标准输出的 WatchedDenial、停它。
// 标准输出只有 WatchedDenial；生命周期（ready、error）是标准错误上的一行 JSON。
// 系统日志流在机器忙、别处成批出拒绝时会悄悄丢记录（实测：每个 log stream 各丢各的，没有任何“丢了”的提示），
// 所以“等 N 秒没来”分不清迟到和丢了。fence 用一条新标记的拒绝当栅栏：同一来源的记录按顺序到，栅栏到了，之前的要么已到、要么丢了。
// 系统日志这一档只是尽力而为；两个减少丢失的办法先登记不做：
// TODO(P1-19-2) sandbox-watch 起两条 log stream、按记录去重合并（两条各丢各的）。
// TODO(P1-19-3) sandbox-watch 读 log stream 和写标准输出分到两个线程，中间放有界队列（写慢时读不停）。
import { spawn, spawnSync, type ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { parseJsonObject, type JsonRecord } from '../check/lib/json.js';
import { trackPid } from '@product/testkit';
import { childPids, makeRunId, until } from './helper.js';

/** sandbox-watch 没交出 log stream 就退出了；code 是它的退出码（69 = 流不可用，06b 第 6.5 节）。 */
export class WatchExited extends Error {
  readonly code: number | null;
  constructor(code: number | null, message: string) {
    super(message);
    this.code = code;
  }
}

export interface WatchHandle {
  pid: number;
  /** log stream 子进程号：ready 那一行报的，或者（不等 ready 时）从进程表读的。 */
  logPid: number;
  records: JsonRecord[];
  stderrLines: string[];
  /** 等到 pick 选出的记录够 count 条，最多 ms 毫秒；返回选出的（可能不够）。 */
  waitFor(pick: (record: JsonRecord) => boolean, count: number, ms: number): Promise<JsonRecord[]>;
  /** 每 300 毫秒触发一条带新运行号的拒绝，直到读到其中一条；读到返回 true，limitMs 内一条都没读到返回 false。 */
  fence(file: string, limitMs?: number): Promise<boolean>;
  /** 发 SIGTERM，等它退出，返回退出码。 */
  stop(): Promise<number | null>;
  exited: Promise<number | null>;
}

function lines(stream: Readable, onLine: (line: string) => void): void {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    buffer += chunk;
    let at = buffer.indexOf('\n');
    while (at >= 0) {
      onLine(buffer.slice(0, at));
      buffer = buffer.slice(at + 1);
      at = buffer.indexOf('\n');
    }
  });
}

/** 不经包装程序，直接用 sandbox-exec 读一个被拒的文件，规则的拒绝带 tag。file 要已存在。 */
export function denyRead(tag: string, file: string): void {
  const profile = `(version 1)(allow default)(deny file-read-data (literal "${file}") (with message "${tag}"))`;
  spawnSync('sandbox-exec', ['-p', profile, 'cat', file], { stdio: 'ignore' });
}

function asRecord(where: string, line: string): JsonRecord | undefined {
  const parsed = parseJsonObject(where, line);
  return parsed.ok ? parsed.doc.value : undefined;
}

/**
 * awaitReady 为真时等 ready 行（流确实通了，sandbox-watch 自检没等到会自己以 69 退出）；
 * 为假时只等它起好 log stream 子进程（从进程表读），给只管起停、不管记录的用例：自检记录同样会被系统丢掉。
 */
export async function startWatch(helper: string, awaitReady = true): Promise<WatchHandle> {
  const child: ChildProcessByStdio<null, Readable, Readable> = spawn(helper, ['sandbox-watch'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const records: JsonRecord[] = [];
  const stderrLines: string[] = [];
  const exited = new Promise<number | null>((resolve) => { child.once('exit', (code) => { resolve(code); }); });
  lines(child.stdout, (line) => {
    const record = asRecord('sandbox-watch stdout', line);
    if (record !== undefined) records.push(record);
  });
  const ready = new Promise<number>((resolve, reject) => {
    lines(child.stderr, (line) => {
      stderrLines.push(line);
      const event = asRecord('sandbox-watch stderr', line);
      if (awaitReady && event?.['watch'] === 'ready' && typeof event['logPid'] === 'number') resolve(event['logPid']);
    });
    // 不等：只是让“没报 ready 就退出”尽早拒绝 ready，退出码另由 exited 交出
    void exited.then((code) => {
      reject(new WatchExited(code, `sandbox-watch 没报 ready 就退出了（退出码 ${String(code)}）：${stderrLines.join(' | ')}`));
    });
    if (!awaitReady) {
      // 不等：查到子进程就交出，查不到（卡死兜底到了）就拒绝；它先退出时上面那条已经拒绝了
      void until(() => childPids(child.pid ?? 0).length > 0 || child.exitCode !== null).then((found) => {
        const [logPid] = childPids(child.pid ?? 0);
        if (found && logPid !== undefined) resolve(logPid);
        else reject(new Error(`sandbox-watch 没起 log stream：${stderrLines.join(' | ')}`));
      });
    }
  });
  let logPid: number;
  try {
    logPid = await ready;
    // 测试进程被硬杀时 after 不跑。sandbox-watch 忽略终止时，独立收尾进程从断掉的管道得知并收掉整组，log stream 也在组里。
    if ((child.pid ?? 0) > 1) await trackPid(child.pid ?? 0, 'sandbox-watch');
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await exited;
    throw error;
  }
  return {
    pid: child.pid ?? 0, logPid, records, stderrLines, exited,
    async waitFor(pick, count, ms) {
      for (let waited = 0; ; waited += 50) {
        const picked = records.filter(pick);
        if (picked.length >= count || waited >= ms) return picked;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    async fence(file, limitMs = 60_000) {
      const tags = new Set<string>();
      const begun = Date.now();
      while (Date.now() - begun < limitMs) {
        const tag = makeRunId();
        tags.add(tag);
        denyRead(tag, file);
        for (let waited = 0; waited < 300; waited += 50) {
          if (records.some((record) => tags.has(String(record['runId'])))) return true;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      return false;
    },
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      return await exited;
    },
  };
}
