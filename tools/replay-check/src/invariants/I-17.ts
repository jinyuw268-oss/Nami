// I-17 密钥不进记录（01 第 10 节；10 的 SR-52、SR-53；11 第 6.2 节）：用已知的假密钥（testkit 的 fakeSecret()，由 --secrets 给）跑一遍，
// 记录全文、文本类大块内容里都检索不到它。查三处：
// ① 每条事件的整个信封：所有字符串值和对象的键（含 data、corr、actor 等）；
// ② 拆在两段输出之间的：同一次调用同一部件的 model.output_delta、同一次工具调用同一路的 tool.output_delta 按到达顺序接起来再查，只报跨了两段以上的（整段在一条里的①已经报了）；
// ③ 文本类大块内容（text/*、JSON 一类）：事件 blobs 引用的、<来源>/blobs/sha256/ab/cd/<摘要> 里读得到的文件；图片之类的二进制不查，读不到的不报（导出默认不带）。
// 没有假密钥（没给 --secrets）就是没查：返回 undefined，报 not_checked，验收算失败。
// 日志、导出文件、报告、夹具服务器记下的发往模型服务的请求不在记录里：测试脚手架用这里导出的 scanTexts 查，那几处各是一段文字。
// 报告会存档、进日志，所以违规信息只写“第几个密钥、在哪条事件哪个字段”，不写密钥本身，也不写它的片段；键里带密钥的，路径里换成固定的代称。
// 假密钥怎么从 --secrets 到这里：01、11 都没写文件格式，暂定一行一个（parseSecretsFile）；record.ts 要在 VerifyRecord 加 secrets，由 verify.ts 读文件填，见交接说明。
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { VerifyRecord } from '../../record.js';
import type { Violation } from '../../verify-report.js';

/** --secrets 文件：一行一个假密钥，空行和行尾的回车忽略。 */
export function parseSecretsFile(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/\r$/, '')).filter((line) => line !== '');
}

const TEXT_MIME = /^(?:text\/|application\/(?:json|x-ndjson|xml|javascript|yaml)\b|[^;]*\+(?:json|xml)\b)/;

