// The following shall not be reported: TypeScript I brought it with me.JSON Parsing, regular.exec Single as, logic is not, subprocesses of array parameters, notes and commands mentioned in strings
import { execFile, spawn } from 'node:child_process';
import ts from 'typescript';

export function readJson(text: string): unknown {
  const parsed = ts.parseConfigFileTextToJson('x.json', text);
  const source = ts.parseJsonText('x.json', text);
  return [parsed, source];
}

export const match = /abc/.exec('abc');
export const stringified = JSON.stringify({ a: 1 });

const value: unknown = 1;
export const n = value as number;
export const negated = !n;
export const both = !(n > 1) && !match;
export const options = { shell: false };
export const roles = { shell: ['protocol'], ui: ['client'] };

export function runGit(dir: string, command: string): void {
  execFile('git', ['-C', dir, 'status']);
  spawn(command, ['--version'], { shell: false });
}

// @Note ts-ignore or as unknown as Just talking about rules, not instructions.
export const note = '// @ts-ignore 写在字符串里不是指令';
export const template = `// @ts-expect-error ${n}`;
/* Shows a block comment in the middle @ts-nocheck That's not a word either.*/
export const anything = ['any', 'unknown'];
export const many = anything.length;
