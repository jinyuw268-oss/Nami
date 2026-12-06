// Check sample of scripts (11 Section 3.1): tools/check/fixtures/- Your name.pass/, fail/...the line of reporting "expect:"Rule number,"
// Comma-separated lines in one line; documents that cannot be commented on are in sample root directories expect.json Rillon: {)findings": [{ file, line, rule }] }.
// Understatement, overstatement is a failure, so it's a matter of number.
import fs from 'node:fs';
import path from 'node:path';
import { listFiles } from './files.js';
import { isRecord, readJsonFile } from './json.js';
import type { Finding } from './report.js';

export interface Expected { file: string; line: number; rule: string }

const RULE = '[A-Za-z][\\w-]*(?::[\\w-]+)?';
const MARKER = new RegExp(`expect:\\s*(${RULE}(?:\\s*,\\s*${RULE})*)`);

export function collectExpectations(fixtureRoot: string): Expected[] {
  const expected: Expected[] = [];
  const decoder = new TextDecoder();
  for (const file of listFiles(fixtureRoot)) {
    if (file === 'expect.json') continue;
    decoder.decode(fs.readFileSync(path.join(fixtureRoot, file))).split('\n').forEach((text, i) => {
      const rules = MARKER.exec(text)?.[1];
      for (const rule of rules === undefined ? [] : rules.split(',')) expected.push({ file, line: i + 1, rule: rule.trim() });
    });
  }
  if (fs.existsSync(path.join(fixtureRoot, 'expect.json'))) {
    const list = readJsonFile(fixtureRoot, 'expect.json').value['findings'];
    for (const item of Array.isArray(list) ? list : []) {
      if (!isRecord(item) || typeof item['file'] !== 'string' || typeof item['line'] !== 'number' || typeof item['rule'] !== 'string') {
        throw new Error(`${fixtureRoot}/expect.json 的条目要有 file、line、rule`);
      }
      expected.push({ file: item['file'], line: item['line'], rule: item['rule'] });
    }
  }
  return expected;
}

function keyOf(item: { file: string; line: number; rule: string }): string {
  return `${item.file}\t${item.line}\t${item.rule}`;
}

export function compareWithExpected(expected: readonly Expected[], findings: readonly Finding[]): { missing: Expected[]; unexpected: Finding[] } {
  const remaining = new Map<string, number>();
  for (const item of expected) remaining.set(keyOf(item), (remaining.get(keyOf(item)) ?? 0) + 1);
  const unexpected: Finding[] = [];
  for (const finding of findings) {
    const left = remaining.get(keyOf(finding)) ?? 0;
    if (left > 0) remaining.set(keyOf(finding), left - 1);
    else unexpected.push(finding);
  }
  const missing: Expected[] = [];
  for (const item of expected) {
    const left = remaining.get(keyOf(item)) ?? 0;
    if (left > 0) {
      missing.push(item);
      remaining.set(keyOf(item), left - 1);
    }
  }
  return { missing, unexpected };
}

// For the assertion: a line that allows you to see which one is missing directly in the failed output, which one is missing.
export function describeMismatch(result: { missing: Expected[]; unexpected: Finding[] }): string {
  return [
    ...result.missing.map((e) => `漏报 ${e.file}:${e.line} ${e.rule}`),
    ...result.unexpected.map((f) => `多报 ${f.file}:${f.line}:${f.col} ${f.rule} ${f.message}`),
  ].join('\n');
}
