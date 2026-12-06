// 桌面模式的启动口令关口（08 第 9.2 节）：标准输入的第一行必须是 boot，5 秒内没收到、第一行不是 boot、
// 输入先关了，都算没有口令，服务以 boot_secret_missing 退出。口令只在这里交出一次，不进日志、不进错误信息。
import type { Clock } from '@product/contracts';
import { BOOT_TIMEOUT_MS, parseShellToServiceLine } from '@product/protocol';

export type BootFailureReason = 'timeout' | 'input_closed' | 'not_boot' | 'unreadable_line';
export type BootOutcome =
  | { ok: true; bootSecret: string }
  | { ok: false; failure: 'boot_secret_missing'; reason: BootFailureReason };

export class BootGate {
  readonly #clock: Clock;
  readonly #timeoutMs: number;
  readonly #abort = new AbortController();
  #settle: ((outcome: BootOutcome) => void) | undefined;
  #result: BootOutcome | undefined;

  constructor(clock: Clock, timeoutMs: number = BOOT_TIMEOUT_MS) {
    this.#clock = clock;
    this.#timeoutMs = timeoutMs;
  }

  /** 开始计时并等结果；只能调一次。 */
  wait(): Promise<BootOutcome> {
    if (this.#settle !== undefined) throw new Error('BootGate.wait 只能调一次');
    const outcome = new Promise<BootOutcome>((resolve) => {
      this.#settle = resolve;
    });
    // void：结果经上面的 promise 交出；sleep 因本关口自己 abort 而拒绝是正常结束，别的原因拒绝是缺陷，让它成为未处理的拒绝。
    void this.#clock.sleep(this.#timeoutMs, this.#abort.signal).then(
      () => this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'timeout' }),
      (error: unknown) => {
        if (!this.#abort.signal.aborted) throw error;
      },
    );
    return outcome;
  }

  /** 标准输入的第一行。 */
  firstLine(line: string): void {
    const parsed = parseShellToServiceLine(line);
    if (!parsed.ok) return this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'unreadable_line' });
    if (parsed.value.type !== 'boot') return this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'not_boot' });
    this.#finish({ ok: true, bootSecret: parsed.value.bootSecret });
  }

  /** 第一行太长，当作读不懂。 */
  unreadable(): void {
    this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'unreadable_line' });
  }

  inputClosed(): void {
    this.#finish({ ok: false, failure: 'boot_secret_missing', reason: 'input_closed' });
  }

  /** 结果出来之前是 undefined；出来后同步可读，给“这一块里后面的行还要不要处理”用。 */
  get result(): BootOutcome | undefined {
    return this.#result;
  }

  #finish(outcome: BootOutcome): void {
    if (this.#result !== undefined) return;
    if (this.#settle === undefined) throw new Error('BootGate 要先调 wait');
    this.#result = outcome;
    this.#abort.abort(new Error('启动口令关口已结束'));
    this.#settle(outcome);
  }
}
