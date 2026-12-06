// 执行记录包自己的测试用：临时目录只建在仓库的 out/tmp/ 下（CR-15）；信封由本包构造（CR-10 的事实库归属）。
import fs from 'node:fs';
import path from 'node:path';
import type { EventEnvelope } from '@product/protocol';
import { tempDir } from '@product/testkit';

// 进程号会被重用。目录名由 mkdtemp 生成，系统保证不和已有的撞；测试退出时由 testkit 删掉。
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
