// 提交说明的解析与校验（11 第 3.2 节 check:commit，第 10.3 节的固定写法）：
// 首行“<范围>: <一句话>”（冒号全角半角都行）、不超过 72 个字符（一个汉字算一个）、第二行空、
// 四行以“为什么：”“验证：”“影响：”“测试改动：”开头（另有可选的“大改动：”）。续行算进上一节，到空行或下一个关键字为止。
// git 自己生成的 Merge、Revert 说明不查。# 开头的注释行和剪刀线以下的内容不算（编辑器里的说明文件会带）。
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

// “已获用户同意：<日期、一句话>”：要有日期，日期之外还要有话。
export function hasConsent(text: string): boolean {
  const rest = /已获用户同意[:：]([^\n]*)/.exec(text)?.[1];
  if (rest === undefined) return false;
  const date = DATE.exec(rest);
  return date !== null && rest.replace(date[0], '').replace(/[\s,，、;；:：.。]/g, '').length >= 2;
}

// 改检查脚本、豁免清单的同意：用户“已获用户同意：<日期、一句话>”
// 或架构师“已获架构师同意：<日期>，<台账或裁决编号>”（编号如，让人查得到依据）。
export function hasApproval(text: string): boolean {
  if (hasConsent(text)) return true;
  const rest = /已获架构师同意[:：]([^\n]*)/.exec(text)?.[1];
  return rest !== undefined && DATE.test(rest) && LEDGER_ID.test(rest);
}

export function citedDigests(text: string): string[] {
  return [...text.matchAll(/digest\s+([0-9a-f]{8})(?![0-9a-zA-Z])/g)].map((match) => match[1] ?? '');
}
