// replay-check verify Run once: Read the source, run the selected nonvariant, and report out of Section 6.2. There is no nonvariant for the corresponding module.not_checked.
// --secrets the file is a fake key (11 Section 6.2), read in record.secrets Here.I-17 It's a mistake to give it to someone who can't read it.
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
    // Expected failure: absent, unable to read, misreported as a tool (exit code 2), not considered as missing.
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
