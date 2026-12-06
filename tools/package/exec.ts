// Single entry for the tool running process: argument array, without shell (CR-02; exit code is not 0, without error, as judged by the caller (CR-06).
import { execFile } from 'node:child_process';

export interface RunResult { code: number; stdout: string; stderr: string }
export interface RunOptions { cwd?: string; env?: NodeJS.ProcessEnv }

export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    execFile(command, [...args], { maxBuffer: 64 * 1024 * 1024, ...options }, (error, stdout, stderr) => {
      if (error === null) return resolve({ code: 0, stdout: String(stdout), stderr: String(stderr) });
      // When the program does not start (not found, no enforcement permission)error.code It's a string. Put the cause in line.stderr, exit code 1.
      const spawnFailure = typeof error.code === 'string' ? `${error.message}\n` : '';
      return resolve({ code: typeof error.code === 'number' ? error.code : 1, stdout: String(stdout), stderr: `${String(stderr)}${spawnFailure}` });
    });
  });
}
