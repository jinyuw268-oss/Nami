// 不是信封、不是事实库、不是密钥库的都不报。
import { spawn } from 'node:child_process';

export const exitCode = 'journal_write_failed';
export const words = 'the journal records events';
export const select = 'SELECT * FROM events';
export const position = { seq: 3, headSeq: 3 };
export const digest = { hash: 'ab', size: 2 };

interface Tool { use(name: string): void; findByDigest(d: string): void }
export function run(tool: Tool): void {
  tool.use('x');
  tool.findByDigest('d');
  const child = spawn('true', []);
  child.stdout.on('data', () => undefined);
  const stdout = 'just a name';
  const process = { stdout };
  void process.stdout;
}
