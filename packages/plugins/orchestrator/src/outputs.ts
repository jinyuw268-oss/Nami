// Individualized output of the statement (in thousands of United States dollars)04b Section 6.1, Article 2, deliver 6.2 Follow Article 2: All from the records and file system, without the model.
// Documentation: Normalized in working folders; present, normal, no more than 200 MB;writes are observed in the caller(s) of this assignment (effects),
// effects Recalculate the time of revision if incomplete (in thousands of United States dollars)basis: 'mtime').50 MB Copy a large piece of content in the same form. Text: non-empty, not exceeding 1 MB Website: http or https.
// TODO (P1-18-5) "You approved the absolute path of writing" to read the 05. Stage 1 document output only recognizes the work folder.
// TODO (P1-18-6 Whether the web site has been opened by the browser (visited) To Browser (Stage 4), Stage 1 not to fill.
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

/** (a) Writing records of this assignment: the path (absolute) has been spelled out by its call number; effects Irrelate calls and their earliest start times.*/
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
 * External/ non-builtin The provider does not have the product tool effects (04b Section 8 opaque).
 * complete Use in checking assignment.started Timework mtime The lower limit, the file must still be in the working folder and at this time.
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

/** 04b Section 6.1 Article 3, 4 required Expected outputs are matched by statements (by key;not written key Only one of the same categories corresponds to the same type; the two statements cannot be the same key. */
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
    // Expected failure: documents are not available or readable as a check to report to the model.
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
