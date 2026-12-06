// Runs process (parameter array, CR-02) and collect output; verify, check, test Shared.
import { spawn } from 'node:child_process';

export interface ProcResult { code: number; output: string }

// echo Yes true The time runs and transfers the output to the standard output of the process (testing this long-run step).
// Get rid of it.NODE_TEST_CONTEXT: In time, in the subprocess node --test They'll be someone else's subtests, not press the reporter.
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

// Run No.: Local time to millisecond, in out/reports/In the name of the document.
export function makeRunId(now: Date = new Date()): string {
  const pad = (value: number, width = 2): string => String(value).padStart(width, '0');
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${pad(now.getMilliseconds(), 3)}`;
}
