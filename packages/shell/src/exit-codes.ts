// The exit code for this service process. Four yards and "any of them" are in the same room.protocol (SERVICE_EXIT, classifyServiceExit)
// Here's the only text that's written in the log and the state. The treatment of the shell: write_failed (74) Stopped "reactivate/ quit"; start_failed (1,2) Counted by the failure of the start, and avoided re-launching,
// Five consecutive times after the same box; normal It's not in the shell.stop The shell itself is then judged as an accidental exit.protocol Just the answer code, whatever the shell has not hair.stop).
import { classifyServiceExit, SERVICE_EXIT } from '@product/protocol';

/** The exit code, the reason for the log and the state; the unknown code is only the number.*/
export function describeExitCode(code: number | null): string {
  switch (classifyServiceExit(code)) {
    case 'normal': return `本机服务自己退出了（退出码 ${SERVICE_EXIT.ok}）`;
    case 'start_failed': return code === SERVICE_EXIT.badArguments ? `启动参数不对（退出码 ${SERVICE_EXIT.badArguments}）` : `本机服务启动失败（退出码 ${SERVICE_EXIT.failed}）`;
    case 'write_failed': return `执行记录写不进去（退出码 ${SERVICE_EXIT.writeFailed}）`;
    case 'unexpected': return `退出码 ${code ?? 'null'}`;
  }
}
