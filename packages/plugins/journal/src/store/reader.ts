// Read-only readers for the fact base: offline check (infra).replay-check and testkit It's...killWhen- Yes.WAL Read down at the same time as the active writer (11 Section 6.1,7.1).
// Architects award: testkit Read the fact sheet here. Not here.access.json Let it go.node:sqlite Bad business returns with a serial number as a problem, and it's not thrown away.
import fs from 'node:fs';
import path from 'node:path';
import type { Checked, EventEnvelope, Seq } from '@product/protocol';
import { FactsFile, type ReadRange } from '../sqlite/facts.js';
import { fromRow } from '../sqlite/row.js';

// Section 6.1: journal/journal-000001.db Rise,One-in-one document..
const SEGMENT = /^journal-\d{6}\.db$/;

export interface ReadEvent { seq: Seq; event: Checked<EventEnvelope> }

export interface FactsReader {
  /** The sequence of the relative data catalogue, by serial number.*/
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
