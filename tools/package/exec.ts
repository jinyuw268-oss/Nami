// 打包与安装工具跑子进程的唯一入口：参数数组，不经 shell（CR-02）；退出码非 0 不抛错，由调用方判断（CR-06）。
import { execFile } from 'node:child_process';

export interface RunResult { code: number; stdout: string; stderr: string }
export interface RunOptions { cwd?: string; env?: NodeJS.ProcessEnv }

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(command, [...args], { maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error === null) return resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) });
      // 程序起不来（找不到、没有执行权限）时 error.code 是字符串，把原因并进 stderr，退出码记 1。
      const spawnFailure = typeof error.code === 'string' ? `${error.message}\n` : '';
      return resolve({ code: typeof error.code === 'number' ? error.code : 1, stdout: String(stdout), stderr: `${String(stderr)}${spawnFailure}` });
    });
  });
}
