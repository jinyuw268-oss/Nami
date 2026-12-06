// 流夹具的读法（11 第 5.5 节）：每行 {t, chunk, b64?}，旁边的 .meta.json 给状态码和响应头。夹具服务器与适配器的状态机测试共用。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { integer, literal, object, optional, parseJson, record, string, type Checked, type SchemaIssue } from '@product/protocol';

export interface CaptureChunk {
  readonly t: number;          // 距响应头的毫秒
  readonly bytes: Uint8Array;  // 原始字节；b64 的块已解码
}

export interface CaptureResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly chunks: readonly CaptureChunk[];
}

const lineSchema = object({ t: integer({ min: 0 }), chunk: string(), b64: optional(literal(true)) });

// 只取回放要用的两项；其余键（写法、来源、说明键）由夹具自己的检查管，这里不重复校验。
const metaSchema = object({ status: integer({ min: 100, max: 599 }), headers: record(string()) }, { unknownKeys: 'ignore' });

function prefixed(issues: readonly SchemaIssue[], where: string): SchemaIssue[] {
  return issues.map((issue) => ({ path: issue.path === '' ? where : `${where} ${issue.path}`, message: issue.message }));
}

/** 整份 .sse.jsonl 的文本；t 不许倒退。问题的 path 以“line N”开头。 */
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

/** 读 <dir>/<name>.sse.jsonl 与 <name>.meta.json。夹具不合格是测试数据的缺陷，直接抛错并写明哪一处。 */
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
