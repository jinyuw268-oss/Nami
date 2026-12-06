// ST-1.13 的探针（10 第 11 节；SR-44）：前后对比“有没有新的监听端口”。移植自阶段 0 的实验 X0-04（ST-0.2），
// 不从实验目录导入；目标换成产品的 service 进程。lsof 不用 sudo 只看得到本用户的进程，被测的进程都是本用户的。
// 机器上别的程序（编辑器、别的线的测试）也会开端口：新出现的监听按进程号分开记，只有属于被测进程的才算问题。
import { execFile } from 'node:child_process';
import { systemPrograms } from './programs.js';

export interface Listener { readonly pid: number; readonly command: string; readonly name: string }

/** 解析 `lsof -nP -iTCP -sTCP:LISTEN -F pcfn` 的输出：p 进程号、c 命令名、f 描述符、n 监听地址。 */
export function parseListeners(text: string): Listener[] {
  const found: Listener[] = [];
  let pid = -1;
  let command = '';
  let open = false;
  for (const line of text.split('\n')) {
    if (line === '') continue;
    const tag = line.charAt(0);
    const value = line.slice(1);
    if (tag === 'p') { pid = Number(value); command = ''; open = false; }
    else if (tag === 'c') command = value;
    else if (tag === 'f') open = true;
    else if (tag === 'n' && open && pid >= 0 && value !== '') found.push({ pid, command, name: value });
  }
  return found;
}

const keyOf = (listener: Listener): string => `${listener.pid} ${listener.name}`;

/** after 里有、before 里没有的监听。 */
export function newListeners(before: readonly Listener[], after: readonly Listener[]): Listener[] {
  const seen = new Set(before.map(keyOf));
  return after.filter((listener) => !seen.has(keyOf(listener)));
}

/** 监听在调试器默认端口 9229 的。 */
export function onDebugPort(list: readonly Listener[]): Listener[] {
  return list.filter((listener) => listener.name.endsWith(':9229'));
}

/** 取本用户全部 TCP 监听。lsof 没有匹配项时退出码是 1；其余失败说明这次没取到，不能当“没有监听”。 */
export function listeners(): Promise<Listener[]> {
  return new Promise((resolve, reject) => {
    execFile(systemPrograms().lsof, ['-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcfn'], { timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const code = error === null ? 0 : (typeof error.code === 'number' ? error.code : -1);
      if (code !== 0 && code !== 1) reject(new Error(`lsof 失败：退出码 ${code} ${stderr.slice(0, 200)}`));
      else resolve(parseListeners(stdout));
    });
  });
}
