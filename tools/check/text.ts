// check:text (11) Section 3.2: Sanitation of warehouse-wide text files -UTF-8 None BOM Line Break LF There's a line change at the end, there's no blank at the end.
// No zero width and two-way control characters (hidden content). Binary files are not checked. No exemption.
import fs from 'node:fs';
import path from 'node:path';
import { isBinary } from './lib/files.js';
import type { CheckDefinition, RawFinding } from './lib/report.js';
import { main } from './lib/run.js';

const RULE = 'check:text';
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u061C\uFEFF]/g;

// The first one doesn't match.UTF-8 bytes; -1. Super long code, proxy area, excess U+10FFFF It's not in line.
function firstInvalidUtf8(bytes: Uint8Array): number {
  let i = 0;
  while (i < bytes.length) {
    const lead = bytes[i] ?? 0;
    if (lead < 0x80) {
      i += 1;
      continue;
    }
    let extra: number;
    let min: number;
    if (lead >= 0xc2 && lead <= 0xdf) [extra, min] = [1, 0x80];
    else if (lead >= 0xe0 && lead <= 0xef) [extra, min] = [2, 0x800];
    else if (lead >= 0xf0 && lead <= 0xf4) [extra, min] = [3, 0x10000];
    else return i;
    let code = lead & (0x3f >> extra);
    for (let k = 1; k <= extra; k++) {
      const next = bytes[i + k];
      if (next === undefined || (next & 0xc0) !== 0x80) return i;
      code = (code << 6) | (next & 0x3f);
    }
    if (code < min || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return i;
    i += extra + 1;
  }
  return -1;
}

function lineOfByte(bytes: Uint8Array, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset; i++) if (bytes[i] === 0x0a) line += 1;
  return line;
}

export function checkTextFile(file: string, bytes: Uint8Array): RawFinding[] {
  const found: RawFinding[] = [];
  const add = (line: number, col: number, message: string, hint: string): void => {
    found.push({ rule: RULE, file, line, col, message, hint });
  };
  let start = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    add(1, 1, '文件开头有 BOM', '存成不带 BOM 的 UTF-8');
    start = 3;
  }
  const invalid = firstInvalidUtf8(bytes.subarray(start));
  if (invalid >= 0) {
    add(lineOfByte(bytes, start + invalid), 1, '不是有效的 UTF-8', '用 UTF-8 重新存这个文件');
    return found;
  }
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes.subarray(start));
  const lines = text.split('\n');
  const crLine = lines.findIndex((line) => line.includes('\r'));
  if (crLine >= 0) add(crLine + 1, (lines[crLine] ?? '').indexOf('\r') + 1, '换行用了 CR（CRLF 或单独的 CR）', '换行改成 LF');
  if (text.length > 0 && !text.endsWith('\n')) add(lines.length, (lines.at(-1) ?? '').length + 1, '文件末尾没有换行', '末尾加一个换行');
  lines.forEach((raw, i) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const trailing = /[^\S\r\n]+$/.exec(line);
    if (trailing !== null) add(i + 1, trailing.index + 1, '行尾有空白', '删掉行尾的空格、制表符或全角空格');
    for (const match of line.matchAll(INVISIBLE)) {
      const code = (match[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
      add(i + 1, match.index + 1, `有看不见的字符 U+${code}（零宽或双向控制字符）`, '删掉它；确实要用就写成 \\u 转义');
    }
  });
  return found;
}

export const check: CheckDefinition = {
  name: 'text',
  rules: [RULE],
  run(ctx) {
    const found: RawFinding[] = [];
    for (const file of ctx.files) {
      const bytes = fs.readFileSync(path.join(ctx.root, file));
      if (!isBinary(file, bytes)) found.push(...checkTextFile(file, bytes));
    }
    return found;
  },
};

if (import.meta.main) process.exitCode = await main(check);
