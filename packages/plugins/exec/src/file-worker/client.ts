// 本机服务这一侧的文件工作进程会话（06 第 3.2 节）：一个已经启动的沙箱进程（stdio 为 channel），按行 JSON 来回。
// 工作进程起来先发 { ready: true }；之后一问一答，用 id 对上。进程没了（崩溃、被停、边界变了被换掉）时，手上没回的请求都以 io_error 回，
// 不重试：重做一次写、删可能做两遍。输出和错误输出都要读干净，否则管道写满会把工作进程卡住。
import type { FsOp, FsOpResult, SandboxedProcess } from '@product/contracts';
import { parseJson } from '@product/protocol';
import { encodeLine, workerReadySchema, workerResponseSchema, type WorkerPhase, type WorkerRequest } from './wire.js';

/** 留着给报错用的错误输出尾巴。 */
const STDERR_TAIL_BYTES = 2048;

type Settle = (result: FsOpResult) => void;

function gone(message: string): FsOpResult {
  return { ok: false, error: 'io_error', message };
}

/** 这一次操作作废了：signal.reason 写为什么（超时、取消）；工作进程照常留着。 */
export function cutOff(signal: AbortSignal): FsOpResult {
  return { ok: false, error: 'io_error', message: `这次文件操作作废了（${String(signal.reason)}）；它可能已经做了，也可能没做` };
}

/** 现在作废了没有。写成函数：signal 会在等待中途变，不能让类型收窄沿用等待之前的判断。 */
function isCut(signal: AbortSignal): boolean {
  return signal.aborted;
}

/** signal 触发时兑现；不触发就一直挂着。 */
export function whenAborted(signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => { resolve(); }, { once: true });
  });
}

export class FileWorkerSession {
  readonly #process: SandboxedProcess;
  readonly #writer: WritableStreamDefaultWriter<Uint8Array>;
  readonly #pending = new Map<number, Settle>();
  readonly #ready: Promise<boolean>;
  readonly #finished: Promise<void>;
  #markReady: (ok: boolean) => void = () => undefined;
  #nextId = 1;
  #stderrTail = '';
  #exitNote = '输出已结束';
  #why: string | undefined;

  constructor(process: SandboxedProcess) {
    this.#process = process;
    const stdin = process.stdin;
    if (stdin === undefined) throw new TypeError('文件工作进程要用 channel 方式启动（有标准输入）');
    this.#writer = stdin.getWriter();
    this.#ready = new Promise<boolean>((resolve) => { this.#markReady = resolve; });
    // 三路都读到头；exited 有人接（永不拒绝，启动失败也是它的一种结果）
    // 三路都收尾以后才宣布会话作废：进程退出前写出的最后几条响应可能还在管道里，不能被“已退出”抢先
    this.#finished = Promise.all([this.#pumpOut(), this.#pumpErr(), this.#watchExit()]).then(() => { this.#fail(this.#reason(this.#exitNote)); });
  }

  /** 进程已经没了、或已知它不再可用。 */
  get dead(): boolean {
    return this.#why !== undefined;
  }

  /** 进程完全收尾（输出读完、退出结果落定）；从不拒绝。 */
  get finished(): Promise<void> {
    return this.#finished;
  }

