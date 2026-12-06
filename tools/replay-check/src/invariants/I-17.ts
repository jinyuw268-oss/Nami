// I-17 Key is not recorded (01 §10; 10)SR-52, SR-53;11 Section 6.2: With known false keys (testkit It's...fakeSecret () by--secrets Run again.
// The full text of the record, which is not available in the large text-type sections. Three:
// 1 Envelope as a whole for each event: keys for all string values and objects (including data, corr, actor (a) The following:
// 2 Disassembled between two outputs: the same call for the same widget model.output_delta The same tool called the same way.tool.output_delta (a) Check in the order of arrival, only two or more sections (the entire paragraph in one article has been reported);
// 3 Large block of text class (text/*, JSON Category I: Events blobs Quoted, <source>/blobs/sha256/ab/cd/Documents read in < Summary >; binary unreaded, unreadable (export defaults omitted).
// No fake key (not given--secrets It's just not checked: back.undefined Report not_checked The acceptance is a failure.
// Logs, export files, reports, requests for sending to model services from the plugin server are not in the log: test scaffolding is exported here.scanTexts Cha, those are two words.
// The report will be archived, log in, so the violation information will only be written "The first key, which field of the event" and not written the key itself, nor a swathe of it; if the key is in the key, the path will be replaced by a fixed alias.
// How did the fake key get from--secrets Here: 01,11 without file format, one line at a time (parseSecretsFile); record.ts Yes.VerifyRecord Add secrets by verify.ts Read the file fill out, see the contact instructions.
import fs from 'node:fs';
import path from 'node:path';
import { isPlainObject, type EventEnvelope } from '@product/protocol';
import type { InvariantCheck } from '../../invariant.js';
import type { VerifyRecord } from '../../record.js';
import type { Violation } from '../../verify-report.js';

/** --secrets File: A line of fake keys, empty lines and tails of a return car ignored.*/
export function parseSecretsFile(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/\r$/, '')).filter((line) => line !== '');
}

const TEXT_MIME = /^(?:text\/|application\/(?:json|x-ndjson|xml|javascript|yaml)\b|[^;]*\+(?:json|xml)\b)/;

function blobFile(root: string, hash: string): string {
  return path.join(root, 'blobs', 'sha256', hash.slice(0, 2), hash.slice(2, 4), hash);
}

/** Which keys are included in the text (subscript, 0).*/
function secretsIn(text: string, secrets: readonly string[]): number[] {
  return secrets.flatMap((secret, index) => (text.includes(secret) ? [index] : []));
}

/** The location of each key in a text [start, stop].*/
function spans(text: string, secrets: readonly string[]): { secret: number; start: number; end: number }[] {
  const found: { secret: number; start: number; end: number }[] = [];
  secrets.forEach((secret, index) => {
    for (let at = text.indexOf(secret); at >= 0; at = text.indexOf(secret, at + 1)) found.push({ secret: index, start: at, end: at + secret.length });
  });
  return found;
}

/** A visible field path; key-bearing replacement for a fixed proxy.*/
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

/** Output Snippet: model.output_delta Press (call, parts), tool.output_delta Press (tool call, which path) the back stream marking and the text of this section.*/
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

/** (a) Keys are found in several paragraphs of text (logs, export documents, reports, requests recorded by the server); label It's a place to show people.*/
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
