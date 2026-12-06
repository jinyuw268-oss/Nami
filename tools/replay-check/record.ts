// 读 verify 的来源（11 第 6.1 节）：导出目录（01 第 9.3 节：events.jsonl、manifest.json 的五个键
// runs 每段的 prevHash 是这一段第一条之前那条的 hash，从第 1 条开始的为空串），
// 或数据目录（经 @product/journal 的只读读取器，WAL 下可与运行中的服务同时读）。读不了是工具出错（退出码 2），
// 信封里违反不变量的内容照样读进来交给各条检查：cause 不在前面是 I-03 的事，所以信封的 cause 先拿出来再按格式校验。
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { openFactsReader } from '@product/journal';
import {
  array, eventEnvelope, id, integer, isPlainObject, json, object, parseJson, string,
  type Checked, type EventEnvelope, type Infer, type Seq,
} from '@product/protocol';
import type { VerifyInput } from './verify-report.js';

const HEX_OR_EMPTY = /^(?:[0-9a-f]{64})?$/;
const HEX = /^[0-9a-f]{64}$/;
const manifestSchema = object({
  catalogVersion: string(), projectionVersion: string(), invariantsVersion: string(), rootTaskIds: array(id('tsk')),
  runs: array(object({
    seqRange: array(integer({ min: 1 }), { minLength: 2, maxLength: 2 }), prevHash: string({ pattern: HEX_OR_EMPTY }), lastHash: string({ pattern: HEX }),
  })),
});
export type Manifest = Infer<typeof manifestSchema>;

export interface VerifyRecord {
  source: { kind: 'export' | 'data_dir'; path: string };
  mode: 'final' | 'live';
  events: readonly EventEnvelope[];
  /** 逐段核的各段（01 第 9.3 节）；数据目录来源当作一段。 */
  runs: RecordRun[];
  manifest?: Manifest;
  /** 只有数据目录来源有：各分段缺的触发器。 */
  missingTriggers?: { segment: string; triggers: string[] }[];
  /** --secrets 给的已知假密钥（I-17）；没给就没有，I-17 记 not_checked。 */
  secrets?: readonly string[];
}

/** start：这一段第一条之前那条的序号和 hash，从第 1 条开始是 { seq: 0, hash: '' }，不知道是 undefined；lastHash：数据目录没有。 */
export interface RecordRun { seqRange: [Seq, Seq]; start: { seq: Seq; hash: string } | undefined; lastHash: string | undefined }

function runOf(from: Seq, to: Seq, prevHash: string | undefined, lastHash: string | undefined): RecordRun {
  const start = from === 1 ? { seq: 0, hash: '' } : prevHash === undefined || prevHash === '' ? undefined : { seq: from - 1, hash: prevHash };
  return { seqRange: [from, to], start, lastHash };
}

export type Loaded = { ok: true; record: VerifyRecord; input: VerifyInput } | { ok: false; message: string };

function issuesText(checked: Checked<unknown>): string {
  return checked.ok ? '' : checked.issues.map((issue) => `${issue.path || '（整体）'}：${issue.message}`).join('；');
}

function checkEnvelope(value: unknown): Checked<EventEnvelope> {
  if (!isPlainObject(value) || !('cause' in value)) return eventEnvelope.check(value);
  const { cause, ...rest } = value;
  const checked = eventEnvelope.check(rest);
  if (!checked.ok) return checked;
  if (typeof cause !== 'number' || !Number.isSafeInteger(cause) || cause < 1) return { ok: false, issues: [{ path: 'cause', message: '应是正整数' }] };
  return { ok: true, value: { ...checked.value, cause } };
}

/** seqRange：首段的起点到末段的终点（11 第 6.2 节）。 */
function inputOf(record: VerifyRecord, manifestHash: string): VerifyInput {
  const first = record.runs[0]?.seqRange[0] ?? 0;
  const last = record.runs.at(-1)?.seqRange[1] ?? 0;
  const roots = record.manifest?.rootTaskIds ?? [];
  return {
    ...record.source, manifestHash, seqRange: [first, last], events: record.events.length,
    catalogVersion: record.manifest?.catalogVersion ?? '', projectionVersion: record.manifest?.projectionVersion ?? '',
    ...(roots.length === 0 ? {} : { rootTaskIds: [...roots] }),
  };
}

function loadExport(dir: string, mode: VerifyRecord['mode']): Loaded {
  const manifestFile = path.join(dir, 'manifest.json');
  const eventsFile = path.join(dir, 'events.jsonl');
  if (!fs.existsSync(manifestFile) || !fs.existsSync(eventsFile)) return { ok: false, message: `${dir} 不是导出目录：要有 manifest.json 和 events.jsonl` };
  const manifestBytes = fs.readFileSync(manifestFile);
  const manifest = parseJson(manifestBytes.toString('utf8'), manifestSchema);
  if (!manifest.ok) return { ok: false, message: `manifest.json 不合格式：${issuesText(manifest)}` };
  const events: EventEnvelope[] = [];
  const lines = fs.readFileSync(eventsFile, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line === '' && i === lines.length - 1) break;
    const parsed = parseJson(line, json());
    const checked = parsed.ok ? checkEnvelope(parsed.value) : parsed;
    if (!checked.ok) return { ok: false, message: `events.jsonl 第 ${i + 1} 行不是合格的信封：${issuesText(checked)}` };
    events.push(checked.value);
  }
  const runs = manifest.value.runs.map((run) => runOf(run.seqRange[0] ?? 0, run.seqRange[1] ?? 0, run.prevHash, run.lastHash));
  const record: VerifyRecord = { source: { kind: 'export', path: dir }, mode, events, runs, manifest: manifest.value };
  return { ok: true, record, input: inputOf(record, createHash('sha256').update(manifestBytes).digest('hex')) };
}

function loadDataDir(dir: string, mode: VerifyRecord['mode']): Loaded {
  let reader;
  try {
    reader = openFactsReader(dir);
  } catch (error) {
    // 预期失败：目录里没有事实文件。报给人看，退出码 2。
    if (!(error instanceof Error)) throw error;
    return { ok: false, message: error.message };
  }
  try {
    const events: EventEnvelope[] = [];
    for (let batch = reader.read({ afterSeq: 0, limit: 1000 }); batch.length > 0; batch = reader.read({ afterSeq: batch.at(-1)?.seq ?? 0, limit: 1000 })) {
      for (const row of batch) {
        if (!row.event.ok) return { ok: false, message: `事实库第 ${row.seq} 条还原不成信封：${issuesText(row.event)}` };
        events.push(row.event.value);
      }
    }
    const first = events[0];
    const last = events.at(-1);
    const runs = first === undefined || last === undefined ? [] : [runOf(first.seq, last.seq, undefined, undefined)];
    const record: VerifyRecord = { source: { kind: 'data_dir', path: dir }, mode, events, runs, missingTriggers: reader.missingTriggers() };
    return { ok: true, record, input: inputOf(record, '') };
  } finally {
    reader.close();
  }
}

export function loadRecord(source: VerifyRecord['source'], mode: VerifyRecord['mode']): Loaded {
  return source.kind === 'export' ? loadExport(source.path, mode) : loadDataDir(source.path, mode);
}
