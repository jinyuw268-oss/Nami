// 第一层工具的错误：带 06b 第 13.1 节的错误码（ExecToolErrorCode，含后台进程满额的 process_limit），工具层把它映射成 ToolOutcome.error 或 tool.call_failed.error.kind。
import type { ExecToolErrorCode } from '@product/contracts';
import type { BlobRef } from '@product/protocol';

/** 契约的错误码全集；原先本地补的 process_limit 已进契约（一并），别名留着只为不动导出。 */
export type ExecErrorCode = ExecToolErrorCode;

export class ExecToolError extends Error {
  readonly code: ExecErrorCode;
  /** 启动失败时，失败前已经收到的输出（已存进大块内容）；后台进程写 computer.process_exited 要用。 */
  readonly output?: BlobRef;
  /** 包装进程中途没了（sandbox_wrapper_lost）时：已经收掉的孤儿个数，和没能收掉的（只报告）；原样进 tool.call_failed（04 第 5.7 节）。 */
  readonly reaped?: number;
  readonly leftovers?: readonly { pid: number; command: string }[];

  constructor(code: ExecErrorCode, message: string, output?: BlobRef, effects: { reaped?: number; leftovers?: readonly { pid: number; command: string }[] } = {}) {
    super(message);
    this.name = 'ExecToolError';
    this.code = code;
    if (output !== undefined) this.output = output;
    if (effects.reaped !== undefined) this.reaped = effects.reaped;
    if (effects.leftovers !== undefined) this.leftovers = effects.leftovers;
  }
}
