// Performing record packs for their own testing: temporary catalogues only built in warehouses out/tmp/Down (%1)CR-15); Envelope constructed from this package ()CR-10 The fact that the fact sheet belongs to me.
import fs from 'node:fs';
import path from 'node:path';
import type { EventEnvelope } from '@product/protocol';
import { tempDir } from '@product/testkit';

// Process numbers will be reused. The directory name is mkdtemp Generate, system guarantees against collisions; by test exit testkit Delete it.
export function makeTempDir(label: string): string {
  const dir = path.join(tempDir(`facts-test-${process.pid}`), label);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function envelope(seq: number, extra: Partial<EventEnvelope> = {}): EventEnvelope {
  return {
    seq,
    id: `evt_${String(seq).padStart(26, '0')}`,
    ts: 1000 * seq,
    type: 'task.created',
    v: 1,
    provenance: 'observed',
    source: { plugin: 'builtin.orchestrator', version: '0.1.0' },
    actor: { kind: 'system', module: 'test' },
    scope: { rootTaskId: `tsk_${'1'.padStart(26, '0')}`, agentId: `agt_${'A'.padStart(26, '0')}` },
    data: { title: `第 ${seq} 条`, n: seq },
    hash: seq.toString(16).padStart(64, '0'),
    ...extra,
  };
}
