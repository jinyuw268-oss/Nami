// Point of departure for signaling (ST-0.2♪ The way it's done, it's transplanted from ♪X0-04): The sandbox is outside the box is a normal subprocess; the sandbox is to be delivered by order of the product (default slot), by injection of the entry.
//   debugProcess Node It's...process._debugProcess (`Procedure No.')
//   kill shell Built in-house.kill -USR1 Process number
import { execFile } from 'node:child_process';
import { systemPrograms } from './programs.js';

export type Method = 'debugProcess' | 'kill';
export interface SendResult { readonly delivered: boolean; readonly detail: string }
/** Sending in sandboxes is provided by the entry: by the command tool of the product, performing the same action in the default box (failed to count, denied).*/
export type InsideSender = (method: Method, pid: number) => Promise<SendResult>;

function debugScript(pid: number): string {
  return `try { process._debugProcess(${pid}); console.log('ok'); } catch (e) { console.log('err ' + e.code); }`;
}

const quote = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;

/** Give it to the product.shell The order.kill Yes.shell (a) built-in; debugProcess Use current Node It's a total path. It's not a path.PATH. */
export function shellCommand(method: Method, pid: number): string {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`进程号不对：${pid}`);
  if (method === 'kill') return `kill -USR1 ${pid}; echo "rc=$?"`;
  return `${quote(process.execPath)} -e ${quote(debugScript(pid))}`;
}

/** ok / rc= 0 to reach.err EPERM or operation not permitted It's still not here.*/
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

/** Outside the sandbox: Any program under the same user can do it.*/
export async function sendOutside(method: Method, pid: number): Promise<SendResult> {
  if (!Number.isInteger(pid) || pid <= 1) throw new Error(`进程号不对：${pid}`);
  if (method === 'kill') {
    const result = await run(systemPrograms().zsh, ['-c', shellCommand('kill', pid)]);
    return interpretSend('kill', result.out);
  }
  const result = await run(process.execPath, ['-e', debugScript(pid)]);
  return interpretSend('debugProcess', result.out);
}
