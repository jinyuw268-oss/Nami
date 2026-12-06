// Document Work Process Session on this side of the machine service (06 Section 3.2): A sandbox process has been initiated (stdio Yes channel) Press Line JSON Back and forth.
// Work start first {ready: true};and then ask and answer, and use id When the process is gone, the unrecovered requests are made.io_error I'm not sure.
// Do not try again: repeat it once, delete it twice. Both the output and the wrong output are to be read clean, otherwise the pipe will be filled with work.
import type { FsOp, FsOpResult, SandboxedProcess } from '@product/contracts';
import { parseJson } from '@product/protocol';
import { encodeLine, workerReadySchema, workerResponseSchema, type WorkerPhase, type WorkerRequest } from './wire.js';

/** Keep the wrong output tail for the wrong account.*/
const STDERR_TAIL_BYTES = 2048;

type Settle = (result: FsOpResult) => void;

function gone(message: string): FsOpResult {
  return { ok: false, error: 'io_error', message };
}

/** This operation is obsolete: signal.reason Write why (overtime, cancel); keep the work process as usual.*/
export function cutOff(signal: AbortSignal): FsOpResult {
  return { ok: false, error: 'io_error', message: `这次文件操作作废了（${String(signal.reason)}）；它可能已经做了，也可能没做` };
}

/** Now it's dead. It's written in a function: signal It's waiting for the change of course, not letting the kind narrow down to the judgement before it waits.*/
function isCut(signal: AbortSignal): boolean {
  return signal.aborted;
}

/** signal Pay when you trigger; hang without trigger.*/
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
    // I'm going to read all three.exited Someone answered.
    // The last few responses written before the process exits may be in the pipeline and cannot be pre-empted by "exited"
    this.#finished = Promise.all([this.#pumpOut(), this.#pumpErr(), this.#watchExit()]).then(() => { this.#fail(this.#reason(this.#exitNote)); });
  }

  /** Process is gone, or it is known it is no longer available.*/
  get dead(): boolean {
    return this.#why !== undefined;
  }

  /** Process is completely closed (out of output, exit results are set); never refused.*/
  get finished(): Promise<void> {
    return this.#finished;
  }

  /**
 * Send a request, wait for it to respond; the process will be returned when it is gone.io_error.signal The first time I was in the car, I was in the car, and I was in the car, and I was in the car.
 * The late responses are dropped; the work process is kept as usual, and then the later ones are done in the order of arrival.
*/
  async call(workspace: string, op: FsOp, signal?: AbortSignal, phase?: WorkerPhase): Promise<FsOpResult> {
    if (signal !== undefined && isCut(signal)) return cutOff(signal);
    const cut = signal === undefined ? undefined : whenAborted(signal).then(() => cutOff(signal));
    const ready = await (cut === undefined ? this.#ready : Promise.race([this.#ready, cut]));
    if (typeof ready !== 'boolean') return ready;
    // Two at once.race First one on the line: look before you go, and you don't have to.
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
      // It's not written: the process is closed; this one, along with the other requests, is processed without process.
      this.#fail(this.#reason(`写不进去（${error instanceof Error ? error.message : String(error)}）`));
    }
    if (cut === undefined) return answered;
    const settled = await Promise.race([answered, cut]);
    this.#pending.delete(id);
    return settled;
  }

  /** Normal close: off input, work process reads to end and exits; it stops without retreating to the start-up limit.*/
  async close(): Promise<void> {
    try {
      await this.#writer.close();
    } catch {
      // Expected failure: Inputs are closed or process is gone; below stop Bottom of the pocket.
      this.#fail(this.#reason('关闭时进程已不在'));
    }
    await this.#process.stop();
    await this.#finished;
  }

  #reason(what: string): string {
    const tail = this.#stderrTail.trim();
    return `文件工作进程${what}${tail === '' ? '' : `：${tail}`}`;
  }

  /** This session is no longer useful: all requests returned with no answer.io_error. */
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
        // The first line must be ready- I'm not just saying it doesn't work.
        if (parseJson(text, workerReadySchema).ok) this.#markReady(true);
        else this.#fail(this.#reason(`第一行不是 ready：${text.slice(0, 200)}`));
        return;
      }
      const checked = parseJson(text, workerResponseSchema);
      // I don't know what to do.id Who can't be returned?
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
    // exited Never reject: Failed to activate (sandboxes were not built) is one of the results
    const ended = await this.#process.exited;
    if (ended.kind === 'setup_failed') this.#exitNote = `没能启动（${ended.error.message}）`;
    else this.#exitNote = `已退出（退出码 ${ended.exitCode === null ? '无' : String(ended.exitCode)}${ended.signal === null ? '' : `，信号 ${ended.signal}`}）`;
  }
}
