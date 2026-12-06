// 声明的产出逐项核对（04b 第 6.1 节第 2 条，deliver 按 6.2 第 2 条照做）：全部来自记录和文件系统，不采信模型的话。
// 文件：规范化后在工作文件夹内；此刻存在、是普通文件、不超过 200 MB；本委派的工具调用里观察到对它的写入（effects），
// effects 不完整时改按修改时间判（basis: 'mtime'）。50 MB 以内按原样复制一份进大块内容。文本：非空、不超过 1 MB。网址：http 或 https。
// TODO(P1-18-5) “你批准过写入的绝对路径”要读 05 的授权，阶段 1 文件产出只认工作文件夹内的。
// TODO(P1-18-6) 网址是否被浏览器打开过（visited）要浏览器（阶段 4），阶段 1 不填。
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { BlobStore, DeclaredOutput, IdGenerator } from '@product/contracts';
import type { ArtifactRecordedData, AssignmentId, CoreEvent, EventEnvelope, ExpectedOutput, TaskId, ToolCallId } from '@product/protocol';
import { said } from './drafts.js';

const MAX_FILE = 200 * 1024 * 1024;
const MAX_COPY = 50 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const MIME: Readonly<Record<string, string>> = {
  '.md': 'text/markdown', '.txt': 'text/plain', '.json': 'application/json', '.csv': 'text/csv', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg',
};

export interface OutputDeps {
  blobs: Pick<BlobStore, 'put'>;
  ids: Pick<IdGenerator, 'next'>;
}

export interface Owner { assignmentId: AssignmentId; taskId: TaskId; workspace: string }

/** 本委派的写入记录：路径（绝对）→ 写过它的调用，按序号先后；effects 不完整的调用和它们最早的开始时间。 */
export interface Writes { byPath: Map<string, ToolCallId[]>; incomplete: ToolCallId[]; incompleteSince: number | undefined }

export function writesOf(events: readonly EventEnvelope[], workspace: string): Writes {
  const byPath = new Map<string, ToolCallId[]>();
  const startedAt = new Map<string, number>();
  const incomplete: ToolCallId[] = [];
  for (const event of events as readonly CoreEvent[]) {
    if (event.type === 'tool.call_started') startedAt.set(event.data.toolCallId, event.ts);
    if (event.type !== 'tool.call_finished') continue;
    const id = event.data.toolCallId;
    if (!event.data.effectsComplete) incomplete.push(id);
    for (const effect of event.data.effects) {
      if (effect.op === 'delete') continue;
      const target = path.resolve(workspace, effect.op === 'move' ? (effect.to ?? effect.path) : effect.path);
      byPath.set(target, [...(byPath.get(target) ?? []), id]);
    }
  }
  const times = incomplete.flatMap((id) => {
    const at = startedAt.get(id);
    return at === undefined ? [] : [at];
  });
  return { byPath, incomplete, incompleteSince: times.length === 0 ? undefined : Math.min(...times) };
}

/**
 * 外部 / 非 builtin 提供者没有本产品工具 effects（04b 第 8 节 opaque）。
 * complete 核对时用 assignment.started 的时间作 mtime 下限，文件仍须在工作文件夹内且此刻存在。
 */
export function writesOfProvider(
  events: readonly EventEnvelope[],
  workspace: string,
  opts: { provider: string; assignmentId: AssignmentId },
): Writes {
  const base = writesOf(events, workspace);
  if (opts.provider === 'builtin') return base;
  const started = (events as readonly CoreEvent[]).find(
    (e) => e.type === 'assignment.started' && e.data.assignmentId === opts.assignmentId,
  );
  if (started === undefined) return base;
  const since = base.incompleteSince === undefined ? started.ts : Math.min(base.incompleteSince, started.ts);
  return { byPath: base.byPath, incomplete: base.incomplete, incompleteSince: since };
}

export type Checked = { ok: true; artifacts: ArtifactRecordedData[] } | { ok: false; problems: string[] };

