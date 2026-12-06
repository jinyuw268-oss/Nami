// 本机服务进程的退出码的说法（08 第 9.5 节）。四个码和“属于哪一种”都在 protocol（SERVICE_EXIT、classifyServiceExit）
// 这里只管写进日志和状态里的原因文字。外壳的处理：write_failed（74）停下弹“重新启动 / 退出”；start_failed（1、2）按启动失败计数、照退避重启，
// 连续 5 次后弹同一个框；normal（0）在外壳没发 stop 时由外壳自己判为意外退出（protocol 只回答码属于哪一种，不管外壳发没发 stop）。
import { classifyServiceExit, SERVICE_EXIT } from '@product/protocol';

/** 退出码的说法，写进日志和状态里的原因；不认识的码只报数字。 */
export function describeExitCode(code: number | null): string {
  switch (classifyServiceExit(code)) {
    case 'normal': return `本机服务自己退出了（退出码 ${SERVICE_EXIT.ok}）`;
    case 'start_failed': return code === SERVICE_EXIT.badArguments ? `启动参数不对（退出码 ${SERVICE_EXIT.badArguments}）` : `本机服务启动失败（退出码 ${SERVICE_EXIT.failed}）`;
    case 'write_failed': return `执行记录写不进去（退出码 ${SERVICE_EXIT.writeFailed}）`;
    case 'unexpected': return `退出码 ${code ?? 'null'}`;
  }
}
