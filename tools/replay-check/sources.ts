// recompute, diff-run Source (11 Section 6.1): Recognized by path - Yes journal/. The directory is the data directory (through verify The same reading portal, read-only,
// Normal file is the event file (a full envelope in a row, in a co-export directory)events.jsonl line format;scene shelf Scenario.events (Charlie) Write it out.
// A standardized gold document (in graphs)fixtures/golden/*.events.jsonl) Removed the serial number hash I can't figure it out. It's not the source.
// Read-only: no source written, no data directories read secrets/.
import fs from 'node:fs';
import path from 'node:path';
import { eventEnvelope, parseJson, type BlobRef, type EventEnvelope } from '@product/protocol';
import { loadRecord } from './record.js';

export interface RunSource { kind: 'data_dir' | 'events_file'; path: string }
export type LoadedRun = { ok: true; source: RunSource; events: EventEnvelope[] } | { ok: false; message: string };

function loadEventsFile(file: string): LoadedRun {
  const events: EventEnvelope[] = [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    if (line === '' && i === lines.length - 1) break;
    const parsed = parseJson(line, eventEnvelope);
    if (!parsed.ok) {
      const issues = parsed.issues.map((issue) => `${issue.path || '（整体）'}：${issue.message}`).join('；');
      return { ok: false, message: `${file} 第 ${String(i + 1)} 行不是完整的信封（规范化后的黄金文件推算不了）：${issues}` };
    }
    events.push(parsed.value);
  }
  return { ok: true, source: { kind: 'events_file', path: file }, events };
}

export function loadRun(target: string): LoadedRun {
  if (!fs.existsSync(target)) return { ok: false, message: `${target} 不存在` };
  if (fs.statSync(target).isFile()) return loadEventsFile(target);
  // TODO (P1-11-1: Export Directory ()events.jsonl, blobs/, manifest.json- What? - Phase 9.export Pick up.
  if (fs.existsSync(path.join(target, 'manifest.json'))) return { ok: false, message: `${target} 是导出目录：导出留到阶段 9（Z-444），现在只认数据目录和事件文件` };
  if (!fs.existsSync(path.join(target, 'journal'))) return { ok: false, message: `${target} 既不是数据目录（没有 journal/），也不是事件文件` };
  const loaded = loadRecord({ kind: 'data_dir', path: target }, 'live');
  return loaded.ok ? { ok: true, source: { kind: 'data_dir', path: target }, events: [...loaded.record.events] } : loaded;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Large text type content (same scene shelf: text/*, application/json: Read the data directory directly blobs/sha256/ab/cd/< Abstract>; event file does not contain large sections, compared to original summary.*/
export function blobTextOf(source: RunSource): (ref: BlobRef) => Promise<string | undefined> {
  return async (ref) => {
    if (source.kind !== 'data_dir' || !/^(text\/|application\/json)/.test(ref.mime) || !SHA256_HEX.test(ref.hash)) return undefined;
    const file = path.join(source.path, 'blobs', 'sha256', ref.hash.slice(0, 2), ref.hash.slice(2, 4), ref.hash);
    return fs.existsSync(file) ? fs.promises.readFile(file, 'utf8') : undefined;
  };
}
