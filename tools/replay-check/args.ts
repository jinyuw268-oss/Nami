// replay-check verify Parameters for 11 Section 6.1:
//   verify Source: data-dir[--]mode final|live] [--invariants all|I-01, I-05] [--stage <N>] [--secrets[--]helper-log[--]json♪ Paths ♪
// Source is the Export Directory (events.jsonl, blobs/, manifest.json) or a data catalogue, which gives a... parameter a wrong return and exit code from the portal 2.
import { parseArgs } from 'node:util';
import { INVARIANT_IDS, INVARIANTS } from './invariants.js';

export interface VerifyOptions {
  source: { kind: 'export' | 'data_dir'; path: string };
  mode: 'final' | 'live';
  selection: string[];
  stage?: number;
  secrets?: string;
  helperLog?: string;
  json?: string;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

export function parseVerifyArgs(argv: readonly string[]): Parsed<VerifyOptions> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv], allowPositionals: true, strict: true,
      options: {
        'data-dir': { type: 'string' }, mode: { type: 'string' }, invariants: { type: 'string' }, stage: { type: 'string' },
        secrets: { type: 'string' }, 'helper-log': { type: 'string' }, json: { type: 'string' },
      },
    });
  } catch (error) {
    // Expected failure: node:util Unknown options, missing options TypeError, turn to the parameter error.
    if (!(error instanceof TypeError)) throw error;
    return { ok: false, message: error.message };
  }
  const { values, positionals } = parsed;
  const dataDir = values['data-dir'];
  if (positionals.length + (dataDir === undefined ? 0 : 1) !== 1) return { ok: false, message: '来源要恰给一个：导出目录，或 --data-dir <目录>' };
  const source = dataDir === undefined ? { kind: 'export' as const, path: positionals[0] ?? '' } : { kind: 'data_dir' as const, path: dataDir };

  const mode = values.mode ?? 'final';
  if (mode !== 'final' && mode !== 'live') return { ok: false, message: `--mode 只能是 final 或 live，收到 ${mode}` };

  const wanted = values.invariants ?? 'all';
  const selection = wanted === 'all' ? INVARIANTS.map((spec) => spec.id) : [...new Set(wanted.split(',').map((s) => s.trim()))].sort();
  const unknown = selection.filter((id) => !INVARIANT_IDS.has(id));
  if (unknown.length > 0) return { ok: false, message: `不认识的不变量编号：${unknown.join(', ')}` };

  const options: VerifyOptions = { source, mode, selection };
  if (values.stage !== undefined) {
    const stage = Number(values.stage);
    if (!Number.isInteger(stage) || stage < 1) return { ok: false, message: `--stage 要是正整数，收到 ${values.stage}` };
    options.stage = stage;
  }
  if (values.secrets !== undefined) options.secrets = values.secrets;
  if (values['helper-log'] !== undefined) options.helperLog = values['helper-log'];
  if (values.json !== undefined) options.json = values.json;
  return { ok: true, value: options };
}
