// 写入失败的约定（01 第 6.5 节末段；08 第 9.5 节 D-13）：本机服务写不进执行记录时以退出码 74 退出，
// 管道消息 `failed` 的码是 journal_write_failed。两个值由 protocol 的管道模块定义（A2，JOURNAL_WRITE_FAILED），这里只拿来判断（退出码按 protocol 的 classifyServiceExit 分类）。
// 外壳靠退出码认，`failed` 行写不出也无妨。
import { classifyServiceExit, JOURNAL_WRITE_FAILED, type FailedCode } from '@product/protocol';

export function isWriteFailure(exitCode: number | null, failedCode: FailedCode | undefined): boolean {
  return classifyServiceExit(exitCode) === 'write_failed' || failedCode === JOURNAL_WRITE_FAILED.code;
}
