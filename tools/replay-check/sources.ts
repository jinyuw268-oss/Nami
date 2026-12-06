// recompute、diff-run 的来源（11 第 6.1 节）：按路径认——有 journal/ 的目录是数据目录（经 verify 同一个读取入口，只读），
// 普通文件是事件文件（一行一个完整信封，同导出目录里 events.jsonl 的行格式；场景架子 Scenario.events() 写出来就是它）。
// 规范化后的黄金文件（fixtures/golden/*.events.jsonl）去掉了序号和 hash，推算不了，不是这里的来源。
// 只读：不写来源，不读数据目录里的 secrets/。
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
  // TODO(P1-11-1): 导出目录（events.jsonl、blobs/、manifest.json）等阶段 9 有了 export 再接。
  if (fs.existsSync(path.join(target, 'manifest.json'))) return { ok: false, message: `${target} 是导出目录：导出留到阶段 9（Z-444），现在只认数据目录和事件文件` };
  if (!fs.existsSync(path.join(target, 'journal'))) return { ok: false, message: `${target} 既不是数据目录（没有 journal/），也不是事件文件` };
  const loaded = loadRecord({ kind: 'data_dir', path: target }, 'live');
  return loaded.ok ? { ok: true, source: { kind: 'data_dir', path: target }, events: [...loaded.record.events] } : loaded;
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** 文字类大块内容（同场景架子：text/*、application/json）：数据目录直接读 blobs/sha256/ab/cd/<摘要>；事件文件没有大块内容，按原摘要比。 */
export function blobTextOf(source: RunSource): (ref: BlobRef) => Promise<string | undefined> {
  return async (ref) => {
    if (source.kind !== 'data_dir' || !/^(text\/|application\/json)/.test(ref.mime) || !SHA256_HEX.test(ref.hash)) return undefined;
    const file = path.join(source.path, 'blobs', 'sha256', ref.hash.slice(0, 2), ref.hash.slice(2, 4), ref.hash);
    return fs.existsSync(file) ? fs.promises.readFile(file, 'utf8') : undefined;
  };
}
