// 事实库的只读读取器：给离线检查（replay-check）和 testkit 的 killWhen 用。WAL 下与运行中的写入者同时读（11 第 6.1、7.1 节）。
// 架构师裁决：testkit 读事实库经这里，不在 access.json 里给它放行 node:sqlite。坏行作为问题带序号返回，不抛错。
import fs from 'node:fs';
import path from 'node:path';
import type { Checked, EventEnvelope, Seq } from '@product/protocol';
import { FactsFile, type ReadRange } from '../sqlite/facts.js';
import { fromRow } from '../sqlite/row.js';

// 01 第 6.1 节：journal/journal-000001.db 起，一个分段一个文件。
const SEGMENT = /^journal-\d{6}\.db$/;

export interface ReadEvent { seq: Seq; event: Checked<EventEnvelope> }

export interface FactsReader {
  /** 相对数据目录的分段文件，按序号先后。 */
  readonly segments: readonly string[];
  read(range: ReadRange): ReadEvent[];
  tail(): { seq: Seq; hash: string | undefined };
  missingTriggers(): { segment: string; triggers: string[] }[];
  close(): void;
}

export function openFactsReader(dataDir: string): FactsReader {
  const dir = path.join(dataDir, 'journal');
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((name) => SEGMENT.test(name)).sort() : [];
  if (names.length === 0) throw new Error(`${dataDir} 里没有事实文件（journal/journal-NNNNNN.db）`);
  const segments = names.map((name) => `journal/${name}`);
  const files = names.map((name) => FactsFile.openReadOnly(path.join(dir, name)));
  return {
    segments,
    read(range) {
      const out: ReadEvent[] = [];
      for (const file of files) {
        if (out.length >= range.limit) break;
        const after = Math.max(range.afterSeq, out.at(-1)?.seq ?? 0);
        for (const row of file.read({ ...range, afterSeq: after, limit: range.limit - out.length })) {
          const seq = row['seq'];
          out.push({ seq: typeof seq === 'number' ? seq : Number.NaN, event: fromRow(row) });
        }
      }
      return out;
    },
    tail() {
      return files.at(-1)?.tail() ?? { seq: 0, hash: undefined };
    },
    missingTriggers() {
      return files.flatMap((file, i) => {
        const triggers = file.missingTriggers();
        return triggers.length === 0 ? [] : [{ segment: segments[i] ?? '', triggers }];
      });
    },
    close() {
      for (const file of files) file.close();
    },
  };
}
