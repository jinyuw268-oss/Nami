// Readers of flow traps (11 § 5.5): per row {t, chunk, b64♪ By the side ♪meta.json Share the status code and response header... with the adapter's status machine.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { integer, literal, object, optional, parseJson, record, string, type Checked, type SchemaIssue } from '@product/protocol';

export interface CaptureChunk {
  readonly t: number;          // milliseconds from the response head
  readonly bytes: Uint8Array;  // (a) Original bytes; b64_Other Organiser
}

export interface CaptureResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly chunks: readonly CaptureChunk[];
}

const lineSchema = object({ t: integer({ min: 0 }), chunk: string(), b64: optional(literal(true)) });

// Only two to take back; the rest of the key (written, source, description) is packed with its own check tube, which is not repeated here.
const metaSchema = object({ status: integer({ min: 100, max: 599 }), headers: record(string()) }, { unknownKeys: 'ignore' });

function prefixed(issues: readonly SchemaIssue[], where: string): SchemaIssue[] {
  return issues.map((issue) => ({ path: issue.path === '' ? where : `${where} ${issue.path}`, message: issue.message }));
}

/** The whole thing.sse.jsonl the text of the article; t No backsliding. Problem.path"and..."line N"The beginning.*/
export function parseCaptureLines(text: string): Checked<CaptureChunk[]> {
  const chunks: CaptureChunk[] = [];
  const issues: SchemaIssue[] = [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  let previous = 0;
  lines.forEach((line, index) => {
    const where = `line ${index + 1}`;
    const checked = parseJson(line, lineSchema);
    if (!checked.ok) {
      issues.push(...prefixed(checked.issues, where));
      return;
    }
    const { t, chunk, b64 } = checked.value;
    if (t < previous) issues.push({ path: `${where} t`, message: 't 比上一行小' });
    previous = t;
    chunks.push({ t, bytes: b64 === true ? Buffer.from(chunk, 'base64') : Buffer.from(chunk, 'utf8') });
  });
  return issues.length > 0 ? { ok: false, issues } : { ok: true, value: chunks };
}

/** Read <dir>/<name>.sse.jsonl With <name>.meta.json...the failure of the package is a defect in the test data, and it is a direct error and a statement of which.*/
export async function loadCapture(dir: string, name: string): Promise<CaptureResponse> {
  const fail = (file: string, issues: readonly SchemaIssue[]): never => {
    throw new Error(`流夹具 ${file} 不合格：${issues.map((issue) => `${issue.path} ${issue.message}`).join('；')}`);
  };
  const meta = parseJson(await readFile(join(dir, `${name}.meta.json`), 'utf8'), metaSchema);
  if (!meta.ok) return fail(`${name}.meta.json`, meta.issues);
  const chunks = parseCaptureLines(await readFile(join(dir, `${name}.sse.jsonl`), 'utf8'));
  if (!chunks.ok) return fail(`${name}.sse.jsonl`, chunks.issues);
  return { status: meta.value.status, headers: meta.value.headers, chunks: chunks.value };
}
