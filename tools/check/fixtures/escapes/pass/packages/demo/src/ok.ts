// 不应报的写法：TypeScript 自带的 JSON 解析、正则的 exec、单个 as、逻辑非、数组参数的子进程、注释和字符串里提到的指令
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

// 注释里提到 @ts-ignore 或 as unknown as 只是在讲规则，不是指令
export const note = '// @ts-ignore 写在字符串里不是指令';
export const template = `// @ts-expect-error ${n}`;
/* 块注释中间出现 @ts-nocheck 这个词也不算 */
export const anything = ['any', 'unknown'];
export const many = anything.length;