/** 04b 第 6.1 节第 3、4 条：required 预期产出都有声明对应（按 key；没写 key 时同种类只有一个才按种类对应）；两个声明不能抢同一个 key。 */
export function coverProblems(expected: readonly ExpectedOutput[], outputs: readonly DeclaredOutput[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const output of outputs) {
    if (output.key === undefined) continue;
    if (seen.has(output.key)) problems.push(`两个声明对应同一个 key ${output.key}`);
    seen.add(output.key);
  }
  for (const exp of expected) {
    if (!exp.required) continue;
    const byKey = outputs.find((o) => o.key === exp.key);
    if (byKey !== undefined) {
      if (byKey.kind !== exp.kind) problems.push(`预期产出 ${exp.key} 的种类应对 ${exp.kind}`);
      continue;
    }
    const sameKindExpected = expected.filter((e) => e.kind === exp.kind && e.required);
    const sameKindDeclared = outputs.filter((o) => o.kind === exp.kind && o.key === undefined);
    if (sameKindExpected.length === 1 && sameKindDeclared.length === 1) continue;
    problems.push(`预期产出 ${exp.key} 没有对应的${exp.kind === 'file' ? '文件' : exp.kind === 'text' ? '文本' : '网址'}`);
  }
  return problems;
}

export async function checkOutputs(outputs: readonly DeclaredOutput[], owner: Owner, writes: Writes, deps: OutputDeps): Promise<Checked> {
  const problems: string[] = [];
  const artifacts: ArtifactRecordedData[] = [];
  const base = { taskId: owner.taskId, assignmentId: owner.assignmentId, origin: 'new' as const };
  for (const output of outputs) {
    const key = output.key === undefined ? {} : { expectedKey: output.key };
    if (output.kind === 'text') {
      const bytes = new TextEncoder().encode(output.text);
      if (bytes.length === 0 || bytes.length > MAX_TEXT) {
        problems.push(`文本产出《${output.name}》${bytes.length === 0 ? '是空的' : '超过 1 MB'}`);
        continue;
      }
      const blob = await deps.blobs.put(bytes, 'text/plain');
      artifacts.push({ ...base, ...key, artifactId: deps.ids.next('art'), kind: 'text', name: said(output.name), blob, size: bytes.length, producedBy: null, writes: [] });
      continue;
    }
    if (output.kind === 'url') {
      if (!/^https?:\/\//i.test(output.url)) {
        problems.push(`网址产出《${output.name}》不是 http 或 https`);
        continue;
      }
      artifacts.push({ ...base, ...key, artifactId: deps.ids.next('art'), kind: 'url', name: said(output.name), url: output.url, producedBy: null, writes: [] });
      continue;
    }
    const checked = await checkFile(output.path, owner.workspace, writes);
    if (typeof checked === 'string') {
      problems.push(checked);
      continue;
    }
    const blob = checked.size <= MAX_COPY
      ? await deps.blobs.put(await fs.readFile(checked.target), MIME[path.extname(checked.target).toLowerCase()] ?? 'application/octet-stream', { copy: true, name: path.basename(checked.target) })
      : undefined;
    artifacts.push({
      ...base, ...key, artifactId: deps.ids.next('art'), kind: 'file', name: path.basename(checked.target), path: checked.target,
      ...(blob === undefined ? {} : { blob }), sha256: checked.sha256, size: checked.size,
      producedBy: checked.writes.at(-1) ?? null, writes: checked.writes, ...(checked.byMtime ? { basis: 'mtime' as const } : {}),
    });
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, artifacts };
}

async function checkFile(
  declared: string, workspace: string, writes: Writes,
): Promise<string | { target: string; size: number; sha256: string; writes: ToolCallId[]; byMtime: boolean }> {
  const root = path.resolve(workspace);
  const target = path.resolve(root, declared);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return `${declared} 不在工作文件夹里`;
  let stat;
  try {
    stat = await fs.stat(target);
  } catch {
    // 预期失败：文件不在或读不了，作为核对不过报给模型。
    return `${declared} 不存在`;
  }
  if (!stat.isFile()) return `${declared} 不是普通文件`;
  if (stat.size > MAX_FILE) return `${declared} 超过 200 MB`;
  const written = writes.byPath.get(target);
  const byMtime = written === undefined && writes.incompleteSince !== undefined && stat.mtimeMs >= writes.incompleteSince;
  if (written === undefined && !byMtime) return `${declared} 不是这次写出来的`;
  const sha256 = createHash('sha256').update(await fs.readFile(target)).digest('hex');
  return { target, size: stat.size, sha256, writes: written ?? writes.incomplete, byMtime };
}
