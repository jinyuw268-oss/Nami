// append Errors while whole batch is not written (contracts It's...JournalAppendError), with the code name that stops when writing failed, exit code (01 Section 6.5).
import type { JournalAppendError, JournalRejectReason } from '@product/contracts';
import type { Blocked } from './screen.js';

/** This machine service is withdrawn when the execution record is not entered; defined as protocol..the pipe module,The shell and the service are in the same position.(01 I'm sorry 6.5 Section,08 I'm sorry 9.5 Section). */
export { JOURNAL_WRITE_FAILED } from '@product/protocol';

export class AppendError extends Error implements JournalAppendError {
  override readonly name = 'JournalAppendError';
  readonly reason: JournalRejectReason;

  constructor(reason: JournalRejectReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

/** Event data contains saved keys (01 Section 6.5 step 6): whole batch rejected, write queue to another blocked- Yes.secret.leak_blocked. */
export class SecretBlocked extends AppendError {
  readonly blocked: readonly Blocked[];

  constructor(blocked: readonly Blocked[]) {
    const where = blocked.map((b) => `${b.data.slot ?? '?'} 在 ${b.data.eventType ?? '?'} 的 ${b.data.fieldPath ?? '?'}`).join('；');
    super('secret', `事件数据里有已保存的密钥（${where}），整批拒绝`);
    this.blocked = blocked;
  }
}

export const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));
