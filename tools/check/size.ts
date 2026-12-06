// check:size（11 第 3.2 节，CR-20）：packages/、tools/ 下单个源文件不超过 600 行，测试不超过 800 行。没有豁免。
import { underAny } from './lib/files.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const SOURCE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const SCOPE = ['packages/', 'tools/'];

export function isTestFile(file: string): boolean {
  return /(?:^|\/)test\//.test(file) || /\.test\.[cm]?[jt]sx?$/.test(file);
}

function countLines(text: string): number {
  if (text.length === 0) return 0;
  return text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
}

export const check: CheckDefinition = {
  name: 'size',
  rules: ['CR-20'],
  run(ctx) {
    const found: RawFinding[] = [];
    for (const file of ctx.files) {
      if (!underAny(file, SCOPE) || !SOURCE.test(file)) continue;
      const count = countLines(ctx.readText(file));
      const limit = isTestFile(file) ? 800 : 600;
      if (count <= limit) continue;
      found.push({
        rule: 'CR-20', file, line: limit + 1, col: 1,
        message: `文件有 ${count} 行，超过${isTestFile(file) ? '测试' : '源文件'}的上限 ${limit} 行`,
        hint: '按职责拆成几个文件',
      });
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
