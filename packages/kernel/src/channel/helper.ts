// 路线 A′ 的辅助程序启动转发（08 第 9.2 节 start_helper ↔ helper_started；06b 第 2.2 节）。
// 授权实验 X0-02 有结论之前，外壳对 start_helper 一律回 ok:false、error 为 “unsupported”，这里把它认成 unsupported，
// 和真的启动失败（failed）分开；真正的启动由外壳做，这里只负责发请求、按序号收结果。
// 口令（secret）是一次性密钥：只写进管道，不记日志，也不放进任何结果或报告。
import { HELPER_UNSUPPORTED_ERROR, type RunMode, type ServiceToShell, type ShellToService } from '@product/protocol';

export type HelperOutcome =
  | { kind: 'started'; pid?: number }
  | { kind: 'unsupported' }                    // 外壳明说不支持（授权实验未结论）
  | { kind: 'failed'; error: string }          // 外壳试了没起来；error 是外壳给的原因码
  | { kind: 'unavailable' };                   // 没有外壳可问：单独运行、输入已关闭

export type HelperStarted = Extract<ShellToService, { type: 'helper_started' }>;

export interface HelperRequestsOptions {
  mode: RunMode;
  /** 写一条管道消息（标准输出）；只在桌面模式用。 */
  send(message: ServiceToShell): void;
}

export class HelperRequests {
  readonly #opts: HelperRequestsOptions;
  readonly #pending = new Map<number, (outcome: HelperOutcome) => void>();
  #seq = 0;
  #closed = false;

  constructor(opts: HelperRequestsOptions) {
    this.#opts = opts;
  }

  start(port: number, secret: string): Promise<HelperOutcome> {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError('port 要在 1 至 65535 之间');
    if (secret.length === 0) throw new RangeError('secret 不能为空');
    if (this.#closed || this.#opts.mode !== 'desktop') return Promise.resolve({ kind: 'unavailable' });
    this.#seq += 1;
    const id = this.#seq;
    const outcome = new Promise<HelperOutcome>((resolve) => {
      this.#pending.set(id, resolve);
    });
    this.#opts.send({ type: 'start_helper', id, port, secret });
    return outcome;
  }

  /** 外壳回的结果；序号不认识（已结束、编造的）返回 false。 */
  onHelperStarted(message: HelperStarted): boolean {
    const resolve = this.#pending.get(message.id);
    if (resolve === undefined) return false;
    this.#pending.delete(message.id);
    if (message.ok) resolve(message.pid === undefined ? { kind: 'started' } : { kind: 'started', pid: message.pid });
    else if (message.error === HELPER_UNSUPPORTED_ERROR) resolve({ kind: 'unsupported' });
    else resolve({ kind: 'failed', error: message.error ?? 'unknown' });
    return true;
  }

  /** 这个序号发出过请求、现在已经结束：外壳迟到或重复的回话，不是编造的。 */
  isLate(id: number): boolean {
    return Number.isInteger(id) && id >= 1 && id <= this.#seq && !this.#pending.has(id);
  }

  /** 输入关了（外壳不在了）：等着的按不可用结束，之后都不可用。 */
  inputClosed(): void {
    this.#closed = true;
    for (const resolve of this.#pending.values()) resolve({ kind: 'unavailable' });
    this.#pending.clear();
  }
}
