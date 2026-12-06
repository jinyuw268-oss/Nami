// Writing failed agreements (01 Section 6.5, end;08 Section 9.5 D-13: This service exits by exit code 74 when it does not enter the execution record.
// Pipe Message `failed`The code is...journal_write_failed...two values by protocol, and then click the A2, JOURNAL_WRITE_FAILED This is the only way to judge.protocol It's...classifyServiceExit Classification)
// The shell is a withdrawal code.`failed`It's okay to write.
import { classifyServiceExit, JOURNAL_WRITE_FAILED, type FailedCode } from '@product/protocol';

export function isWriteFailure(exitCode: number | null, failedCode: FailedCode | undefined): boolean {
  return classifyServiceExit(exitCode) === 'write_failed' || failedCode === JOURNAL_WRITE_FAILED.code;
}
