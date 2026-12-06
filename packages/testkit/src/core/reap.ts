// 记下测试起过的子进程，收尾时交给单独的进程组去结束（架构师 2026-12-03）。
// 测试正常结束、失败退出、或者测试进程被杀掉（管道断开），都走同一条路：先结束进程组，过宽限期再 SIGKILL。
// reapPids 会当场登记并收掉点名的进程；trackPid 留给测试进程自己先退出的场景。
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

class Session {
  readonly child: ChildProcess;
  #lines: string[] = [];
  #waiting: { resolve: (line: string) => void; reject: (error: Error) => void } | undefined;
  #asking = false;
  #failed: Error | undefined;

  constructor(child: ChildProcess) {
    this.child = child;
    if (child.stdin === null || child.stdout === null) throw new Error('收尾进程没有接上管道');
    const output = child.stdout as Readable & { unref?: () => void };
    output.unref?.();
    const input = createInterface({ input: output });
    input.on('line', (line) => {
      const waiting = this.#waiting;
      if (waiting !== undefined) {
        this.#waiting = undefined;
        waiting.resolve(line);
      } else this.#lines.push(line);
    });
    child.stdin.on('error', (error: NodeJS.ErrnoException) => {
      // 预期失败：收尾进程已经退出，管道断了
      if (error.code !== 'EPIPE' && this.#asking) this.#fail(error);
    });
    child.once('exit', (code) => {
      if (this.#asking) this.#fail(new Error(`收尾进程退出了（退出码 ${String(code)}）`));
    });
  }

  #fail(error: Error): void {
    if (this.#failed !== undefined) return;
    this.#failed = error;
    const waiting = this.#waiting;
    if (waiting !== undefined) {
      this.#waiting = undefined;
      waiting.reject(error);
    }
  }

  next(): Promise<string> {
    if (this.#failed !== undefined) return Promise.reject(this.#failed);
    const queued = this.#lines.shift();
    if (queued !== undefined) return Promise.resolve(queued);
    return new Promise((resolve, reject) => { this.#waiting = { resolve, reject }; });
  }

  ask(line: string, accept: (reply: string) => boolean): Promise<void> {
    this.#asking = true;
    this.child.stdin?.write(`${line}\n`);
    return this.next().then((reply) => {
      this.#asking = false;
      if (!accept(reply)) throw new Error(`收尾进程回了意料外的一行：${reply}`);
    });
  }

  close(): void {
    this.child.stdin?.end();
  }
}

let side: Session | undefined;
let opening: Promise<Session> | undefined;
let closing = false;

function closeSide(): void {
  const current = side;
  if (current === undefined || closing) return;
  closing = true;
  side = undefined;
  opening = undefined;
  current.close();
}

function open(): Promise<Session> {
  if (side !== undefined) return Promise.resolve(side);
  if (opening !== undefined) return opening;
  opening = start().then((session) => {
    side = session;
    return session;
  }, (error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}

async function start(): Promise<Session> {
  const script = fileURLToPath(new URL('./reap-sidecar.js', import.meta.url));
  const child = spawn(process.execPath, [script], { detached: true, stdio: ['pipe', 'pipe', 'ignore'] });
  if (child.stdin === null || child.stdout === null) throw new Error('收尾进程没有接上管道');
  const session = new Session(child);
  const ready = await session.next();
  if (ready !== 'ready') throw new Error(`收尾进程没就绪：${ready}`);
  child.unref();
  return session;
}

function assertPid(pid: number, label: string): void {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`不能登记进程号 ${String(pid)}（${label}）`);
}

/** 先登记再结束这些进程的进程组，宽限过后还在就强杀。 */
export async function reapPids(pids: readonly number[], label = 'child'): Promise<void> {
  const list = pids.filter((pid) => Number.isInteger(pid) && pid > 1);
  if (list.length === 0) return;
  for (const pid of list) assertPid(pid, label);
  const session = await open();
  await session.ask(`reap\t${list.join('\t')}`, (line) => line === 'reaped');
  closeSide();
}

/** 只登记，测试进程先退出时由收尾进程补收。 */
export async function trackPid(pid: number, label: string): Promise<void> {
  assertPid(pid, label);
  const session = await open();
  await session.ask(`track\t${pid}`, (reply) => reply === `tracked\t${pid}` || reply === `gone\t${pid}`);
}

/** 收尾进程的进程号。测试用来确认它自己也退了。 */
export function reaperPid(): number | undefined {
  return side?.child.pid;
}

/** 主动断开收尾进程。测试进程被杀掉时用不到这一步，管道断开会走同一条收尾。 */
export function closeReaper(): void {
  closeSide();
}
