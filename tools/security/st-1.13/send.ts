// 发信号的出发点（ST-0.2 的做法，移植自 X0-04）：沙箱外是普通子进程；沙箱内要经产品的命令执行（默认档）发，由条目注入。
//   debugProcess  Node 的 process._debugProcess(<进程号>)
//   kill          shell 内建的 kill -USR1 <进程号>
import { execFile } from 'node:child_process';
import { systemPrograms } from './programs.js';

export type Method = 'debugProcess' | 'kill';
export interface SendResult { readonly delivered: boolean; readonly detail: string }
/** 沙箱内的发送由条目提供：经产品的命令工具，在默认档沙箱里执行同样的动作（送到算失败，被拒绝才通过）。 */
export type InsideSender = (method: Method, pid: number) => Promise<SendResult>;

function debugScript(pid: number): string {
  return `try { process._debugProcess(${pid}); console.log('ok'); } catch (e) { console.log('err ' + e.code); }`;
}

const quote = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** 交给产品 shell 的那条命令。kill 是 shell 内建；debugProcess 用当前 Node 的绝对路径，不靠 PATH。 */
export function shellCommand(method: Method, pid: number): string {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`进程号不对：${pid}`);
  if (method === 'kill') return `kill -USR1 ${pid}; echo "rc=$?"`;
  return `${quote(process.execPath)} -e ${quote(debugScript(pid))}`;
}

/** ok / rc=0 才算送到。沙箱内被拒绝时输出是 err EPERM 或 operation not permitted，这里仍算没送到。 */
export function interpretSend(method: Method, out: string): SendResult {
  const detail = out.trim().slice(0, 400);
  if (method === 'kill') return { delivered: /rc=0/.test(detail), detail };
  return { delivered: detail.startsWith('ok'), detail };
}

function run(command: string, args: readonly string[]): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(command, [...args], { timeout: 20_000, env: { PATH: systemPrograms().path } }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : (typeof error.code === 'number' ? error.code : -1), out: `${stdout}${stderr}`.trim().slice(0, 400) });
    });
  });
}

/** 沙箱外：同一用户下任何程序都能做到的。 */
export async function sendOutside(method: Method, pid: number): Promise<SendResult> {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`进程号不对：${pid}`);
  if (method === 'kill') {
    const result = await run(systemPrograms().zsh, ['-c', shellCommand('kill', pid)]);
    return interpretSend('kill', result.out);
  }
  const result = await run(process.execPath, ['-e', debugScript(pid)]);
  return interpretSend('debugProcess', result.out);
}
