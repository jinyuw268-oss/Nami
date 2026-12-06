// append 整批不写时的错误（contracts 的 JournalAppendError），与写入失败即停的代码名、退出码（01 第 6.5 节）。
import type { JournalAppendError, JournalRejectReason } from '@product/contracts';
import type { Blocked } from './screen.js';

/** 写不进执行记录时本机服务以它退出；定义在 protocol 的管道模块，外壳和本机服务同引一处（01 第 6.5 节，08 第 9.5 节）。 */
export { JOURNAL_WRITE_FAILED } from '@product/protocol';

export class AppendError extends Error implements JournalAppendError {
  override readonly name = 'JournalAppendError';
  readonly reason: JournalRejectReason;

  constructor(reason: JournalRejectReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

/** 事件数据里有已保存的密钥（01 第 6.5 节第 6 步）：整批拒绝，写入队列另写 blocked 里的 secret.leak_blocked。 */
export class SecretBlocked extends AppendError {
  readonly blocked: readonly Blocked[];

  constructor(blocked: readonly Blocked[]) {
    const where = blocked.map((b) => `${b.data.slot ?? '?'} 在 ${b.data.eventType ?? '?'} 的 ${b.data.fieldPath ?? '?'}`).join('；');
    super('secret', `事件数据里有已保存的密钥（${where}），整批拒绝`);
    this.blocked = blocked;
  }
}

export const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));
