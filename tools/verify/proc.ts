// 跑子进程（参数数组，CR-02）并收齐输出；verify、check、test 共用。
import { spawn } from 'node:child_process';

export interface ProcResult { code: number; output: string }

// echo 为 true 时边跑边把输出转到本进程的标准输出（测试这种跑得久的步骤用）。
// 去掉 NODE_TEST_CONTEXT：它在时，子进程里的 node --test 会当自己是别人的子测试，不按给的报告器输出。
export function runProcess(command: string, args: readonly string[], options: { cwd: string; echo?: boolean }): Promise<ProcResult> {
  const env = { ...process.env };
  delete env['NODE_TEST_CONTEXT'];
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], { cwd: options.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    const take = (text: string): void => {
      output += text;
      if (options.echo === true) process.stdout.write(text);
    };
    child.stdout.setEncoding('utf8').on('data', take);
    child.stderr.setEncoding('utf8').on('data', take);
    child.on('error', reject);
    child.on('close', (code) => resolve({ code: code ?? 1, output }));
  });
}

// 运行号：本地时间到毫秒，用在 out/reports/ 下的文件名里。
export function makeRunId(now: Date = new Date()): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
}
