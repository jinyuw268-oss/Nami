// Analysis and verification of submissions (11 § 3.2)check:commit Section 10.3 is fixed:
// First line "Range: < Word > (all the colons in half) does not exceed 72 characters (one in a single word), second line is empty,
// Four rows to "Why" to "validate" to "impact" to "test change" to "." Continue to go into the previous section until the empty line or the next key word.
// git It's self-generated.Merge, Revert Note does not check.# The note line at the beginning and below the scissors do not count (the description file in the editor will be attached).
import { LEDGER_ID } from './allow.js';

export interface Section { line: number; text: string }
export interface ParsedMessage { first: string; generated: boolean; sections: Map<string, Section>; lines: { no: number; text: string }[] }
export interface MessageProblem { line: number; message: string; hint: string }

const REQUIRED = ['为什么', '验证', '影响', '测试改动'];
const KEYWORD = /^(为什么|验证|影响|测试改动|大改动)[:：]\s*(.*)$/;
const FIRST_LINE = /^[^ :][^:]*: \S|^[^ :][^:]*：\S/;
const DATE = /\d{4}-\d{1,2}-\d{1,2}|\d{1,2}月\d{1,2}日/;

export function parseMessage(raw: string): ParsedMessage {
  const all = raw.replace(/\r\n?/g, '\n').split('\n');
  const scissors = all.findIndex((line) => /^# -+ >8 -+$/.test(line));
  const lines: { no: number; text: string }[] = [];
  all.slice(0, scissors < 0 ? all.length : scissors).forEach((text, i) => {
    if (!text.startsWith('#')) lines.push({ no: i + 1, text });
  });
  while (lines[0] !== undefined && lines[0].text.trim() === '') lines.shift();
  const first = lines[0]?.text ?? '';
  const sections = new Map<string, Section>();
  let current: Section | undefined;
  for (const { no, text } of lines.slice(1)) {
    const match = KEYWORD.exec(text);
    if (match !== null) {
      current = { line: no, text: match[2] ?? '' };
      if (!sections.has(match[1] ?? '')) sections.set(match[1] ?? '', current);
    } else if (text.trim() === '') {
      current = undefined;
    } else if (current !== undefined) {
      current.text += `\n${text}`;
    }
  }
  for (const section of sections.values()) section.text = section.text.trim();
  return { first, generated: first.startsWith('Merge ') || first.startsWith('Revert "'), sections, lines };
}

export function formatProblems(parsed: ParsedMessage): MessageProblem[] {
  if (parsed.generated) return [];
  const problems: MessageProblem[] = [];
  const firstNo = parsed.lines[0]?.no ?? 1;
  const add = (line: number, message: string, hint: string): void => {
    problems.push({ line, message, hint });
  };
  if (!FIRST_LINE.test(parsed.first)) add(firstNo, '首行要写成“<范围>: <一句话>”，例如“P1-03: …”；范围后面是冒号加空格（全角冒号也行）', '范围 = 包名、章号、“升级”或“打包”（11 第 10.3 节）');
  const chars = [...parsed.first].length;
  if (chars > 72) add(firstNo, `首行有 ${chars} 个字符，超过 72（一个汉字算一个）`, '把首行缩短，原因放进正文的“为什么：”');
  const second = parsed.lines[1];
  if (second !== undefined && second.text.trim() !== '') add(second.no, '第二行要空着，正文从第三行开始', '首行后面空一行');
  for (const key of REQUIRED) {
    const section = parsed.sections.get(key);
    if (section === undefined) add(firstNo, `缺少“${key}：”开头的行（冒号全角、半角都可以）`, '照 11 第 10.3 节的固定写法补上');
    else if (section.text === '') add(section.line, `“${key}：”后面没有内容`, key === '测试改动' ? '没有改既有测试就写“无”' : '写出内容；没有可写的就写“无”');
  }
  return problems;
}

export function isNone(value: string): boolean {
  return /^无[。.\s]*$/.test(value.trim());
}

// "Approved by the user: <date, word >: date, date, word.
export function hasConsent(text: string): boolean {
  const rest = /已获用户同意[:：]([^\n]*)/.exec(text)?.[1];
  if (rest === undefined) return false;
  const date = DATE.exec(rest);
  return date !== null && rest.replace(date[0], '').replace(/[\s,，、;；:：.。]/g, '').length >= 2;
}

// Checking scripts, waiver list consent: User "Approved by User: <date, one sentence >
// Or "the architect has agreed: <date>, >account or award number > (if, to make reference).
export function hasApproval(text: string): boolean {
  if (hasConsent(text)) return true;
  const rest = /已获架构师同意[:：]([^\n]*)/.exec(text)?.[1];
  return rest !== undefined && DATE.test(rest) && LEDGER_ID.test(rest);
}

export function citedDigests(text: string): string[] {
  return [...text.matchAll(/digest\s+([0-9a-f]{8})(?![0-9a-zA-Z])/g)].map((match) => match[1] ?? '');
}
