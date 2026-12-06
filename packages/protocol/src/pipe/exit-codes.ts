// 本机服务进程的退出码（08 第 9.5 节退出码表）。
// 和 `JOURNAL_WRITE_FAILED`（74，在 handshake.ts）放在同一处：本机服务的入口（K）用它定退出，外壳（H）用它认退出，
// 两边都从这里引，不各写一份数字。
import { JOURNAL_WRITE_FAILED, type FailedCode } from './handshake.js';

/**
 * 本机服务只用这四个退出码：
 * ok 0：正常退出（收到 stop、SIGTERM，或单独运行时输入 stop）；
 * failed 1：其他启动失败（握手失败、内核拒绝启动；管道上 failed 的码是 internal 或 bad_arguments 以外的握手失败码）；
 * badArguments 2：启动参数不对（bad_arguments）；
 * writeFailed 74：执行记录写入失败（journal_write_failed，借用 sysexits 的 EX_IOERR）。
 */
export const SERVICE_EXIT = Object.freeze({ ok: 0, failed: 1, badArguments: 2, writeFailed: JOURNAL_WRITE_FAILED.exitCode } as const);

/**
 * 外壳按退出码分的四种（08 第 9.5 节）：
 * normal（0）：不重启；
 * start_failed（1、2）：按一次启动失败计数，照退避重启，连续 5 次后弹“重新启动 / 退出”；
 * write_failed（74）：不按退避重启，直接弹“重新启动 / 退出”；
 * unexpected：其余的码，以及被信号结束没有退出码（null），按意外退出，照退避重启。
 * 0 在外壳没发 stop 时算不算意外，是外壳自己的判断，这里只回答“退出码属于哪一种”。
 */
export type ServiceExitKind = 'normal' | 'start_failed' | 'write_failed' | 'unexpected';

export function classifyServiceExit(code: number | null): ServiceExitKind {
  switch (code) {
    case SERVICE_EXIT.ok: return 'normal';
    case SERVICE_EXIT.failed:
    case SERVICE_EXIT.badArguments: return 'start_failed';
    case SERVICE_EXIT.writeFailed: return 'write_failed';
    default: return 'unexpected';
  }
}

/** 管道上 `failed` 的码对应的退出码：bad_arguments 是 2，journal_write_failed 是 74，其余都是 1（08 第 9.5 节）。 */
export function serviceExitCodeFor(code: FailedCode): number {
  switch (code) {
    case 'bad_arguments': return SERVICE_EXIT.badArguments;
    case JOURNAL_WRITE_FAILED.code: return SERVICE_EXIT.writeFailed;
    default: return SERVICE_EXIT.failed;
  }
}