function blobFile(root: string, hash: string): string {
  return path.join(root, 'blobs', 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
}

/** 文字里含哪几个密钥（下标，从 0 起）。 */
function secretsIn(text: string, secrets: readonly string[]): number[] {
  return secrets.flatMap((secret, index) => (text.includes(secret) ? [index] : []));
}

/** 一段文字里每个密钥出现的位置 [起, 止)。 */
function spans(text: string, secrets: readonly string[]): { secret: number; start: number; end: number }[] {
  const found: { secret: number; start: number; end: number }[] = [];
  secrets.forEach((secret, index) => {
    for (let at = text.indexOf(secret); at >= 0; at = text.indexOf(secret, at + 1)) found.push({ secret: index, start: at, end: at + secret.length });
  });
  return found;
}

/** 给人看的字段路径；键里带密钥的换成固定的代称。 */
function keyPath(parent: string, key: string, secrets: readonly string[]): string {
  const safe = secretsIn(key, secrets).length > 0 ? '<含密钥的键>' : key;
  return parent === '' ? safe : `${parent}.${safe}`;
}

function walk(value: unknown, where: string, secrets: readonly string[], hit: (secret: number, where: string) => void): void {
  if (typeof value === 'string') {
    for (const secret of secretsIn(value, secrets)) hit(secret, where === '' ? '（整条）' : where);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${where}[${index}]`, secrets, hit));
  } else if (isPlainObject(value)) {
    for (const [key, item] of Object.entries(value)) {
      const child = keyPath(where, key, secrets);
      for (const secret of secretsIn(key, secrets)) hit(secret, child);
      walk(item, child, secrets, hit);
    }
  }
}

const field = (value: unknown, key: string): unknown => (isPlainObject(value) ? value[key] : undefined);

/** 输出片段：model.output_delta 按（调用、部件），tool.output_delta 按（工具调用、哪一路），返回流的标识和这一段的文字。 */
function streamOf(event: EventEnvelope): { id: string; text: string } | undefined {
  if (event.type === 'model.output_delta') {
    const text = field(field(event.data, 'text'), 'modelText');
    return typeof text === 'string' ? { id: `model:${String(field(event.data, 'callId'))}:${String(field(event.data, 'part'))}`, text } : undefined;
  }
  if (event.type === 'tool.output_delta') {
    const text = field(event.data, 'text');
    return typeof text === 'string' ? { id: `tool:${String(field(event.data, 'toolCallId'))}:${String(field(event.data, 'stream'))}`, text } : undefined;
  }
  return undefined;
}

function splitViolations(events: readonly EventEnvelope[], secrets: readonly string[]): Violation[] {
  const streams = new Map<string, { text: string; ends: { seq: number; end: number }[] }>();
  for (const event of events) {
    const piece = streamOf(event);
    if (piece === undefined) continue;
    const stream = streams.get(piece.id) ?? { text: '', ends: [] };
    stream.text += piece.text;
    stream.ends.push({ seq: event.seq, end: stream.text.length });
    streams.set(piece.id, stream);
  }
  const violations: Violation[] = [];
  for (const stream of streams.values()) {
    for (const { secret, start, end } of spans(stream.text, secrets)) {
      const first = stream.ends.find((piece) => piece.end > start);
      const last = stream.ends.find((piece) => piece.end >= end);
      if (first === undefined || last === undefined || first.seq === last.seq) continue;
      violations.push({ seq: last.seq, message: `第 ${secret + 1} 个密钥拆在第 ${first.seq} 条到第 ${last.seq} 条的输出片段之间`, basis: [first.seq] });
    }
  }
  return violations;
}

function blobViolations(record: VerifyRecord, secrets: readonly string[]): Violation[] {
  const violations: Violation[] = [];
  const reported = new Set<string>();
  const needles = secrets.map((secret) => Buffer.from(secret, 'utf8'));
  for (const event of record.events) {
    for (const ref of event.blobs ?? []) {
      if (reported.has(ref.hash) || !TEXT_MIME.test(ref.mime)) continue;
      const file = blobFile(record.source.path, ref.hash);
      if (!fs.existsSync(file)) continue;
      const bytes = fs.readFileSync(file);
      const index = needles.findIndex((needle) => bytes.includes(needle));
      if (index < 0) continue;
      reported.add(ref.hash);
      violations.push({ seq: event.seq, message: `大块内容 ${ref.hash.slice(0, 8)}（${ref.mime}）里有第 ${index + 1} 个密钥`, basis: [] });
    }
  }
  return violations;
}

/** 在若干段文字（日志、导出文件、报告、夹具服务器记下的请求）里找密钥；label 写给人看的出处。 */
export function scanTexts(secrets: readonly string[], texts: readonly { label: string; text: string }[]): string[] {
  return texts.flatMap(({ label, text }) => secretsIn(text, secrets).map((index) => `${label} 里有第 ${index + 1} 个密钥`));
}

export function secretInvariant(secrets: readonly string[]): InvariantCheck {
  const usable = secrets.filter((secret) => secret !== '');
  return {
    id: 'I-17',
    check(record) {
      if (usable.length === 0) return undefined;
      const violations: Violation[] = [];
      for (const event of record.events) {
        walk(event, '', usable, (secret, where) => violations.push({ seq: event.seq, message: `第 ${secret + 1} 个密钥出现在 ${where}`, basis: [] }));
      }
      violations.push(...splitViolations(record.events, usable), ...blobViolations(record, usable));
      return { checked: record.events.length, violations };
    },
  };
}

function secretsOf(record: VerifyRecord): readonly string[] | undefined {
  if (!('secrets' in record) || !Array.isArray(record.secrets)) return undefined;
  const secrets: unknown[] = record.secrets;
  return secrets.every((secret) => typeof secret === 'string') ? secrets.filter((secret): secret is string => typeof secret === 'string') : undefined;
}

export const invariant: InvariantCheck = {
  id: 'I-17',
  check(record) {
    const secrets = secretsOf(record);
    return secrets === undefined ? undefined : secretInvariant(secrets).check(record);
  },
};
