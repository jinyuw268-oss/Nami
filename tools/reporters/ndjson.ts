// node --test Custom reporter for the reporting (11 § 1.2 D-04): pass, fail, summary, diagnostic Write a line of events JSON,
// For verify, accept, check:trace Summarize; the format of the built-in reporter is officially variable, so self-writing. The file path is relative to the current directory (storage root).
// Skip, to-dos recorded (skip, todo Field)verify Done.
import path from 'node:path';
import { inspect } from 'node:util';
import type { TestEvent } from 'node:test/reporters';

export interface TestError { message: string; code?: string; failureType?: string; expected?: string; actual?: string }
export interface TestLine {
  event: 'pass' | 'fail' | 'summary' | 'diagnostic';
  name?: string;
  type?: 'suite' | 'test';
  nesting?: number;
  file?: string | null;
  line?: number;
  column?: number;
  durationMs?: number;
  skip?: string | true;
  todo?: string | true;
  error?: TestError;
  counts?: Readonly<Record<string, number>>;
  success?: boolean;
  message?: string;
}

const MAX_TEXT = 2000;

function show(value: unknown): string {
  const text = inspect(value, { depth: 4, breakLength: Infinity });
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
}

function relative(cwd: string, file: string | undefined): string | undefined {
  return file === undefined ? undefined : path.relative(cwd, file).split(path.sep).join('/');
}

function errorOf(error: Error): TestError {
  const cause = 'cause' in error && error.cause instanceof Error ? error.cause : error;
  const out: TestError = { message: cause.message };
  if ('code' in error && typeof error.code === 'string') out.code = error.code;
  if ('failureType' in error && typeof error.failureType === 'string') out.failureType = error.failureType;
  if ('expected' in cause) out.expected = show(cause.expected);
  if ('actual' in cause) out.actual = show(cause.actual);
  return out;
}

function flag(value: string | boolean | undefined): string | true | undefined {
  return value === undefined || value === false ? undefined : value;
}

export function toLine(event: TestEvent, cwd: string): TestLine | undefined {
  if (event.type === 'test:pass' || event.type === 'test:fail') {
    const data = event.data;
    const line: TestLine = { event: event.type === 'test:pass' ? 'pass' : 'fail', name: data.name, type: data.details.type ?? 'test', nesting: data.nesting };
    const file = relative(cwd, data.file);
    if (file !== undefined) line.file = file;
    if (data.line !== undefined) line.line = data.line;
    if (data.column !== undefined) line.column = data.column;
    line.durationMs = data.details.duration_ms;
    const skip = flag(data.skip);
    const todo = flag(data.todo);
    if (skip !== undefined) line.skip = skip;
    if (todo !== undefined) line.todo = todo;
    if (event.type === 'test:fail') line.error = errorOf(event.data.details.error);
    return line;
  }
  if (event.type === 'test:summary') {
    const data = event.data;
    return { event: 'summary', file: relative(cwd, data.file) ?? null, counts: data.counts, durationMs: data.duration_ms, success: data.success };
  }
  if (event.type === 'test:diagnostic') return { event: 'diagnostic', message: event.data.message };
  return undefined;
}

export default async function* ndjson(source: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const cwd = process.cwd();
  for await (const event of source) {
    const line = toLine(event, cwd);
    if (line !== undefined) yield `${JSON.stringify(line)}\n`;
  }
}
