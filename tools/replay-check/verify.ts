// replay-check verify 跑一遍：读来源，跑选中的不变量，出 11 第 6.2 节的报告。没有对应模块的不变量记 not_checked。
// --secrets 的文件一行一个假密钥（11 第 6.2 节），读进 record.secrets 给 I-17；给了却读不了是工具出错。
import fs from 'node:fs';
import type { VerifyOptions } from './args.js';
import type { InvariantCheck } from './invariant.js';
import { loadRecord } from './record.js';
import { parseSecretsFile } from './src/invariants/I-17.js';
import { buildVerifyReport, type InvariantOutcome, type VerifyReport } from './verify-report.js';

function readSecrets(file: string): { ok: true; secrets: string[] } | { ok: false; message: string } {
  try {
    return { ok: true, secrets: parseSecretsFile(fs.readFileSync(file, 'utf8')) };
  } catch (error) {
    // 预期失败：文件不在、读不了，作为工具出错报出（退出码 2），不当成没给。
    return { ok: false, message: `--secrets 的文件读不了：${error instanceof Error ? error.message : String(error)}` };
  }
}

export async function runVerify(options: VerifyOptions, checks: ReadonlyMap<string, InvariantCheck>): Promise<VerifyReport> {
  const loaded = loadRecord(options.source, options.mode);
  const stage = options.stage === undefined ? {} : { stage: options.stage };
  const secrets = options.secrets === undefined ? undefined : readSecrets(options.secrets);
  const failure = !loaded.ok ? loaded.message : secrets !== undefined && !secrets.ok ? secrets.message : undefined;
  if (!loaded.ok || failure !== undefined) {
    const input = loaded.ok
      ? loaded.input
      : { ...options.source, manifestHash: '', seqRange: [0, 0] as [number, number], events: 0, catalogVersion: '', projectionVersion: '' };
    return buildVerifyReport({ input, selection: options.selection, outcomes: {}, error: failure ?? '', ...stage });
  }
  const record = secrets?.ok === true ? { ...loaded.record, secrets: secrets.secrets } : loaded.record;
  const outcomes: Record<string, InvariantOutcome> = {};
  for (const id of options.selection) {
    const outcome = checks.get(id)?.check(record);
    if (outcome !== undefined) outcomes[id] = outcome;
  }
  return buildVerifyReport({ input: loaded.input, selection: options.selection, outcomes, ...stage });
}