  /**
 * 发一个请求，等它的响应；进程没了就回 io_error。signal 触发时这一次作废：还没发出去的不发，
 * 已经发出去的不再等，迟到的响应丢掉；工作进程照常留着，按到达的先后接着做后面的。
*/
  async call(workspace: string, op: FsOp, signal?: AbortSignal, phase?: WorkerPhase): Promise<FsOpResult> {
    if (signal !== undefined && isCut(signal)) return cutOff(signal);
    const cut = signal === undefined ? undefined : whenAborted(signal).then(() => cutOff(signal));
    const ready = await (cut === undefined ? this.#ready : Promise.race([this.#ready, cut]));
    if (typeof ready !== 'boolean') return ready;
    // 两个同时落定时 race 取先排上的那个：发之前再看一眼，作废了就不发
    if (signal !== undefined && isCut(signal)) return cutOff(signal);
    if (!ready) return gone(this.#reason('没有起来'));
    if (this.#why !== undefined) return gone(this.#why);
    const id = this.#nextId;
    this.#nextId += 1;
    const answered = new Promise<FsOpResult>((resolve) => { this.#pending.set(id, resolve); });
    const request: WorkerRequest = { id, workspace, op, ...(phase === undefined ? {} : { phase }) };
    try {
      await this.#writer.write(new TextEncoder().encode(encodeLine(request)));
    } catch (error) {
      // 写不进去：进程已经不收了；这一个和手上别的请求一起按进程没了处理
      this.#fail(this.#reason(`写不进去（${error instanceof Error ? error.message : String(error)}）`));
    }
    if (cut === undefined) return answered;
    const settled = await Promise.race([answered, cut]);
    this.#pending.delete(id);
    return settled;
  }

  /** 正常收工：关输入，工作进程读到结尾自己退出；它不退就按启动时定的宽限停掉。 */
  async close(): Promise<void> {
    try {
      await this.#writer.close();
    } catch {
      // 预期失败：输入已经关了或进程已经没了；下面的 stop 兜底
      this.#fail(this.#reason('关闭时进程已不在'));
    }
    await this.#process.stop();
    await this.#finished;
  }

  #reason(what: string): string {
    const tail = this.#stderrTail.trim();
    return `文件工作进程${what}${tail === '' ? '' : `：${tail}`}`;
  }

  /** 这个会话再也不能用了：手上没回的请求都回 io_error。 */
  #fail(message: string): void {
    this.#why ??= message;
    this.#markReady(false);
    for (const [id, settle] of this.#pending) {
      this.#pending.delete(id);
      settle(gone(this.#why));
    }
  }

  async #pumpOut(): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';
    let first = true;
    const line = (text: string): void => {
      if (text.trim() === '') return;
      if (first) {
        first = false;
        // 第一行必须是 ready；不是就当它起不来
        if (parseJson(text, workerReadySchema).ok) this.#markReady(true);
        else this.#fail(this.#reason(`第一行不是 ready：${text.slice(0, 200)}`));
        return;
      }
      const checked = parseJson(text, workerResponseSchema);
      // 不认得的行丢掉（没有 id 没法回给谁）
      if (!checked.ok) return;
      const settle = this.#pending.get(checked.value.id);
      if (settle === undefined) return;
      this.#pending.delete(checked.value.id);
      settle(checked.value.result);
    };
    try {
      for await (const chunk of this.#process.stdout) {
        buffer += decoder.decode(chunk, { stream: true });
        for (let at = buffer.indexOf('\n'); at >= 0; at = buffer.indexOf('\n')) {
          line(buffer.slice(0, at));
          buffer = buffer.slice(at + 1);
        }
      }
    } catch (error) {
      this.#fail(this.#reason(`输出读不下去（${error instanceof Error ? error.message : String(error)}）`));
    }
    line(buffer + decoder.decode());
  }

  async #pumpErr(): Promise<void> {
    const decoder = new TextDecoder();
    try {
      for await (const chunk of this.#process.stderr) {
        this.#stderrTail = (this.#stderrTail + decoder.decode(chunk, { stream: true })).slice(-STDERR_TAIL_BYTES);
      }
    } catch (error) {
      this.#stderrTail += `（错误输出读不下去：${error instanceof Error ? error.message : String(error)}）`;
    }
  }

  async #watchExit(): Promise<void> {
    // exited 永不拒绝：启动失败（沙箱没能建起来）是其中一种结果
    const ended = await this.#process.exited;
    if (ended.kind === 'setup_failed') this.#exitNote = `没能启动（${ended.error.message}）`;
    else this.#exitNote = `已退出（退出码 ${ended.exitCode === null ? '无' : String(ended.exitCode)}${ended.signal === null ? '' : `，信号 ${ended.signal}`}）`;
  }
}
